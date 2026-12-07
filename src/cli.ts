#!/usr/bin/env node
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { approve, archive, beginReview, beginRun, completeTask, currentEvidence, deriveAction, digest, makeControl, markUnresolved, predecessorEvidence, prepare, recordCandidate, recordRun, redo, requiredChecks, review, reviewDigest, validatePlan, type ActionPacket, type Control, type Plan } from './core/workflow.ts';
import { assertCandidate, assertCandidateStart, assertCheckAllowed, assertOwnerStopped, assertReceiptArtifacts, assertVerificationTarget, createChange, fileDigest, gitHead, initialize, loadChange, policyDigest, readJson, recoverStaleLock, resolveInside, runCheck, saveControl } from './io/toolkit.ts';

const args = process.argv.slice(2);
const command = args[0] ?? 'help';
const changeId = option('change') ?? null;
const root = resolve(option('root') ?? process.cwd());
function option(name: string): string | undefined { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : undefined; }
function hasFlag(name: string): boolean { return args.includes('--' + name); }
function required(name: string): string { const value = option(name); if (!value) throw new CliError('MISSING_OPTION:' + name, 2); return value; }
class CliError extends Error {
  code: string;
  exit: number;
  constructor(code: string, exit: number) { super(code); this.code = code; this.exit = exit; }
}
function fail(code: string, exit = 1): never { throw new CliError(code, exit); }
function emit(body: { changeId?: string; code: string; node?: Control['node']; next?: ActionPacket; details: object }): void { process.stdout.write(JSON.stringify({ ok: true, command, changeId, node: null, next: null, ...body }) + '\n'); }
function emitFailure(code: string, exit: number, details: object = {}): void { process.stdout.write(JSON.stringify({ ok: false, command, changeId, code, node: null, next: null, details }) + '\n'); process.exitCode = exit; }
function writeLocal(rel: string, content: string): void { const abs = resolveInside(root, rel); mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content, { encoding: 'utf8', flag: 'wx' }); }
function publish(id: string, control: Control, reason: string): number { return saveControl(root, id, control, reason).seq; }
function currentPolicy(): string { return policyDigest(root); }
function ensurePolicy(control: Control): string {
  if (!control.policyDigest || control.policyDigest !== currentPolicy()) fail('POLICY_CHANGED', 3);
  return control.policyDigest;
}
function ensureSources(plan: Plan): void {
  for (const source of plan.sourceRefs) {
    let actual: string;
    try { actual = fileDigest(root, source.path); }
    catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') fail('SOURCE_MISMATCH', 2);
      throw error;
    }
    if (actual !== source.digest) fail('SOURCE_MISMATCH', 2);
  }
}
function ensureFinalCandidate(id: string, plan: Plan, control: Control, now: number): void {
  const candidate = control.candidates.at(-1);
  if (!candidate) fail('WRONG_CANDIDATE', 1);
  assertVerificationTarget(root, id, candidate.targetCommit);
  assertReceiptArtifacts(root, currentEvidence(plan, control, now).receipts);
  ensurePolicy(control);
}
function inspectEvidence(plan: Plan, control: Control, now: number) {
  const { receipts, ...coverage } = currentEvidence(plan, control, now);
  let evidenceError: string | null = null;
  try { assertReceiptArtifacts(root, receipts); } catch (error) {
    if (!(error instanceof Error) || !/^(MISSING_ARTIFACT|ARTIFACT_CHANGED):/.test(error.message)) throw error;
    coverage.complete = false;
    evidenceError = error.message;
  }
  const next = deriveAction(plan, control, now);
  return { coverage, evidenceError, next: evidenceError ? { ...next, kind: 'investigate' as const, expectedObservation: evidenceError } : next };
}
function handoffText(control: Control): string {
  const candidate = control.candidates.at(-1);
  return '# Local CLI handoff\n\nstatus: ' + control.node + '\nchangeId: ' + control.changeId + '\nplanRevision: ' + (control.planRevision ?? 'none') + '\npolicyDigest: ' + (control.policyDigest ?? 'none') + '\nseq: ' + control.seq + '\ntargetCommit: ' + (candidate?.targetCommit ?? control.archive?.targetCommit ?? 'none') + '\nreceipts: ' + control.receipts.length + '\narchive: ' + (control.archive ? control.archive.digest : 'none') + '\n\nverificationLimit: local CLI and temporary Git fixture only; external projects, host adapters and protected CI are NOT_RUN.\n';
}
function exportHandoff(path: string, control: Control): 'written' | 'existing' {
  try { writeLocal(path, handoffText(control)); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST' && statSync(resolveInside(root, path)).isFile()) return 'existing';
    throw new Error('HANDOFF_WRITE_FAILED: archived control is unchanged; retry with handoff --write', { cause: error });
  }
  return 'written';
}
function exitFor(code: string): number {
  const base = code.split(':')[0];
  if (base === 'INVALID_COMMAND') return 2;
  if (['INVALID_PLAN','SOURCE_MISMATCH','UNSAFE_PATH','INVALID_JSON','MISSING_OPTION','ALREADY_EXISTS','CHANGE_ID_MISMATCH','UNAUTHORIZED_EXECUTABLE','UNSAFE_XML','PLATFORM_UNSUPPORTED','DUPLICATE_ID','INVALID_DEPENDENCY','UNMAPPED_REFERENCE','UNMAPPED_SCENARIO','BEHAVIOR_CHECK_REQUIRED','ACTOR_REQUIRED','PATH_ESCAPE','SYMLINK_ESCAPE','DUPLICATE_OR_MISSING_CASE','SUMMARY_MISMATCH','BAD_REPORT','REPORT_TOO_LARGE','REPORT_MISSING','WRITE_FAILED','EMPTY_CANDIDATE','TASK_NOT_FOUND','INVALID_RECEIPT_CASES','DUPLICATE_RUN','INVALID_CHECK_SEQ','DUPLICATE_ATTEMPT','CHECK_CWD_INVALID'].includes(base)) return 2;
  if (['STALE_CONTROL','CONCURRENT_WRITE','DIRTY_WORKTREE','HEAD_MISMATCH','NOT_DESCENDANT','ALREADY_INITIALIZED','BASE_MISMATCH','POLICY_CHANGED','POLICY_MISSING','GIT_FAILED','MISSING_ARTIFACT','ARTIFACT_CHANGED','PROCESS_MAY_EXIST','LOCK_PROCESS_UNKNOWN','BAD_LOCK','NO_LOCK','HISTORY_INVALID','REVIEW_DIGEST_MISMATCH','RUN_OPEN'].includes(base)) return 3;
  if (['INVALID_NODE','TASK_BLOCKED','CHECKS_INCOMPLETE','REVIEW_BLOCKED','ARCHIVE_BLOCKED','SCOPE_DRIFT','WRONG_CANDIDATE','STALE_APPROVAL','STALE_CHECK_DEFINITION','WRONG_ATTEMPT','VERIFY_FAILED','CASE_NOT_PASSED','SKIPPED_CASE'].includes(base)) return 1;
  return 4;
}

function main(): void {
  if (command === 'help') {
    emit({ code: 'HELP', details: { commands: ['init','plan','go','board','approve','run','record','verify','review','archive','handoff','recover','redo'] } });
    return;
  }
  if (command === 'init') {
    const result = initialize(root, option('project') ?? 'project', { manageGitignore: hasFlag('manage-gitignore') });
    if (!result.created) fail('ALREADY_INITIALIZED', 3);
    emit({ code: 'INITIALIZED', details: { root, created: result.created, managedGitignore: hasFlag('manage-gitignore') } });
    return;
  }
  if (!changeId) fail('MISSING_OPTION:change', 2);
  const id = changeId;
  if (command === 'plan') {
    const file = required('file');
    const planValue = readJson(root, file);
    let plan: Plan;
    try { plan = validatePlan(planValue); } catch { fail('INVALID_PLAN', 2); }
    if (plan.changeId !== id) fail('CHANGE_ID_MISMATCH', 2);
    if (gitHead(root) !== plan.baseCommit) fail('BASE_MISMATCH', 3);
    ensureSources(plan);
    const specPath = option('spec') ?? plan.sourceRefs[0].path;
    if (!plan.sourceRefs.some(source => source.path === specPath)) fail('SOURCE_MISMATCH', 2);
    const specText = readFileSync(resolveInside(root, specPath), 'utf8');
    const control = makeControl(id);
    control.policyDigest = currentPolicy();
    createChange(root, id, plan, control, specText);
    emit({ changeId: id, code: 'PLAN_CREATED', node: control.node, next: deriveAction(plan, control), details: { planRevision: digest(plan), policyDigest: control.policyDigest, specPath } });
    return;
  }
  const loaded = loadChange(root, id);
  const plan = loaded.plan;
  const control = loaded.control;
  if (['approve','run','record','verify','review','redo','archive'].includes(command)) ensureSources(plan);
  if (command === 'go') {
    const { next, ...observed } = inspectEvidence(plan, control, Date.now());
    emit({ changeId: id, code: 'ACTION_READY', node: control.node, next, details: { seq: control.seq, ...observed, openRuns: control.latestRuns.filter(r => r.state !== 'ended').length } });
    return;
  }
  if (command === 'board') {
    const { next, ...observed } = inspectEvidence(plan, control, Date.now());
    emit({ changeId: id, code: 'BOARD_READY', node: control.node, next, details: { seq: control.seq, completedTaskIds: control.completedTaskIds, ...observed, verificationPass: ['VERIFY','REVIEW','ARCHIVE_READY','ARCHIVED'].includes(control.node) && observed.coverage.complete ? reviewDigest(control) : null, archive: control.archive, openRuns: control.latestRuns.filter(r => r.state !== 'ended').length } });
    return;
  }
  if (command === 'approve') {
    if (gitHead(root) !== plan.baseCommit) fail('BASE_MISMATCH', 3);
    approve(plan, control, required('actor'), ensurePolicy(control));
    const seq = publish(id, control, 'approve');
    emit({ changeId: id, code: 'APPROVED', node: control.node, next: deriveAction(plan, control), details: { seq, planRevision: control.planRevision, policyDigest: control.policyDigest } });
    return;
  }
  if (command === 'run') {
    const attempt = required('attempt');
    ensurePolicy(control);
    const head = gitHead(root);
    prepare(plan, control, attempt, head);
    assertVerificationTarget(root, id, head);
    if (control.activeAttempt) assertCandidateStart(root, control.activeAttempt);
    const predecessor = predecessorEvidence(plan, control, Date.now());
    if (predecessor && !predecessor.complete) fail('CHECKS_INCOMPLETE');
    if (predecessor) assertReceiptArtifacts(root, predecessor.receipts);
    const task = plan.tasks.find(t => t.id === control.activeAttempt?.taskId);
    const packet = { schemaVersion: '4.2.0', protocol: 'AAEP/2.1', changeId: id, attemptId: attempt, taskId: task?.id ?? null,
      planRevision: control.planRevision, policyDigest: control.policyDigest, goal: task?.outcome ?? '', writeScope: task?.writeScope ?? [], protectedPaths: plan.protectedPaths,
      checks: plan.checks.filter(c => task?.checkIds.includes(c.id)), sourceRefs: plan.sourceRefs, next: deriveAction(plan, control) };
    const packetPath = '.sdd/local/packets/' + id + '/' + attempt + '.json';
    writeLocal(packetPath, JSON.stringify(packet, null, 2) + '\n');
    const seq = publish(id, control, 'prepare');
    emit({ changeId: id, code: 'ATTEMPT_PREPARED', node: control.node, next: deriveAction(plan, control), details: { seq, packetPath, taskId: task?.id ?? null } });
    return;
  }
  if (command === 'record') {
    const attempt = required('attempt');
    ensurePolicy(control);
    const target = option('target') ?? gitHead(root);
    const candidate = assertCandidate(root, plan, control, attempt, target);
    recordCandidate(plan, control, attempt, candidate.targetCommit, candidate.changedPaths);
    const seq = publish(id, control, 'record-candidate');
    emit({ changeId: id, code: 'CANDIDATE_RECORDED', node: control.node, next: deriveAction(plan, control), details: { seq, targetCommit: candidate.targetCommit, changedPaths: candidate.changedPaths } });
    return;
  }
  if (command === 'verify') {
    const actor = required('actor');
    const boundPolicy = ensurePolicy(control);
    if (control.node !== 'TASK_CHECK' && control.node !== 'VERIFY') fail('INVALID_NODE', 1);
    const candidate = control.candidates.at(-1);
    if (!candidate) fail('WRONG_CANDIDATE', 1);
    assertVerificationTarget(root, id, candidate.targetCommit);
    let seq = control.seq;
    const observations: Array<{ checkId: string; runId: string; reasonCode: string; reportPath: string }> = [];
    const checks = requiredChecks(plan, control);
    for (const check of checks) assertCheckAllowed(root, check, boundPolicy);
    const batchId = 'batch-' + randomBytes(12).toString('hex');
    for (const check of checks) {
      const checkSeq = Math.max(0, ...control.latestRuns.filter(r => r.candidateId === candidate.id && r.checkId === check.id).map(r => r.checkSeq)) + 1;
      const runId = 'run-' + randomBytes(12).toString('hex');
      beginRun(plan, control, { runId, checkId: check.id, checkSeq, candidateId: candidate.id, policyDigest: boundPolicy, batchId, ownerPid: process.pid });
      seq = publish(id, control, 'begin-run');
      try {
        const outcome = runCheck(root, check, runId, boundPolicy);
        observations.push({ checkId: check.id, runId, reasonCode: outcome.reasonCode, reportPath: outcome.reportPath });
        if (!outcome.terminationKnown) {
          markUnresolved(control, [runId]);
          seq = publish(id, control, 'verify-unresolved');
          emitFailure('RUN_UNRESOLVED', 4, { seq, observations });
          return;
        }
        assertVerificationTarget(root, id, candidate.targetCommit);
        if (outcome.policyDigest !== boundPolicy || currentPolicy() !== boundPolicy) fail('POLICY_CHANGED', 3);
        ensureSources(plan);
        const receipt = { runId, checkId: check.id, checkSeq, candidateId: candidate.id,
          planRevision: digest(plan), checkDigest: digest({ check, policyDigest: boundPolicy }), policyDigest: boundPolicy,
          result: outcome.result, endedAt: outcome.endedAt, reportPath: outcome.reportPath, reportDigest: outcome.reportDigest, cases: outcome.cases };
        recordRun(plan, control, receipt, 'ended');
      } catch (error) {
        if (markUnresolved(control, [runId])) publish(id, control, 'verify-unresolved');
        throw error;
      }
      seq = publish(id, control, 'verify-check');
    }
    const { receipts, ...current } = currentEvidence(plan, control, Date.now());
    assertReceiptArtifacts(root, receipts);
    if (!current.complete) { emitFailure('VERIFY_FAILED', 1, { actor, seq, node: control.node, coverage: current, observations }); return; }
    if (control.node === 'TASK_CHECK') { completeTask(plan, control, Date.now()); seq = publish(id, control, 'complete-task'); }
    emit({ changeId: id, code: 'VERIFY_COMPLETE', node: control.node, next: deriveAction(plan, control), details: { actor, seq, coverage: current, observations } });
    return;
  }
  if (command === 'review') {
    const actor = required('actor');
    const now = Date.now();
    ensureFinalCandidate(id, plan, control, now);
    if (control.node === 'VERIFY') {
      beginReview(plan, control, now);
      const seq = publish(id, control, 'begin-review');
      emit({ changeId: id, code: 'REVIEW_READY', node: control.node, next: deriveAction(plan, control), details: { actor, seq, evidenceDigest: reviewDigest(control), receipts: control.receipts } });
      return;
    }
    if (control.node !== 'REVIEW') fail('REVIEW_BLOCKED', 1);
    review(plan, control, actor, now, required('evidence'));
    const seq = publish(id, control, 'review');
    emit({ changeId: id, code: 'REVIEW_APPROVED', node: control.node, next: deriveAction(plan, control), details: { actor, seq } });
    return;
  }
  if (command === 'redo') {
    const actor = required('actor');
    ensurePolicy(control);
    const invalidatedTasks = redo(plan, control, required('task'));
    const seq = publish(id, control, 'redo');
    emit({ changeId: id, code: 'REDO_READY', node: control.node, next: deriveAction(plan, control), details: { actor, seq, invalidatedTasks } });
    return;
  }
  if (command === 'archive') {
    const actor = required('actor');
    if (control.node !== 'ARCHIVE_READY') fail('ARCHIVE_BLOCKED', 1);
    archive(plan, control, Date.now());
    const { seq } = saveControl(root, id, control, 'archive', disk => {
      const now = Date.now();
      ensureSources(disk.plan);
      ensureFinalCandidate(id, disk.plan, disk.control, now);
      archive(disk.plan, disk.control, now);
    });
    const handoffPath = '.sdd/changes/' + id + '/deliverables/05-handoff.md';
    const handoff = exportHandoff(handoffPath, control);
    emit({ changeId: id, code: 'ARCHIVED', node: control.node, next: deriveAction(plan, control), details: { actor, seq, handoffPath, handoff } });
    return;
  }
  if (command === 'recover') {
    const actor = required('actor');
    for (const run of control.latestRuns) if (run.state === 'running' && run.ownerPid !== undefined) assertOwnerStopped(run.ownerPid);
    const lockResult = recoverStaleLock(root, id, actor);
    const count = markUnresolved(control);
    const seq = publish(id, control, 'recover-unresolved');
    emit({ changeId: id, code: 'RECOVERY_RECORDED', node: control.node, next: deriveAction(plan, control), details: { actor, seq, lockResult, unresolvedMarked: count, note: 'unresolved runs remain blocked; no automatic retry' } });
    return;
  }
  if (command === 'handoff') {
    const path = control.archive ? '.sdd/changes/' + id + '/deliverables/05-handoff.md' : null;
    if (!path && hasFlag('write')) fail('INVALID_NODE');
    const exportStatus = path && hasFlag('write') ? exportHandoff(path, control) : null;
    emit({ changeId: id, code: 'HANDOFF_READY', node: control.node, next: deriveAction(plan, control), details: { path, exportStatus, summary: handoffText(control), sources: plan.sourceRefs, archive: control.archive, receipts: control.receipts.length } });
    return;
  }
  fail('INVALID_COMMAND', 2);
}

try { main(); } catch (error) {
  let code = 'INTERNAL_ERROR';
  let exit = 4;
  if (error instanceof CliError) { code = error.code; exit = error.exit; }
  else if (error instanceof Error) { code = error.message.split('\n')[0].slice(0, 160); exit = exitFor(code); }
  emitFailure(code, exit, { errorType: error instanceof Error ? error.name : 'unknown' });
}
