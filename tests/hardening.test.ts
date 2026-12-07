import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as wf from '../src/core/workflow.ts';
import * as io from '../src/io/toolkit.ts';
const core = wf as any; const toolkit = io as any;

function plan(base: string) {
  return { schemaVersion: '4.2.0', changeId: 'hardening', baseCommit: base, tier: 'L1',
    sourceRefs: [{ path: 'spec.md', digest: 'sha256:' + 'b'.repeat(64), status: 'effective' }],
    scenarios: [{ id: 'valid', expected: 'actual result', required: true }],
    tasks: [{ id: 't1', outcome: 'observable result', scenarioIds: ['valid'], writeScope: ['src'], dependsOn: [], checkIds: ['behavior'] }],
    checks: [{ id: 'behavior', executable: 'node', argv: ['check.cjs'], cwd: '.', mode: 'junit', expectedCases: [{ classname: 'flow', name: 'valid' }], timeoutMs: 5000, freshnessSec: 3600, required: true }],
    protectedPaths: ['spec.md', 'check.cjs'] };
}
function git(root: string, ...args: string[]) { const r=spawnSync('git',['-C',root,...args],{encoding:'utf8'}); assert.equal(r.status,0,r.stderr||r.stdout); return r.stdout.trim(); }
function temp(prefix='sdd-hard-') { return mkdtempSync(join(tmpdir(),prefix)); }

test('running pre-registration, unresolved recovery and policy-bound receipts are explicit', () => {
  assert.equal(typeof core.beginRun, 'function'); assert.equal(typeof core.markUnresolved, 'function');
  const p = wf.validatePlan(plan('a'.repeat(40)));
  const c = wf.makeControl('hardening');
  const policyDigest = 'sha256:' + 'e'.repeat(64);
  wf.approve(p, c, 'developer', policyDigest);
  assert.equal(c.policyDigest, policyDigest);
  assert.equal(wf.validateControl(c).previousRecordRef, null);
  wf.prepare(p, c, 'attempt-1');
  wf.recordCandidate(p, c, 'attempt-1', 'c'.repeat(40), ['src/app.txt']);
  const candidate = c.candidates[0].id;
  core.beginRun(p, c, { runId: 'run-1', checkId: 'behavior', checkSeq: 1, candidateId: candidate, policyDigest });
  assert.equal(c.latestRuns[0].state, 'running');
  assert.equal(wf.coverage(p, c, Date.now()).complete, false);
  const checkDigest = wf.digest({ check: p.checks[0], policyDigest });
  const receipt = { runId: 'run-1', checkId: 'behavior', checkSeq: 1, candidateId: candidate, policyDigest,
    planRevision: wf.digest(p), checkDigest, result: 'pass', endedAt: new Date().toISOString(),
    reportPath: '.sdd/local/runs/run-1/junit.xml', reportDigest: 'sha256:' + 'd'.repeat(64),
    cases: [{ classname: 'flow', name: 'valid', result: 'pass' }] };
  wf.recordRun(p, c, receipt, 'ended');
  assert.equal(c.latestRuns.length, 1); assert.equal(c.latestRuns[0].state, 'ended');
  assert.equal(wf.coverage(p, c, Date.now()).complete, true);
  core.beginRun(p, c, { runId: 'run-2', checkId: 'behavior', checkSeq: 2, candidateId: candidate, policyDigest });
  core.markUnresolved(c);
  assert.equal(c.latestRuns.at(-1).state, 'unresolved');
  assert.equal(wf.coverage(p, c, Date.now()).complete, false);
  assert.throws(() => wf.beginRun(p, c, { runId: 'run-3', checkId: 'behavior', checkSeq: 3, candidateId: candidate, policyDigest }), /RUN_OPEN/);
  assert.equal(c.latestRuns.length, 2);
});

test('verification target rejects a dirty source tree and protects project policies', () => {
  assert.equal(typeof toolkit.assertVerificationTarget, 'function');
  const root = temp();
  try {
    git(root, 'init', '-q'); mkdirSync(join(root,'src'));
    writeFileSync(join(root,'.gitignore'),'.sdd/local/\n');
    writeFileSync(join(root,'src','app.txt'),'todo\n');
    toolkit.initialize(root, 'hardening');
    git(root, 'add', '-A'); git(root, '-c','user.name=SDD Hard','-c','user.email=hard@example.invalid','commit','-q','-m','base');
    const target = git(root, 'rev-parse', 'HEAD');
    toolkit.assertVerificationTarget(root, 'hardening', target);
    writeFileSync(join(root,'src','app.txt'),'unregistered change\n');
    assert.throws(() => toolkit.assertVerificationTarget(root, 'hardening', target), /DIRTY_WORKTREE/);
    git(root, 'checkout', '--', 'src/app.txt');
    writeFileSync(join(root,'.sdd','project.json'),'tampered\n');
    assert.throws(() => toolkit.assertVerificationTarget(root, 'hardening', target), /DIRTY_WORKTREE/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('dead stale lock can be recovered only as an explicit unresolved observation', () => {
  assert.equal(typeof toolkit.recoverStaleLock, 'function');
  const root = temp();
  try {
    toolkit.initialize(root, 'hardening');
    const lock = join(root,'.sdd','local','locks','hardening.lock');
    mkdirSync(join(root,'.sdd','local','locks'),{recursive:true});
    writeFileSync(lock, JSON.stringify({ pid: 999999999, at: new Date().toISOString(), token: 'dead', seq: 0 }) + '\n');
    const guard = lock + '.recover';
    writeFileSync(guard, 'another recovery owns the guard', { flag: 'wx' });
    assert.throws(() => toolkit.recoverStaleLock(root, 'hardening', 'reviewer'), /CONCURRENT_WRITE/);
    assert.equal(existsSync(lock), true);
    rmSync(guard);
    const result = toolkit.recoverStaleLock(root, 'hardening', 'reviewer');
    assert.equal(result.removed, true); assert.equal(existsSync(lock), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('deriveAction refuses to propose another advance while a run is open', () => {
  const p = wf.validatePlan(plan('a'.repeat(40)));
  const c = wf.makeControl('hardening');
  const policyDigest = 'sha256:' + 'e'.repeat(64);
  wf.approve(p, c, 'developer', policyDigest);
  wf.prepare(p, c, 'attempt-1');
  wf.recordCandidate(p, c, 'attempt-1', 'c'.repeat(40), ['src/app.txt']);
  core.beginRun(p, c, { runId: 'open-run', checkId: 'behavior', checkSeq: 1, candidateId: c.candidates[0].id, policyDigest });
  assert.equal(wf.deriveAction(p, c).kind, 'investigate');
});

test('JUnit summary mismatch cannot be reported as a clean pass', () => {
  assert.equal(typeof toolkit.parseJUnit, 'function');
  assert.throws(() => toolkit.parseJUnit('<testsuite tests="2" failures="0" errors="0" skipped="0"><testcase classname="flow" name="valid"/></testsuite>', [{classname:'flow',name:'valid'}]), /SUMMARY_MISMATCH/);
});
