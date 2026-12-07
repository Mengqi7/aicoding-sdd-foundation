import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as wf from '../src/core/workflow.ts';
import * as io from '../src/io/toolkit.ts';
const api = io as any;

function plan(base: string) {
  return { schemaVersion: '4.2.0', changeId: 'io-case', baseCommit: base, tier: 'L1',
    sourceRefs: [{ path: 'spec.md', digest: 'sha256:' + 'b'.repeat(64), status: 'effective' }],
    scenarios: [{ id: 'valid', expected: 'actual result', required: true }],
    tasks: [{ id: 't1', outcome: 'observable result', scenarioIds: ['valid'], writeScope: ['src'], dependsOn: [], checkIds: ['behavior'] }],
    checks: [{ id: 'behavior', executable: 'node', argv: ['check.cjs'], cwd: '.', mode: 'junit', expectedCases: [{ classname: 'flow', name: 'valid' }], timeoutMs: 5000, freshnessSec: 3600, required: true }],
    protectedPaths: ['spec.md', 'check.cjs'] };
}
function git(root: string, ...args: string[]) {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout.trim();
}
function commitAll(root: string, message: string) { git(root, 'add', '-A'); git(root, '-c', 'user.name=SDD Test', '-c', 'user.email=sdd@example.invalid', 'commit', '-q', '-m', message); return git(root, 'rev-parse', 'HEAD'); }
function temp(name='sdd-io-') { return mkdtempSync(join(tmpdir(), name)); }
function checkScript() {
  return 'const fs=require("node:fs");const sourceOk=fs.readFileSync("src/app.txt","utf8").includes("ready");const envOk=process.env.HOME===undefined;const ok=sourceOk&&envOk;const failures=ok?0:1;const body=ok?"":"<failure message=\\"not ready\\"/>";fs.writeFileSync(process.env.SDD_REPORT,"<testsuite tests=\\"1\\" failures=\\""+failures+"\\" errors=\\"0\\" skipped=\\"0\\"><testcase classname=\\"flow\\" name=\\"valid\\">"+body+"</testcase></testsuite>");process.exitCode=ok?0:1;';
}

test('initialize creates the fixed layout and manages gitignore only with explicit opt-in', () => {
  const root = temp('sdd-io-中文 ');
  try {
    const first = api.initialize(root, 'self-test', { manageGitignore: true });
    assert.equal(first.created, true);
    assert.equal(readFileSync(join(root,'.sdd','project.json'),'utf8').includes('self-test'), true);
    const ignore = readFileSync(join(root,'.gitignore'),'utf8');
    assert.match(ignore, /sdd-local|sdd\/local/i);
    const second = api.initialize(root, 'other', { manageGitignore: true });
    assert.equal(second.created, false);
    assert.equal(readFileSync(join(root,'.sdd','project.json'),'utf8').includes('self-test'), true);
    assert.equal((readFileSync(join(root,'.gitignore'),'utf8').match(/SDD-LOCAL-BEGIN/g) ?? []).length, 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('safe paths reject absolute, drive, parent and NUL paths', () => {
  const root = temp();
  try {
    assert.equal(api.resolveInside(root,'src/a.txt').startsWith(root), true);
    for (const bad of ['/etc/passwd','C:/x','../x','src/../x','a\\0b']) assert.throws(() => api.resolveInside(root,bad));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('create/load/save control publishes immutable records and rejects stale seq or concurrent lock', () => {
  const root = temp();
  try {
    api.initialize(root,'self-test');
    const p = wf.validatePlan(plan('a'.repeat(40)));
    const c = wf.makeControl(p.changeId);
    c.policyDigest = api.policyDigest(root);
    api.createChange(root, p.changeId, p, c, 'spec\n');
    const loaded = api.loadChange(root,p.changeId);
    assert.equal(loaded.control.seq, 0);
    assert.equal(loaded.plan.changeId, p.changeId);
    const saved = api.saveControl(root,p.changeId,{...c,node:'READY'},'approve');
    assert.match(saved.recordPath, /records/);
    const after = api.loadChange(root,p.changeId).control;
    assert.equal(after.seq, 1);
    assert.equal(after.previousRecordRef.path.endsWith('.json'), true);
    assert.throws(() => api.saveControl(root,p.changeId,{...c,node:'ACTIVE'},'stale'), /STALE_CONTROL/);
    const lock = join(root,'.sdd','local','locks',p.changeId + '.lock');
    mkdirSync(join(root,'.sdd','local','locks'),{recursive:true});
    writeFileSync(lock,'held',{flag:'wx'});
    assert.throws(() => api.saveControl(root,p.changeId,{...after,seq:1},'locked'), /CONCURRENT_WRITE/);
    rmSync(lock,{force:true});
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Git candidate checks full rename delta, descendant target and protected scope', () => {
  const root = temp();
  try {
    git(root,'init','-q'); mkdirSync(join(root,'src'));
    writeFileSync(join(root,'spec.md'),'initial\n');
    writeFileSync(join(root,'src','old file.txt'),'todo\n');
    const base = commitAll(root,'base');
    const p = wf.validatePlan({...plan(base),sourceRefs:[{path:'spec.md',digest:api.fileDigest(root,'spec.md'),status:'effective'}]});
    const c = wf.makeControl(p.changeId);
    c.activeAttempt = { id:'attempt-1', taskId:'t1', sliceBase:base };
    writeFileSync(join(root,'src','ready.txt'),'ready\n');
    rmSync(join(root,'src','old file.txt'));
    const target = commitAll(root,'candidate');
    const result = api.assertCandidate(root,p,c,'attempt-1',target);
    assert.equal(result.targetCommit, target);
    assert.ok(result.changedPaths.some((v:string)=>v.includes('old file.txt')));
    assert.ok(result.changedPaths.some((v:string)=>v.includes('ready.txt')));
    writeFileSync(join(root,'spec.md'),'outside scope\n');
    const badTarget = commitAll(root,'protected change');
    assert.throws(() => api.assertCandidate(root,p,c,'attempt-1',badTarget), /SCOPE_DRIFT/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('runner executes node without shell, parses real JUnit and rejects fake XML', () => {
  const root = temp();
  try {
    api.initialize(root,'self-test'); mkdirSync(join(root,'src'));
    writeFileSync(join(root,'src','app.txt'),'ready\n');
    writeFileSync(join(root,'check.cjs'), checkScript());
    const check = { id:'behavior', executable:'node', argv:['check.cjs'], cwd:'.', mode:'junit', expectedCases:[{classname:'flow',name:'valid'}], timeoutMs:5000, freshnessSec:3600, required:true };
    const pass = api.runCheck(root,check,'run-valid-1');
    assert.equal(pass.result,'pass');
    assert.equal(pass.cases[0].result,'pass');
    assert.equal(existsSync(join(root,pass.reportPath)),true);
    writeFileSync(join(root,'src','app.txt'),'todo\n');
    const fail = api.runCheck(root,check,'run-invalid-1');
    assert.equal(fail.result,'fail');
    assert.throws(() => api.parseJUnit('<!DOCTYPE x [<!ENTITY y "z">]><testsuite/>',check.expectedCases), /UNSAFE_XML/);
    assert.throws(() => api.parseJUnit('<testsuite><testcase classname="flow" name="valid"/><testcase classname="flow" name="valid"/></testsuite>',check.expectedCases), /DUPLICATE_OR_MISSING_CASE/);
    assert.throws(() => api.parseJUnit('<testsuite tests="2" failures="0" errors="0" skipped="0"><testcase classname="flow" name="valid"/></testsuite>',check.expectedCases), /SUMMARY_MISMATCH/);
    assert.throws(() => api.runCheck(root,{...check,executable:'cmd'},'run-unauth-1'), /UNAUTHORIZED_EXECUTABLE/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a green JUnit report does not override the check process exit code', () => {
  const root = temp();
  try {
    io.initialize(root, 'exit-failure');
    const report = '<testsuite tests="1"><testcase classname="flow" name="valid"/></testsuite>';
    const check: wf.Check = { ...wf.validatePlan(plan('a'.repeat(40))).checks[0],
      argv: ['-e', `require('node:fs').writeFileSync(process.env.SDD_REPORT, ${JSON.stringify(report)}); process.exitCode = 2;`] };
    const outcome = io.runCheck(root, check, 'exit-failure-1');
    assert.equal(outcome.exitCode, 2);
    assert.equal(outcome.result, 'fail');
    assert.equal(outcome.reasonCode, 'EXIT_FAILURE');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('reports require valid XML, nonempty cases, and consistent root totals', () => {
  const testcase = '<testcase classname="flow" name="valid"/>';
  const expected = [{ classname: 'flow', name: 'valid' }];
  assert.throws(() => io.parseJUnit('<testsuite>' + testcase, expected), /BAD_REPORT/);
  assert.throws(() => io.parseJUnit('<testsuite tests="0"/>', []), /BAD_REPORT/);
  assert.throws(() => io.parseJUnit(`<testsuites failures="1"><testsuite>${testcase}</testsuite></testsuites>`, expected), /SUMMARY_MISMATCH/);
  assert.throws(() => io.parseJUnit(`<testsuite>${testcase}<testsuite><testcase classname="flow" name="nested"><failure/></testcase></testsuite></testsuite>`, expected), /BAD_REPORT/);
});

test('publishing refuses a changed plan even though the control sequence has not changed', () => {
  const root = temp();
  try {
    io.initialize(root, 'stale-plan');
    const p = wf.validatePlan(plan('a'.repeat(40)));
    const c = wf.makeControl(p.changeId);
    c.policyDigest = io.policyDigest(root);
    io.createChange(root, p.changeId, p, c, 'spec\n');
    wf.approve(p, c, 'developer', c.policyDigest);
    p.tasks[0].outcome = 'different approved behavior';
    writeFileSync(join(root, '.sdd', 'changes', p.changeId, 'plan.json'), JSON.stringify(p));
    assert.throws(() => io.saveControl(root, p.changeId, c, 'approve'), /STALE_APPROVAL/);
    assert.equal(io.loadChange(root, p.changeId).control.node, 'DRAFT');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a published control refuses missing history even in the presence of orphan records', () => {
  const root = temp();
  try {
    io.initialize(root, 'history');
    const p = wf.validatePlan(plan('a'.repeat(40)));
    const c = wf.makeControl(p.changeId);
    c.policyDigest = io.policyDigest(root);
    io.createChange(root, p.changeId, p, c, 'spec\n');
    wf.approve(p, c, 'developer', c.policyDigest);
    io.saveControl(root, p.changeId, c, 'approve');
    const first = c.previousRecordRef;
    assert.ok(first);
    wf.prepare(p, c, 'attempt-1');
    io.saveControl(root, p.changeId, c, 'prepare');
    writeFileSync(join(root, '.sdd', 'changes', p.changeId, 'records', 'orphan.json'), 'interrupted write');
    assert.equal(io.loadChange(root, p.changeId).control.node, 'ACTIVE');
    rmSync(join(root, first.path));
    assert.throws(() => io.loadChange(root, p.changeId), /HISTORY_INVALID/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('init refuses a pre-existing policy without publishing a partial project', () => {
  const root = temp();
  try {
    const policies = join(root, '.sdd', 'policies');
    mkdirSync(policies, { recursive: true });
    writeFileSync(join(policies, 'checks.json'), 'existing policy');
    assert.throws(() => io.initialize(root, 'new'), /ALREADY_EXISTS/);
    assert.equal(readFileSync(join(policies, 'checks.json'), 'utf8'), 'existing policy');
    assert.equal(existsSync(join(root, '.sdd', 'project.json')), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
