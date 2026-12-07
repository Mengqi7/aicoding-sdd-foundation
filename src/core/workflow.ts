import { createHash } from 'node:crypto';
import { z } from 'zod';

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/);
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const path = z.string().min(1).refine(v => !v.includes('\0') && !v.includes('\\') && !v.startsWith('/') && !/^[a-z]:/i.test(v) && !v.split('/').includes('..'), 'unsafe path');
export const CheckSchema = z.strictObject({ id, executable: z.string().min(1), argv: z.array(z.string()), cwd: path,
  mode: z.enum(['exit', 'junit']), expectedCases: z.array(z.strictObject({ classname: z.string(), name: z.string().min(1) })),
  timeoutMs: z.number().int().min(1).max(300000), freshnessSec: z.number().int().positive(), required: z.boolean() });
export const PlanSchema = z.strictObject({ schemaVersion: z.literal('4.2.0'), changeId: id, baseCommit: oid, tier: z.enum(['L0','L1','L2']),
  sourceRefs: z.array(z.strictObject({ path, digest: hash, status: z.literal('effective') })).min(1),
  scenarios: z.array(z.strictObject({ id, expected: z.string().min(1), required: z.boolean() })).min(1),
  tasks: z.array(z.strictObject({ id, outcome: z.string().min(1), scenarioIds: z.array(id).min(1), writeScope: z.array(path).min(1), dependsOn: z.array(id), checkIds: z.array(id).min(1) })).min(1),
  checks: z.array(CheckSchema).min(1), protectedPaths: z.array(path) });
export type Plan = z.infer<typeof PlanSchema>;
export type Check = z.infer<typeof CheckSchema>;
export type Node = 'DRAFT'|'READY'|'ACTIVE'|'TASK_CHECK'|'VERIFY'|'REVIEW'|'ARCHIVE_READY'|'ARCHIVED';
export interface Candidate { id: string; taskId: string; attemptId: string; targetCommit: string; sliceBase: string; changedPaths: string[] }
export interface Receipt { runId: string; checkId: string; checkSeq: number; candidateId: string; planRevision: string; checkDigest: string; policyDigest: string; result: 'pass'|'fail'|'skipped'; endedAt: string; reportPath: string; reportDigest: string; cases: Array<{classname:string;name:string;result:'pass'|'fail'|'skipped'}> }
export interface Control { schemaVersion: '4.2.0'; changeId: string; seq: number; node: Node; planRevision: string|null; policyDigest: string|null; previousRecordRef: {path:string;digest:string}|null;
  approval: {actor:string;revision:string}|null; activeAttempt: {id:string;taskId:string;sliceBase:string;startCommit?:string}|null;
  candidates: Candidate[]; receipts: Receipt[]; latestRuns: Array<{runId:string;checkId:string;candidateId:string;checkSeq:number;state:'running'|'ended'|'unresolved';phase?:'task'|'final';batchId?:string;ownerPid?:number}>;
  completedTaskIds: string[]; review: {actor:string;digest:string}|null; archive: {at:string;digest:string;targetCommit:string}|null }
export function digest(value: unknown): string {
  const normalize = (v: any): any => Array.isArray(v) ? v.map(normalize) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k,normalize(v[k])])) : v;
  return 'sha256:' + createHash('sha256').update(JSON.stringify(normalize(value))).digest('hex');
}
function expectedCheckDigest(c: Control, check: Check): string { return digest({ check, policyDigest: c.policyDigest }); }
export function validatePlan(value: unknown): Plan {
  const p = PlanSchema.parse(value);
  if (p.tier === 'L1' && p.tasks.length !== 1) throw new Error('INVALID_TIER');
  for (const list of [p.tasks,p.checks,p.scenarios]) if (new Set(list.map(v=>v.id)).size !== list.length) throw new Error('DUPLICATE_ID');
  p.tasks.forEach((t,index)=>{
    if(t.dependsOn.some(d=>!p.tasks.slice(0,index).some(v=>v.id===d))) throw new Error('INVALID_DEPENDENCY');
    if(t.checkIds.some(c=>!p.checks.some(v=>v.id===c)) || t.scenarioIds.some(s=>!p.scenarios.some(v=>v.id===s))) throw new Error('UNMAPPED_REFERENCE');
    if (p.tier !== 'L0' && !p.checks.some(c => c.required && t.checkIds.includes(c.id))) throw new Error('REQUIRED_CHECK_MISSING');
    if(p.scenarios.some(s=>s.required && t.scenarioIds.includes(s.id)) && !t.checkIds.some(c=>p.checks.some(v=>v.id===c && v.required && v.mode==='junit' && v.expectedCases.length))) throw new Error('BEHAVIOR_CHECK_REQUIRED');
  });
  if(p.scenarios.some(s=>s.required && !p.tasks.some(t=>t.scenarioIds.includes(s.id)))) throw new Error('UNMAPPED_SCENARIO');
  return p;
}
export function makeControl(changeId: string): Control { id.parse(changeId); return {schemaVersion:'4.2.0',changeId,seq:0,node:'DRAFT',planRevision:null,policyDigest:null,previousRecordRef:null,approval:null,activeAttempt:null,candidates:[],receipts:[],latestRuns:[],completedTaskIds:[],review:null,archive:null}; }
function ensurePlan(p: Plan,c:Control) { if(c.changeId!==p.changeId || c.planRevision!==digest(p) || c.approval?.revision!==digest(p) || !c.policyDigest) throw new Error('STALE_APPROVAL'); }
export function approve(p:Plan,c:Control,actor:string,policyDigest:string=digest(p)) { validatePlan(p); hash.parse(policyDigest); if(c.node!=='DRAFT'||c.activeAttempt) throw new Error('INVALID_NODE'); if(!actor.trim()) throw new Error('ACTOR_REQUIRED'); c.planRevision=digest(p);c.policyDigest=policyDigest;c.approval={actor,revision:digest(p)};c.node='READY'; }
function hasOpenRun(c: Control): boolean { return c.latestRuns.some(r => r.state !== 'ended'); }
export function prepare(p: Plan, c: Control, attemptId: string, startCommit?: string) {
  ensurePlan(p, c);
  id.parse(attemptId);
  if (c.node !== 'READY' || c.activeAttempt || p.tier === 'L0') throw new Error('INVALID_NODE');
  if (hasOpenRun(c)) throw new Error('RUN_OPEN');
  if (c.candidates.some(candidate => candidate.attemptId === attemptId)) throw new Error('DUPLICATE_ATTEMPT');
  const task = p.tasks[c.completedTaskIds.length];
  if (!task || task.dependsOn.some(d => !c.completedTaskIds.includes(d))) throw new Error('TASK_BLOCKED');
  const previousTask = c.completedTaskIds.at(-1);
  const predecessor = c.candidates.filter(candidate => candidate.taskId === previousTask).at(-1);
  if (previousTask && !predecessor) throw new Error('TASK_BLOCKED');
  const sliceBase = predecessor?.targetCommit ?? p.baseCommit;
  const priorTarget = c.candidates.filter(candidate => candidate.taskId === task.id).at(-1)?.targetCommit;
  if (startCommit !== undefined && startCommit !== sliceBase && startCommit !== priorTarget) throw new Error('HEAD_MISMATCH');
  c.activeAttempt = { id: attemptId, taskId: task.id, sliceBase, startCommit: startCommit ?? sliceBase };
  c.node = 'ACTIVE';
}
export function redo(p: Plan, c: Control, taskId: string): string[] {
  ensurePlan(p, c);
  if (c.node === 'DRAFT' || c.node === 'ACTIVE' || c.node === 'ARCHIVED' || c.activeAttempt) throw new Error('INVALID_NODE');
  if (hasOpenRun(c)) throw new Error('RUN_OPEN');
  const index = p.tasks.findIndex(task => task.id === taskId);
  if (index < 0 || !c.candidates.some(candidate => candidate.taskId === taskId) || index > c.completedTaskIds.length) throw new Error('TASK_NOT_FOUND');
  const invalidatedTasks = c.completedTaskIds.splice(index);
  c.review = null;
  c.archive = null;
  c.node = 'READY';
  return invalidatedTasks;
}
export function recordCandidate(p:Plan,c:Control,attemptId:string,targetCommit:string,changedPaths:string[]) { ensurePlan(p,c);oid.parse(targetCommit);if(c.node!=='ACTIVE'||c.activeAttempt?.id!==attemptId)throw new Error('WRONG_ATTEMPT'); const a=c.activeAttempt; c.candidates.push({id:attemptId,taskId:a.taskId,attemptId,targetCommit,sliceBase:a.sliceBase,changedPaths});c.activeAttempt=null;c.node='TASK_CHECK';c.review=null;c.archive=null; }
export function requiredChecks(p: Plan, c: Control): Check[] {
  const task = c.node === 'TASK_CHECK' ? p.tasks.find(t => t.id === c.candidates.at(-1)?.taskId) : undefined;
  if (c.node === 'TASK_CHECK' && !task) throw new Error('TASK_NOT_FOUND');
  return p.checks.filter(check => check.required && (!task || task.checkIds.includes(check.id)));
}
function candidateCoverage(p: Plan, c: Control, now: number, candidate: Candidate | undefined, checks: Check[], phase: 'task' | 'final') {
  const missing: string[] = [];
  const receipts: Receipt[] = [];
  const runs = c.latestRuns.filter(r => r.candidateId === candidate?.id && (r.phase ?? 'task') === phase);
  const batch = runs.at(-1)?.batchId;
  for(const check of checks){
    const run=runs.filter(r=>r.checkId===check.id).sort((a,b)=>b.checkSeq-a.checkSeq)[0];
    const r=c.receipts.find(r=>r.runId===run?.runId);
    if(!r||run?.batchId!==batch||run?.state!=='ended'||r.result!=='pass'||r.planRevision!==digest(p)||r.policyDigest!==c.policyDigest||r.checkDigest!==expectedCheckDigest(c,check)||r.candidateId!==candidate?.id||!Number.isFinite(Date.parse(r.endedAt))||Date.parse(r.endedAt)>now||now-Date.parse(r.endedAt)>check.freshnessSec*1000||check.expectedCases.some(e=>r.cases.filter(v=>v.classname===e.classname&&v.name===e.name&&v.result==='pass').length!==1)) missing.push(check.id);
    else receipts.push(r);
  }
  return {complete:!!candidate&&checks.length>0&&missing.length===0&&!hasOpenRun(c),missing,candidateId:candidate?.id??null,receipts};
}
export function currentEvidence(p: Plan, c: Control, now: number) {
  const result = candidateCoverage(p, c, now, c.candidates.at(-1), requiredChecks(p, c), c.node === 'TASK_CHECK' ? 'task' : 'final');
  return { ...result, complete: result.complete && ['TASK_CHECK','VERIFY','REVIEW','ARCHIVE_READY','ARCHIVED'].includes(c.node) };
}
export function coverage(p: Plan, c: Control, now: number) {
  const { complete, missing, candidateId } = currentEvidence(p, c, now);
  return { complete, missing, candidateId };
}
export function predecessorEvidence(p: Plan, c: Control, now: number) {
  const predecessorId = c.completedTaskIds.at(-1);
  if (!predecessorId) return null;
  const predecessor = p.tasks.find(task => task.id === predecessorId);
  const candidate = c.candidates.filter(candidate => candidate.taskId === predecessorId).at(-1);
  return candidateCoverage(p, c, now, candidate, p.checks.filter(check => check.required && predecessor?.checkIds.includes(check.id)), 'task');
}
export function completeTask(p:Plan,c:Control,now:number) {ensurePlan(p,c);if(c.node!=='TASK_CHECK'||!coverage(p,c,now).complete)throw new Error('CHECKS_INCOMPLETE');const candidate=c.candidates.at(-1)!;c.completedTaskIds.push(candidate.taskId);c.node=c.completedTaskIds.length===p.tasks.length?'VERIFY':'READY';}
export function reviewDigest(c: Control): string { return digest({revision:c.planRevision,candidate:c.candidates.at(-1),receipts:c.receipts,runs:c.latestRuns,policyDigest:c.policyDigest}); }
export function review(p:Plan,c:Control,actor:string,now:number,evidenceDigest:string) {ensurePlan(p,c);if(c.node!=='REVIEW'||!coverage(p,c,now).complete||!actor.trim())throw new Error('REVIEW_BLOCKED');const current=reviewDigest(c);if(evidenceDigest!==current)throw new Error('REVIEW_DIGEST_MISMATCH');c.review={actor,digest:current};c.node='ARCHIVE_READY';}
export function archive(p:Plan,c:Control,now:number) {ensurePlan(p,c);const d=reviewDigest(c);if(c.node!=='ARCHIVE_READY'||!coverage(p,c,now).complete||c.review?.digest!==d)throw new Error('ARCHIVE_BLOCKED');c.archive={at:new Date(now).toISOString(),digest:d,targetCommit:c.candidates.at(-1)!.targetCommit};c.node='ARCHIVED';}
const candidateSchema = z.strictObject({ id, taskId: id, attemptId: id, targetCommit: oid, sliceBase: oid, changedPaths: z.array(path) });
const caseSchema = z.strictObject({ classname: z.string().min(1), name: z.string().min(1), result: z.enum(['pass','fail','skipped']) });
export const ReceiptSchema = z.strictObject({ runId: id, checkId: id, checkSeq: z.number().int().positive(), candidateId: id,
  planRevision: hash, checkDigest: hash, policyDigest: hash, result: z.enum(['pass','fail','skipped']),
  endedAt: z.string().refine(v => Number.isFinite(Date.parse(v)), 'invalid date'), reportPath: path, reportDigest: hash, cases: z.array(caseSchema) });
const nodeSchema = z.enum(['DRAFT','READY','ACTIVE','TASK_CHECK','VERIFY','REVIEW','ARCHIVE_READY','ARCHIVED']);
export const ControlSchema = z.strictObject({ schemaVersion: z.literal('4.2.0'), changeId: id, seq: z.number().int().nonnegative(), node: nodeSchema,
  planRevision: hash.nullable(), policyDigest: hash.nullable(), previousRecordRef: z.strictObject({ path, digest: hash }).nullable(),
  approval: z.strictObject({ actor: z.string().min(1), revision: hash }).nullable(),
  activeAttempt: z.strictObject({ id, taskId: id, sliceBase: oid, startCommit: oid.optional() }).nullable(),
  candidates: z.array(candidateSchema), receipts: z.array(ReceiptSchema),
  latestRuns: z.array(z.strictObject({ runId: id, checkId: id, candidateId: id, checkSeq: z.number().int().positive(), state: z.enum(['running','ended','unresolved']), phase: z.enum(['task','final']).optional(), batchId: id.optional(), ownerPid: z.number().int().positive().optional() })),
  completedTaskIds: z.array(id), review: z.strictObject({ actor: z.string().min(1), digest: hash }).nullable(),
  archive: z.strictObject({ at: z.string(), digest: hash, targetCommit: oid }).nullable() });
export function validateControl(value: unknown): Control { return ControlSchema.parse(value) as Control; }
export interface ActionPacket { changeId: string; node: Node; taskId: string|null; attemptId: string|null; kind: 'approve'|'prepare'|'record'|'verify'|'review'|'archive'|'investigate'|'none'; command: null; expectedObservation: string }
export function deriveAction(p: Plan, c: Control, now = Date.now()): ActionPacket {
  validatePlan(p); validateControl(c);
  const base = { changeId: c.changeId, node: c.node, taskId: c.activeAttempt?.taskId ?? null, attemptId: c.activeAttempt?.id ?? null, command: null as null };
  const map: Record<Node, Omit<ActionPacket,'changeId'|'node'|'taskId'|'attemptId'|'command'>> = {
    DRAFT: { kind: 'approve', expectedObservation: 'A human approves the exact plan revision' },
    READY: p.tier === 'L0' ? { kind: 'none', expectedObservation: 'Observation only; no candidate edits are authorized' }
      : { kind: 'prepare', expectedObservation: 'Prepare an attempt and packet before any edit' },
    ACTIVE: { kind: 'record', expectedObservation: 'Record the matching candidate commit after actual execution' },
    TASK_CHECK: { kind: 'verify', expectedObservation: 'Real checks produce current receipts for the candidate' },
    VERIFY: coverage(p, c, now).complete
      ? { kind: 'review', expectedObservation: 'A reviewer examines current candidate and evidence' }
      : { kind: 'verify', expectedObservation: 'Run all required checks on the final candidate' },
    REVIEW: { kind: 'review', expectedObservation: 'Reviewer binds approval to current evidence digest' },
    ARCHIVE_READY: { kind: 'archive', expectedObservation: 'Archive rechecks plan, candidate and evidence' },
    ARCHIVED: { kind: 'none', expectedObservation: 'Change is frozen as history' }
  };
  const openRuns = hasOpenRun(c);
  const blockedStates: Node[] = ['TASK_CHECK','VERIFY','REVIEW','ARCHIVE_READY'];
  const missingAttempt = c.node === 'ACTIVE' && !c.activeAttempt;
  const invalid = missingAttempt || (blockedStates.includes(c.node) && openRuns);
  const reason = missingAttempt ? 'Active attempt identity is missing' : 'A running or unresolved check blocks further transition';
  return { ...base, ...(invalid ? { kind: 'investigate', expectedObservation: reason } : map[c.node]) };
}
export function beginRun(p: Plan, c: Control, value: unknown): void {
  validatePlan(p); validateControl(c); ensurePlan(p,c);
  const v = z.strictObject({ runId: id, checkId: id, checkSeq: z.number().int().positive(), candidateId: id, policyDigest: hash, batchId: id.optional(), ownerPid: z.number().int().positive().optional() }).parse(value);
  const check = p.checks.find(ch => ch.id === v.checkId); const candidate = c.candidates.at(-1);
  if (!check || !candidate || candidate.id !== v.candidateId || v.policyDigest !== c.policyDigest || !['TASK_CHECK','VERIFY'].includes(c.node) || !requiredChecks(p, c).some(ch => ch.id === v.checkId)) throw new Error('WRONG_CANDIDATE');
  if (hasOpenRun(c)) throw new Error('RUN_OPEN');
  if (c.latestRuns.some(r => r.runId === v.runId)) throw new Error('DUPLICATE_RUN');
  const maxSeq = Math.max(0, ...c.latestRuns.filter(r => r.candidateId === candidate.id && r.checkId === check.id).map(r => r.checkSeq));
  if (v.checkSeq !== maxSeq + 1) throw new Error('INVALID_CHECK_SEQ');
  c.latestRuns.push({ runId: v.runId, checkId: v.checkId, candidateId: v.candidateId, checkSeq: v.checkSeq, state: 'running', phase: c.node === 'VERIFY' ? 'final' : 'task', batchId: v.batchId, ownerPid: v.ownerPid });
  c.review = null; c.archive = null;
}
export function recordRun(p: Plan, c: Control, value: unknown, state: 'running'|'ended'|'unresolved' = 'ended'): void {
  validatePlan(p); validateControl(c);
  const receipt = ReceiptSchema.parse(value) as Receipt;
  const check = p.checks.find(ch => ch.id === receipt.checkId);
  if (!check || receipt.planRevision !== digest(p) || receipt.policyDigest !== c.policyDigest || receipt.checkDigest !== expectedCheckDigest(c, check)) throw new Error('STALE_CHECK_DEFINITION');
  const candidate = c.candidates.at(-1);
  if (!candidate || candidate.id !== receipt.candidateId || !['TASK_CHECK','VERIFY'].includes(c.node)) throw new Error('WRONG_CANDIDATE');
  if (c.receipts.some(r => r.runId === receipt.runId)) throw new Error('DUPLICATE_RUN');
  if (state === 'ended' && receipt.result === 'pass' && check.mode === 'junit') {
    for (const expected of check.expectedCases) {
      const matched = receipt.cases.filter(v => v.classname === expected.classname && v.name === expected.name);
      if (matched.length !== 1 || matched[0].result !== 'pass') throw new Error('INVALID_RECEIPT_CASES');
    }
  }
  const existing = c.latestRuns.find(r => r.runId === receipt.runId && r.candidateId === candidate.id && r.checkId === check.id && r.state === 'running');
  if (!existing) throw new Error('RUN_NOT_REGISTERED');
  if (existing.checkSeq !== receipt.checkSeq) throw new Error('INVALID_CHECK_SEQ');
  existing.state = state;
  c.receipts.push(receipt);
  if (receipt.result !== 'pass' || state !== 'ended') { c.review = null; c.archive = null; }
}
export function markUnresolved(c: Control, runIds?: string[]): number {
  validateControl(c); let count = 0;
  for (const run of c.latestRuns) if (run.state === 'running' && (!runIds || runIds.includes(run.runId))) { run.state = 'unresolved'; count++; }
  if (count) { c.review = null; c.archive = null; }
  return count;
}
export function beginReview(p: Plan, c: Control, now: number): void {
  validateControl(c); ensurePlan(p, c);
  if (c.node !== 'VERIFY' || c.activeAttempt || !coverage(p, c, now).complete) throw new Error('REVIEW_BLOCKED');
  c.node = 'REVIEW';
}
export const assessCoverage = coverage;
