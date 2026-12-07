import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileDigest, loadChange, saveControl } from '../src/io/toolkit.ts';
import { beginRun, validatePlan, type Plan } from '../src/core/workflow.ts';

const entry = resolve(process.env.SDD_TEST_ENTRY ?? 'src/cli.ts');
function cli(root: string, ...args: string[]) {
  const r = spawnSync(process.execPath, ['--experimental-strip-types', entry, ...args, '--root', root, '--json'], { encoding: 'utf8' });
  let body: any;
  try { body = JSON.parse(r.stdout); } catch { throw new Error('CLI returned non-JSON: ' + r.stdout + '\n' + r.stderr); }
  return { status: r.status, body, stdout: r.stdout, stderr: r.stderr };
}
function git(root: string, ...args: string[]) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout.trim();
}
function commitAll(root: string, message: string) { git(root, 'add', '-A'); git(root, '-c', 'user.name=SDD E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', message); return git(root, 'rev-parse', 'HEAD'); }
function temp(prefix='sdd-e2e-中文 ') { return mkdtempSync(join(tmpdir(), prefix)); }
function checkScript() {
  return 'const fs=require("node:fs");const sourceOk=fs.readFileSync("src/app.txt","utf8").includes("ready");const envOk=process.env.HOME===undefined;const ok=sourceOk&&envOk;const failures=ok?0:1;const body=ok?"":"<failure message=\\"not ready\\"/>";fs.writeFileSync(process.env.SDD_REPORT,"<testsuite tests=\\"1\\" failures=\\""+failures+"\\" errors=\\"0\\" skipped=\\"0\\"><testcase classname=\\"flow\\" name=\\"valid\\">"+body+"</testcase></testsuite>");process.exitCode=ok?0:1;';
}
function planObject(base: string, sourceHash: string) {
  return { schemaVersion: '4.2.0', changeId: 'local-flow', baseCommit: base, tier: 'L1',
    sourceRefs: [{ path: 'spec.md', digest: sourceHash, status: 'effective' }],
    scenarios: [{ id: 'valid', expected: 'the CLI source contains ready', required: true }],
    tasks: [{ id: 't1', outcome: 'source reaches ready and test passes', scenarioIds: ['valid'], writeScope: ['src'], dependsOn: [], checkIds: ['behavior'] }],
    checks: [{ id: 'behavior', executable: 'node', argv: ['check.cjs'], cwd: '.', mode: 'junit', expectedCases: [{ classname: 'flow', name: 'valid' }], timeoutMs: 5000, freshnessSec: 3600, required: true }],
    protectedPaths: ['spec.md', 'check.cjs', '.gitignore'] };
}
function prepareRepo(root: string, options: { invalid?: boolean; digestOverride?: boolean; configure?: (plan: Plan) => void } = {}) {
  git(root, 'init', '-q'); mkdirSync(join(root, 'src'));
  writeFileSync(join(root, '.gitignore'), '.sdd/local/\n');
  writeFileSync(join(root, 'spec.md'), 'business specification\n');
  writeFileSync(join(root, 'check.cjs'), checkScript());
  writeFileSync(join(root, 'src', 'app.txt'), 'todo\n');
  const init = cli(root, 'init', '--project', 'self-test');
  assert.equal(init.status, 0);
  const base = commitAll(root, 'base');
  const sourceHash = options.digestOverride ? 'sha256:' + '0'.repeat(64) : fileDigest(root, 'spec.md');
  const plan: any = planObject(base, sourceHash);
  options.configure?.(plan);
  if (options.invalid) plan.unknown = true;
  mkdirSync(join(root, '.sdd', 'local', 'plans'), { recursive: true });
  writeFileSync(join(root, '.sdd', 'local', 'plans', 'plan.json'), JSON.stringify(plan, null, 2) + '\n');
  return { base, plan };
}
function control(root: string) { return JSON.parse(readFileSync(join(root, '.sdd', 'changes', 'local-flow', 'control.json'), 'utf8')); }
function flowToRecord(root: string, candidateText: string, configure?: (plan: Plan) => void) {
  prepareRepo(root, { configure });
  assert.equal(cli(root, 'plan', '--change', 'local-flow', '--file', '.sdd/local/plans/plan.json').status, 0);
  assert.equal(cli(root, 'approve', '--change', 'local-flow', '--actor', 'developer').status, 0);
  assert.equal(cli(root, 'run', '--change', 'local-flow', '--attempt', 'attempt-1').status, 0);
  writeFileSync(join(root, 'src', 'app.txt'), candidateText + '\n');
  git(root, 'add', 'src/app.txt');
  git(root, '-c', 'user.name=SDD E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'candidate');
  const target = git(root, 'rev-parse', 'HEAD');
  return cli(root, 'record', '--change', 'local-flow', '--attempt', 'attempt-1', '--target', target);
}

test('real CLI completes full lifecycle with two-stage review and refuses premature transitions', () => {
  const root = temp();
  try {
    prepareRepo(root);
    const created = cli(root, 'plan', '--change', 'local-flow', '--file', '.sdd/local/plans/plan.json');
    assert.equal(created.status, 0, created.stderr);
    const draft = cli(root, 'go', '--change', 'local-flow');
    assert.equal(draft.status, 0); assert.equal(draft.body.node, 'DRAFT'); assert.equal(draft.body.next.kind, 'approve');
    assert.equal(cli(root, 'approve', '--change', 'local-flow', '--actor', 'developer').status, 0);
    assert.equal(cli(root, 'run', '--change', 'local-flow', '--attempt', 'attempt-1').status, 0);
    const wrong = cli(root, 'record', '--change', 'local-flow', '--attempt', 'wrong-attempt');
    assert.equal(wrong.status, 1); assert.equal(wrong.body.code, 'WRONG_ATTEMPT'); assert.equal(control(root).node, 'ACTIVE');
    writeFileSync(join(root, 'src', 'app.txt'), 'ready\n');
    git(root, 'add', 'src/app.txt');
    git(root, '-c', 'user.name=SDD E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-q', '-m', 'candidate');
    const target = git(root, 'rev-parse', 'HEAD');
    assert.equal(cli(root, 'record', '--change', 'local-flow', '--attempt', 'attempt-1', '--target', target).status, 0);
    const verified = cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner');
    assert.equal(verified.status, 0, verified.stderr + verified.stdout);
    assert.equal(control(root).node, 'VERIFY');
    const premature = cli(root, 'archive', '--change', 'local-flow', '--actor', 'archivist');
    assert.equal(premature.body.code, 'ARCHIVE_BLOCKED'); assert.equal(control(root).node, 'VERIFY');
    assert.equal(cli(root, 'go', '--change', 'local-flow').body.next.kind, 'verify');
    assert.equal(cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner').status, 0);
    const ready = cli(root, 'review', '--change', 'local-flow', '--actor', 'reviewer');
    assert.equal(ready.status, 0); assert.equal(ready.body.code, 'REVIEW_READY'); assert.equal(ready.body.node, 'REVIEW');
    const approved = cli(root, 'review', '--change', 'local-flow', '--actor', 'reviewer', '--evidence', ready.body.details.evidenceDigest);
    assert.equal(approved.status, 0); assert.equal(approved.body.code, 'REVIEW_APPROVED'); assert.equal(approved.body.node, 'ARCHIVE_READY');
    assert.equal(cli(root, 'archive', '--change', 'local-flow', '--actor', 'archivist').status, 0);
    const handoff = cli(root, 'handoff', '--change', 'local-flow');
    assert.equal(handoff.status, 0); assert.equal(handoff.body.node, 'ARCHIVED');
    const board = cli(root, 'board', '--change', 'local-flow');
    assert.equal(board.status, 0); assert.notEqual(board.body.details.archive, null);
    assert.equal(board.body.details.verificationPass, ready.body.details.evidenceDigest);
    assert.equal(board.body.details.openRuns, 0);
    const records = readdirSync(join(root, '.sdd', 'changes', 'local-flow', 'records'));
    assert.ok(records.length >= 8);
    const handoffPath = join(root, '.sdd', 'changes', 'local-flow', 'deliverables', '05-handoff.md');
    assert.match(readFileSync(handoffPath, 'utf8'), /ARCHIVED/);
    rmSync(handoffPath);
    assert.equal(cli(root, 'handoff', '--change', 'local-flow', '--write').body.details.exportStatus, 'written');
    assert.match(readFileSync(handoffPath, 'utf8'), /ARCHIVED/);
    writeFileSync(handoffPath, 'maintained by the operator\n');
    assert.equal(cli(root, 'handoff', '--change', 'local-flow', '--write').body.details.exportStatus, 'existing');
    assert.equal(readFileSync(handoffPath, 'utf8'), 'maintained by the operator\n');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('CLI rejects unknown plan fields and stale source digests for their real reasons', () => {
  const root1 = temp(); const root2 = temp();
  try {
    prepareRepo(root1, { invalid: true });
    const invalid = cli(root1, 'plan', '--change', 'local-flow', '--file', '.sdd/local/plans/plan.json');
    assert.equal(invalid.status, 2); assert.equal(invalid.body.code, 'INVALID_PLAN');
    assert.equal(existsSync(join(root1, '.sdd', 'changes', 'local-flow', 'control.json')), false);
    prepareRepo(root2, { digestOverride: true });
    const stale = cli(root2, 'plan', '--change', 'local-flow', '--file', '.sdd/local/plans/plan.json');
    assert.equal(stale.status, 2); assert.equal(stale.body.code, 'SOURCE_MISMATCH');
    assert.equal(existsSync(join(root2, '.sdd', 'changes', 'local-flow', 'control.json')), false);
  } finally { rmSync(root1, { recursive: true, force: true }); rmSync(root2, { recursive: true, force: true }); }
});

test('CLI refuses verification after unregistered worktree changes', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'still-todo').status, 0);
    writeFileSync(join(root, 'src', 'app.txt'), 'ready\n');
    const result = cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner');
    assert.equal(result.status, 3); assert.match(result.body.code, /DIRTY_WORKTREE/);
    const c = control(root); assert.equal(c.node, 'TASK_CHECK'); assert.equal(c.receipts.length, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('CLI persists a failed verification receipt without advancing', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'still-todo').status, 0);
    const result = cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner');
    assert.equal(result.status, 1); assert.equal(result.body.code, 'VERIFY_FAILED');
    const c = control(root); assert.equal(c.node, 'TASK_CHECK'); assert.equal(c.receipts.length, 1);
    assert.equal(c.receipts[0].result, 'fail'); assert.equal(c.completedTaskIds.length, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('CLI refuses review when a required report original is missing', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'ready').status, 0);
    assert.equal(cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner').status, 0);
    assert.equal(cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner').status, 0);
    const report = control(root).receipts.at(-1).reportPath;
    rmSync(join(root, report), { force: true });
    const board = cli(root, 'board', '--change', 'local-flow');
    assert.equal(board.body.details.verificationPass, null);
    assert.match(board.body.details.evidenceError, /MISSING_ARTIFACT/);
    const result = cli(root, 'review', '--change', 'local-flow', '--actor', 'reviewer');
    assert.equal(result.status, 3); assert.match(result.body.code, /MISSING_ARTIFACT/);
    assert.equal(control(root).node, 'VERIFY');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('approval refuses a source changed after the plan was imported', () => {
  const root = temp();
  try {
    prepareRepo(root);
    assert.equal(cli(root, 'plan', '--change', 'local-flow', '--file', '.sdd/local/plans/plan.json').status, 0);
    writeFileSync(join(root, 'spec.md'), 'revised business specification\n');
    const result = cli(root, 'approve', '--change', 'local-flow', '--actor', 'developer');
    assert.equal(result.body.code, 'SOURCE_MISMATCH');
    assert.equal(control(root).node, 'DRAFT');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('two sequential tasks run their own checks before a separate combined verification', () => {
  const root = temp();
  try {
    prepareRepo(root);
    const p = validatePlan(JSON.parse(readFileSync(join(root, '.sdd', 'local', 'plans', 'plan.json'), 'utf8')));
    const [first] = p.checks;
    function check(id: string, path: string): Plan['checks'][number] {
      return { ...first, id, argv: ['-e', `const fs = require('node:fs'); const ok = fs.existsSync(${JSON.stringify(path)});
        fs.writeFileSync(process.env.SDD_REPORT, '<testsuite><testcase classname="flow" name="valid">' + (ok ? '' : '<failure/>') + '</testcase></testsuite>');
        process.exitCode = ok ? 0 : 1;`] };
    }
    p.tier = 'L2';
    p.checks.push(check('second', 'src/second.txt'), check('combined', 'src/second.txt'));
    p.tasks.push({ id: 't2', outcome: 'second marker exists', scenarioIds: ['valid'], writeScope: ['src/second.txt'], dependsOn: ['t1'], checkIds: ['second'] });
    writeFileSync(join(root, '.sdd', 'local', 'plans', 'plan.json'), JSON.stringify(p));
    const cmd = (name: string, ...args: string[]) => cli(root, name, '--change', 'local-flow', ...args);
    const author = ['--actor', 'fixture-owner'];
    assert.equal(cmd('plan', '--file', '.sdd/local/plans/plan.json').status, 0);
    assert.equal(cmd('approve', ...author).status, 0);
    assert.equal(cmd('run', '--attempt', 'attempt-1').status, 0);
    writeFileSync(join(root, 'src', 'app.txt'), 'ready\n');
    git(root, 'add', 'src/app.txt');
    git(root, '-c', 'user.name=SDD E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-qm', 'first');
    assert.equal(cmd('record', '--attempt', 'attempt-1').status, 0);
    const firstCheck = cmd('verify', ...author);
    assert.equal(firstCheck.status, 0, firstCheck.stdout);
    assert.equal(firstCheck.body.node, 'READY');
    assert.deepEqual(control(root).receipts.map((r: {checkId: string}) => r.checkId), ['behavior']);
    assert.equal(cmd('run', '--attempt', 'attempt-1').body.code, 'DUPLICATE_ATTEMPT');
    assert.equal(cmd('run', '--attempt', 'attempt-2').status, 0);
    writeFileSync(join(root, 'src', 'second.txt'), 'ready\n');
    git(root, 'add', 'src/second.txt');
    git(root, '-c', 'user.name=SDD E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-qm', 'second');
    assert.equal(cmd('record', '--attempt', 'attempt-2').status, 0);
    assert.equal(cmd('verify', ...author).body.node, 'VERIFY');
    assert.equal(cmd('review', ...author).body.code, 'REVIEW_BLOCKED');
    assert.equal(cmd('verify', ...author).status, 0);
    const current = control(root);
    assert.deepEqual(current.receipts.slice(-3).map((r: {checkId: string}) => r.checkId), ['behavior', 'second', 'combined']);
    assert.ok(current.receipts.slice(-3).every((r: {candidateId: string}) => r.candidateId === 'attempt-2'));
    const opened = cmd('review', ...author);
    assert.equal(opened.body.code, 'REVIEW_READY');
    assert.equal(cmd('review', ...author, '--evidence', 'sha256:' + '0'.repeat(64)).body.code, 'REVIEW_DIGEST_MISMATCH');
    assert.equal(cmd('review', ...author, '--evidence', opened.body.details.evidenceDigest).body.code, 'REVIEW_APPROVED');
    assert.equal(cmd('archive', ...author).body.node, 'ARCHIVED');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('redo after a finished failure requires a new attempt and keeps old failed evidence', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'still-todo').status, 0);
    const cmd = (name: string, ...args: string[]) => cli(root, name, '--change', 'local-flow', ...args);
    assert.equal(cmd('verify', '--actor', 'runner').body.code, 'VERIFY_FAILED');
    const redone = cmd('redo', '--task', 't1', '--actor', 'developer');
    assert.equal(redone.status, 0, redone.stdout);
    assert.equal(redone.body.node, 'READY');
    rmSync(join(root, control(root).receipts[0].reportPath));
    assert.equal(cmd('run', '--attempt', 'attempt-1').body.code, 'DUPLICATE_ATTEMPT');
    assert.equal(cmd('run', '--attempt', 'attempt-2').status, 0);
    writeFileSync(join(root, 'src', 'app.txt'), 'ready\n');
    git(root, 'add', 'src/app.txt');
    git(root, '-c', 'user.name=SDD E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '-qm', 'repair');
    assert.equal(cmd('record', '--attempt', 'attempt-2').status, 0);
    assert.equal(cmd('verify', '--actor', 'runner').body.node, 'VERIFY');
    assert.deepEqual(control(root).receipts.map((r: {result: string}) => r.result), ['fail', 'pass']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('an unauthorized command is refused before reserving any execution', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'ready', p => { p.checks[0].executable = 'not-approved'; }).status, 0);
    const result = cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner');
    assert.equal(result.body.code, 'UNAUTHORIZED_EXECUTABLE');
    assert.deepEqual(control(root).latestRuns, []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a check that exits with a non-file report persists a redoable failure', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'ready', p => {
      p.checks[0].argv = ['-e', "require('node:fs').mkdirSync(process.env.SDD_REPORT)"];
    }).status, 0);
    const result = cli(root, 'verify', '--change', 'local-flow', '--actor', 'runner');
    assert.equal(result.body.code, 'VERIFY_FAILED', result.stdout);
    assert.equal(result.body.details.observations[0].reasonCode, 'BAD_REPORT');
    assert.equal(control(root).latestRuns[0].state, 'ended');
    assert.equal(cli(root, 'redo', '--change', 'local-flow', '--actor', 'runner', '--task', 't1').body.node, 'READY');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('recovery leaves a live check owner and its sequence intact', () => {
  const root = temp();
  try {
    assert.equal(flowToRecord(root, 'ready').status, 0);
    const { plan, control } = loadChange(root, 'local-flow');
    beginRun(plan, control, {
      runId: 'live-run', checkId: 'behavior', checkSeq: 1,
      candidateId: 'attempt-1', policyDigest: control.policyDigest, ownerPid: process.pid
    });
    const { seq } = saveControl(root, 'local-flow', control, 'begin-run');
    const result = cli(root, 'recover', '--change', 'local-flow', '--actor', 'runner');
    assert.equal(result.body.code, 'PROCESS_MAY_EXIST', result.stdout);
    const after = loadChange(root, 'local-flow').control;
    assert.equal(after.seq, seq);
    assert.equal(after.latestRuns[0].state, 'running');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
