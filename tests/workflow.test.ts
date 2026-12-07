import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as wf from '../src/core/workflow.ts';

export function planFixture() {
  return { schemaVersion: '4.2.0', changeId: 'sample', baseCommit: 'a'.repeat(40), tier: 'L1',
    sourceRefs: [{ path: 'spec.md', digest: 'sha256:' + 'b'.repeat(64), status: 'effective' }],
    scenarios: [{ id: 'valid', expected: 'actual result', required: true }],
    tasks: [{ id: 't1', outcome: 'observable result', scenarioIds: ['valid'], writeScope: ['src'], dependsOn: [], checkIds: ['behavior'] }],
    checks: [{ id: 'behavior', executable: 'node', argv: ['check.cjs'], cwd: '.', mode: 'junit', expectedCases: [{ classname: 'flow', name: 'valid' }], timeoutMs: 1000, freshnessSec: 3600, required: true }],
    protectedPaths: ['spec.md', 'check.cjs'] };
}
function receipt(p: any, c: any, overrides: any = {}) {
  const policyDigest = String(c.policyDigest);
  return { runId: 'run-1', checkId: 'behavior', checkSeq: 1, candidateId: c.candidates[0].id, policyDigest,
    planRevision: wf.digest(p), checkDigest: wf.digest({ check: p.checks[0], policyDigest }), result: 'pass', endedAt: new Date().toISOString(),
    reportPath: '.sdd/local/runs/run-1/junit.xml', reportDigest: 'sha256:' + 'd'.repeat(64),
    cases: [{ classname: 'flow', name: 'valid', result: 'pass' }], ...overrides };
}

test('strict plan accepts valid data and rejects unknown keys, empty tasks and revoked sources', () => {
  assert.equal(wf.validatePlan(planFixture()).changeId, 'sample');
  assert.throws(() => wf.validatePlan({ ...planFixture(), unknown: true }));
  assert.throws(() => wf.validatePlan({ ...planFixture(), tasks: [] }));
  const p = planFixture(); p.sourceRefs[0].status = 'revoked';
  assert.throws(() => wf.validatePlan(p));
});

test('unknown checks and cyclic dependencies cannot be approved', () => {
  const p = planFixture(); p.tasks[0].checkIds = ['absent'];
  assert.throws(() => wf.validatePlan(p));
  p.tasks[0].checkIds = ['behavior']; p.tasks[0].dependsOn = ['t1'];
  assert.throws(() => wf.validatePlan(p));
});

test('canonical digest ignores object key insertion order', () => {
  assert.equal(wf.digest({ b: 2, a: 1 }), wf.digest({ a: 1, b: 2 }));
});

test('a prepared task requires the matching attempt and cannot complete without checks', () => {
  const p = wf.validatePlan(planFixture());
  const c = wf.makeControl(p.changeId);
  wf.approve(p, c, 'developer');
  wf.prepare(p, c, 'attempt-1');
  assert.equal(c.node, 'ACTIVE');
  assert.throws(() => wf.recordCandidate(p, c, 'wrong-attempt', 'c'.repeat(40), ['src/a.ts']));
  wf.recordCandidate(p, c, 'attempt-1', 'c'.repeat(40), ['src/a.ts']);
  assert.throws(() => wf.completeTask(p, c, Date.now()));
});

test('current receipts permit full workflow while newer failed or running checks hide old green', () => {
  const p = wf.validatePlan(planFixture()); const c = wf.makeControl(p.changeId);
  wf.approve(p, c, 'developer'); wf.prepare(p, c, 'attempt-1');
  wf.recordCandidate(p, c, 'attempt-1', 'c'.repeat(40), ['src/a.ts']);
  const candidate = c.candidates[0];
  const first = receipt(p, c);
  c.receipts.push(first);
  c.latestRuns.push({ runId: 'run-1', checkId: 'behavior', candidateId: candidate.id, checkSeq: 1, state: 'ended' });
  assert.equal(wf.coverage(p, c, Date.now()).complete, true);
  wf.completeTask(p, c, Date.now());
  assert.equal(c.node, 'VERIFY');
  const final = receipt(p, c, { runId: 'run-2', checkSeq: 2 });
  wf.beginRun(p, c, { runId: final.runId, checkId: final.checkId, checkSeq: final.checkSeq, candidateId: final.candidateId, policyDigest: final.policyDigest });
  wf.recordRun(p, c, final, 'ended');
  wf.beginReview(p, c, Date.now());
  wf.review(p, c, 'reviewer', Date.now(), wf.reviewDigest(c));
  wf.archive(p, c, Date.now());
  assert.equal(c.node, 'ARCHIVED');
  c.node = 'ARCHIVE_READY';
  const failed = receipt(p, c, { runId: 'run-3', checkSeq: 3, result: 'fail', cases: [{ classname: 'flow', name: 'valid', result: 'fail' }] });
  c.receipts.push(failed);
  c.latestRuns.push({ runId: 'run-3', checkId: 'behavior', candidateId: candidate.id, checkSeq: 3, state: 'ended', phase: 'final' });
  assert.equal(wf.coverage(p, c, Date.now()).complete, false);
  assert.throws(() => wf.archive(p, c, Date.now()));
  c.latestRuns.push({ runId: 'run-4', checkId: 'behavior', candidateId: candidate.id, checkSeq: 4, state: 'running', phase: 'final' });
  assert.equal(wf.coverage(p, c, Date.now()).complete, false);
  assert.equal(wf.deriveAction(p, c).kind, 'investigate');
});
