import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as wf from '../src/core/workflow.ts';
const api = wf as any;

function basePlan() {
  return { schemaVersion: '4.2.0', changeId: 'core-extra', baseCommit: 'a'.repeat(40), tier: 'L1',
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

test('control validation is strict and accepts the canonical initial state', () => {
  const c = wf.makeControl('core-extra');
  const parsed = wf.validateControl(c);
  assert.equal(parsed.node, 'DRAFT');
  assert.equal(parsed.previousRecordRef, null);
  assert.throws(() => wf.validateControl({ ...c, unknown: true }));
});

test('deriveAction names the current decision without authorizing execution', () => {
  const p = wf.validatePlan(basePlan()); const c = wf.makeControl('core-extra');
  assert.equal(wf.deriveAction(p, c).kind, 'approve');
  wf.approve(p, c, 'developer');
  const action = wf.deriveAction(p, c);
  assert.equal(action.kind, 'prepare');
  assert.equal(action.command, null);
  assert.match(action.expectedObservation, /attempt/i);
  assert.equal(c.node, 'READY');
});

test('recordRun validates identity and prevents a passing receipt without required cases', () => {
  const p = wf.validatePlan(basePlan()); const c = wf.makeControl('core-extra');
  wf.approve(p, c, 'developer'); wf.prepare(p, c, 'attempt-1');
  wf.recordCandidate(p, c, 'attempt-1', 'c'.repeat(40), ['src/app.txt']);
  const valid = receipt(p, c);
  assert.throws(() => wf.recordRun(p, c, valid, 'ended'), /RUN_NOT_REGISTERED/);
  wf.beginRun(p, c, { runId: valid.runId, checkId: valid.checkId, checkSeq: valid.checkSeq, candidateId: valid.candidateId, policyDigest: valid.policyDigest });
  wf.recordRun(p, c, valid, 'ended');
  assert.equal(c.receipts.length, 1);
  assert.equal(c.latestRuns[0].state, 'ended');
  assert.equal(wf.coverage(p, c, Date.now()).complete, true);
  assert.throws(() => wf.recordRun(p, c, receipt(p, c, { runId: 'run-2', checkSeq: 2, cases: [] }), 'ended'), /INVALID_RECEIPT_CASES/);
  assert.throws(() => wf.recordRun(p, c, receipt(p, c, { runId: 'run-3', checkSeq: 2, candidateId: 'other' }), 'ended'), /WRONG_CANDIDATE/);
  assert.throws(() => wf.recordRun(p, c, receipt(p, c, { runId: 'run-4', checkSeq: 2, planRevision: 'sha256:' + '0'.repeat(64) }), 'ended'), /STALE_CHECK_DEFINITION/);
  assert.throws(() => wf.recordRun(p, c, receipt(p, c, { runId: 'run-5', checkSeq: 2, policyDigest: 'sha256:' + '0'.repeat(64) }), 'ended'), /STALE_CHECK_DEFINITION/);
});

test('beginReview requires complete current coverage and moves only VERIFY to REVIEW', () => {
  const p = wf.validatePlan(basePlan()); const c = wf.makeControl('core-extra');
  wf.approve(p, c, 'developer'); wf.prepare(p, c, 'attempt-1');
  wf.recordCandidate(p, c, 'attempt-1', 'c'.repeat(40), ['src/app.txt']);
  assert.throws(() => wf.beginReview(p, c, Date.now()), /REVIEW_BLOCKED/);
  const taskResult = receipt(p, c);
  wf.beginRun(p, c, { runId: taskResult.runId, checkId: taskResult.checkId, checkSeq: taskResult.checkSeq, candidateId: taskResult.candidateId, policyDigest: taskResult.policyDigest });
  wf.recordRun(p, c, taskResult, 'ended');
  wf.completeTask(p, c, Date.now());
  assert.equal(c.node, 'VERIFY');
  assert.throws(() => wf.beginReview(p, c, Date.now()), /REVIEW_BLOCKED/);
  const finalResult = receipt(p, c, { runId: 'run-2', checkSeq: 2 });
  wf.beginRun(p, c, { runId: finalResult.runId, checkId: finalResult.checkId, checkSeq: finalResult.checkSeq, candidateId: finalResult.candidateId, policyDigest: finalResult.policyDigest });
  wf.recordRun(p, c, finalResult, 'ended');
  wf.beginReview(p, c, Date.now());
  assert.equal(c.node, 'REVIEW');
});
