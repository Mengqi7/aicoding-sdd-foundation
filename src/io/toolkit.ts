import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, linkSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { ControlSchema, PlanSchema, validateControl, validatePlan, digest, type Check, type Control, type Plan } from '../core/workflow.ts';

const MAX_LOG = 262144;
const MAX_REPORT = 10 * 1024 * 1024;
const MARKER = '<!-- SDD-LOCAL-BEGIN -->';
const MARKER_END = '<!-- SDD-LOCAL-END -->';

export function resolveInside(root: string, rel: string): string {
  if (typeof rel !== 'string' || rel.length === 0 || rel.includes('\0') || rel.includes('\\') || isAbsolute(rel) || /^[a-zA-Z]:/.test(rel) || rel.split('/').includes('..')) throw new Error('UNSAFE_PATH');
  const rootAbs = resolve(root);
  mkdirSync(rootAbs, { recursive: true });
  const rootReal = realpathSync(rootAbs);
  const target = resolve(rootReal, rel);
  const relCheck = relative(rootReal, target);
  if (relCheck.startsWith('..') || isAbsolute(relCheck)) throw new Error('PATH_ESCAPE');
  let deepest = target;
  while (!existsSync(deepest) && dirname(deepest) !== deepest) deepest = dirname(deepest);
  if (existsSync(deepest)) {
    const actual = realpathSync(deepest);
    const actualRel = relative(rootReal, actual);
    if (actualRel.startsWith('..') || isAbsolute(actualRel)) throw new Error('SYMLINK_ESCAPE');
  }
  return target;
}
export function readJson(root: string, rel: string): unknown {
  try { return JSON.parse(readFileSync(resolveInside(root, rel), 'utf8')); } catch (error) { throw new Error('INVALID_JSON:' + (error instanceof Error ? error.message : 'unknown'), { cause: error }); }
}
export function fileDigest(root: string, rel: string): string {
  const bytes = readFileSync(resolveInside(root, rel));
  return 'sha256:' + createHash('sha256').update(bytes).digest('hex');
}
export function policyDigest(root: string): string { return digest(readJson(root, '.sdd/policies/checks.json')); }
function writeAtomic(abs: string, content: string, exclusive = false): void {
  mkdirSync(dirname(abs), { recursive: true });
  const tmp = abs + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp';
  try {
    writeFileSync(tmp, content, { encoding: 'utf8', flag: 'wx', flush: true });
    if (exclusive) linkSync(tmp, abs);
    else renameSync(tmp, abs);
  } catch (error) {
    if (exclusive && error instanceof Error && 'code' in error && error.code === 'EEXIST') throw new Error('ALREADY_EXISTS', { cause: error });
    throw error;
  } finally { rmSync(tmp, { force: true }); }
}
function writeJson(root: string, rel: string, value: unknown, exclusive = false): void {
  writeAtomic(resolveInside(root, rel), JSON.stringify(value, null, 2) + '\n', exclusive);
}
function ensureManagedGitignore(root: string): void {
  const abs = join(resolve(root), '.gitignore');
  let text = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  if (text.includes(MARKER) || /^\.sdd\/local\/?$/m.test(text)) return;
  const block = (text && !text.endsWith('\n') ? '\n' : '') + MARKER + '\n.sdd/local/\n' + MARKER_END + '\n';
  writeFileSync(abs, text + block, 'utf8');
}
export function initialize(root: string, project: string, options: { manageGitignore?: boolean } = {}): { created: boolean } {
  const projectPath = resolveInside(root, '.sdd/project.json');
  const created = !existsSync(projectPath);
  if (!created) return { created: false };
  const policy = '.sdd/policies/checks.json';
  if (existsSync(resolveInside(root, policy))) throw new Error('ALREADY_EXISTS');
  mkdirSync(resolveInside(root, '.sdd/changes'), { recursive: true });
  mkdirSync(resolveInside(root, '.sdd/policies'), { recursive: true });
  mkdirSync(resolveInside(root, '.sdd/local/runs'), { recursive: true });
  mkdirSync(resolveInside(root, '.sdd/local/locks'), { recursive: true });
  writeJson(root, policy, { schemaVersion: '4.2.0', allowedExecutables: ['node'], envAllow: ['PATH','TMPDIR','SDD_REPORT'], envValues: {}, skipIsFailure: true }, true);
  writeJson(root, '.sdd/project.json', { schemaVersion: '4.2.0', name: project, kind: 'cli' }, true);
  if (options.manageGitignore) ensureManagedGitignore(root);
  return { created: true };
}
export function createChange(root: string, changeId: string, plan: unknown, control: unknown, specText: string): void {
  const p = PlanSchema.parse(plan) as Plan;
  const c = ControlSchema.parse(control) as Control;
  if (p.changeId !== changeId || c.changeId !== changeId) throw new Error('CHANGE_ID_MISMATCH');
  const base = '.sdd/changes/' + changeId;
  mkdirSync(resolveInside(root, base + '/records'), { recursive: true });
  mkdirSync(resolveInside(root, base + '/deliverables'), { recursive: true });
  const spec = resolveInside(root, base + '/spec.md');
  if (['spec.md', 'plan.json', 'control.json'].some(file => existsSync(resolveInside(root, base + '/' + file)))) throw new Error('ALREADY_EXISTS');
  writeAtomic(spec, specText, true);
  writeJson(root, base + '/plan.json', p, true);
  writeJson(root, base + '/control.json', c, true);
}
export function loadChange(root: string, changeId: string): { plan: Plan; control: Control } {
  const base = '.sdd/changes/' + changeId;
  const plan = validatePlan(readJson(root, base + '/plan.json'));
  const control = validateControl(readJson(root, base + '/control.json'));
  if (plan.changeId !== changeId || control.changeId !== changeId) throw new Error('CHANGE_ID_MISMATCH');
  let current = control;
  const records = base + '/records/';
  while (current.seq > 0) {
    const ref = current.previousRecordRef;
    if (!ref || !ref.path.startsWith(records) || ref.path.slice(records.length).includes('/')) throw new Error('HISTORY_INVALID');
    let previous: Control;
    try {
      const bytes = readFileSync(resolveInside(root, ref.path));
      if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== ref.digest) throw new Error('RECORD_DIGEST_MISMATCH');
      previous = validateControl(JSON.parse(bytes.toString('utf8')));
    } catch (error) { throw new Error('HISTORY_INVALID:' + ref.path, { cause: error }); }
    if (previous.changeId !== changeId || previous.seq !== current.seq - 1) throw new Error('HISTORY_INVALID');
    current = previous;
  }
  if (current.previousRecordRef !== null) throw new Error('HISTORY_INVALID');
  return { plan, control };
}
function slug(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'record'; }
function withStoreGuard<T>(lockAbs: string, action: () => T): T {
  const guard = lockAbs + '.recover';
  let fd: number;
  try { fd = openSync(guard, 'wx'); } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') throw new Error('CONCURRENT_WRITE');
    throw error;
  }
  try { return action(); }
  finally { closeSync(fd); rmSync(guard); }
}
export function saveControl(root: string, changeId: string, control: unknown, reason: string, recheck?: (disk: ReturnType<typeof loadChange>) => void): { seq: number; recordPath: string } {
  const lockRel = '.sdd/local/locks/' + changeId + '.lock';
  const lockAbs = resolveInside(root, lockRel);
  mkdirSync(dirname(lockAbs), { recursive: true });
  const token = randomBytes(8).toString('hex');
  const fd = withStoreGuard(lockAbs, () => {
    try { return openSync(lockAbs, 'wx'); } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'EEXIST') throw new Error('CONCURRENT_WRITE');
      throw error;
    }
  });
  try {
    writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), token, seq: null }) + '\n');
    const disk = loadChange(root, changeId);
    const next = validateControl(control);
    if (next.changeId !== changeId || next.seq !== disk.control.seq) throw new Error('STALE_CONTROL');
    if (next.planRevision && next.planRevision !== digest(disk.plan)) throw new Error('STALE_APPROVAL');
    recheck?.(disk);
    const newSeq = disk.control.seq + 1;
    next.seq = newSeq;
    const prevRel = '.sdd/changes/' + changeId + '/records/' + String(newSeq).padStart(6, '0') + '-prev-' + token + '.json';
    writeJson(root, prevRel, disk.control, true);
    next.previousRecordRef = { path: prevRel, digest: fileDigest(root, prevRel) };
    const recordRel = '.sdd/changes/' + changeId + '/records/' + String(newSeq).padStart(6, '0') + '-' + slug(reason) + '-' + token + '.json';
    const record = { schemaVersion: '4.2.0', changeId, seq: newSeq, at: new Date().toISOString(), reason, previousControlDigest: digest(disk.control), control: next };
    writeJson(root, recordRel, record, true);
    writeJson(root, '.sdd/changes/' + changeId + '/control.json', next);
    if (control && typeof control === 'object') Object.assign(control, next);
    return { seq: newSeq, recordPath: recordRel };
  } finally {
    closeSync(fd);
    try { const data = JSON.parse(readFileSync(lockAbs, 'utf8')); if (data.token === token) rmSync(lockAbs, { force: true }); } catch { /* orphan lock must be recovered explicitly */ }
  }
}
export function recoverStaleLock(root: string, changeId: string, actor: string): { removed: boolean; reason: string; actor: string } {
  if (!actor.trim()) throw new Error('ACTOR_REQUIRED');
  const lockRel = '.sdd/local/locks/' + changeId + '.lock';
  const lockAbs = resolveInside(root, lockRel);
  if (!existsSync(lockAbs)) return { removed: false, reason: 'NO_LOCK', actor };
  return withStoreGuard(lockAbs, () => {
    if (!existsSync(lockAbs)) return { removed: false, reason: 'NO_LOCK', actor };
    let data: unknown;
    try { data = readJson(root, lockRel); }
    catch (error) {
      if (error instanceof Error && error.cause instanceof Error && 'code' in error.cause && error.cause.code === 'ENOENT') return { removed: false, reason: 'NO_LOCK', actor };
      throw error;
    }
    if (!data || typeof data !== 'object' || !('pid' in data) || typeof data.pid !== 'number' || !Number.isSafeInteger(data.pid) || data.pid <= 0) throw new Error('BAD_LOCK');
    assertOwnerStopped(data.pid);
    rmSync(lockAbs, { force: true });
    return { removed: true, reason: 'OWNER_NOT_RUNNING', actor };
  });
}
export function assertOwnerStopped(pid: number): void {
  try { process.kill(pid, 0); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return;
    throw new Error('LOCK_PROCESS_UNKNOWN', { cause: error });
  }
  throw new Error('PROCESS_MAY_EXIST');
}
function git(root: string, args: string[]): string {
  const r = spawnSync('git', ['-C', resolve(root), ...args], { encoding: 'utf8', shell: false, maxBuffer: 262144 });
  if (r.status !== 0) throw new Error('GIT_FAILED:' + (r.stderr || r.stdout || String(r.error ?? '')).trim());
  return String(r.stdout ?? '');
}
export function gitHead(root: string): string { return git(root, ['rev-parse', 'HEAD']).trim(); }
function commitOid(root: string, value: string): string { return git(root, ['rev-parse', '--verify', '--end-of-options', value + '^{commit}']).trim(); }
function isAncestor(root: string, base: string, target: string): boolean {
  const r = spawnSync('git', ['-C', resolve(root), 'merge-base', '--is-ancestor', base, target], { encoding: 'utf8', shell: false });
  return r.status === 0;
}
function nulPaths(text: string): string[] { return text.split('\0').filter(Boolean); }
function statusPaths(root: string): string[] {
  const items = nulPaths(git(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all']));
  const paths: string[] = [];
  for (let i = 0; i < items.length; i++) {
    const rec = items[i];
    const code = rec.slice(0, 2);
    paths.push(rec.slice(3));
    if (code.includes('R') || code.includes('C')) { i++; if (items[i]) paths.push(items[i]); }
  }
  return paths;
}
function dirtyOutsideChange(root: string, changeId: string): string[] {
  const changePrefix = '.sdd/changes/' + changeId + '/';
  return statusPaths(root).filter(path => !(path.startsWith(changePrefix) || path === '.sdd/changes/' + changeId || path.startsWith('.sdd/local/')));
}
export function assertVerificationTarget(root: string, changeId: string, targetCommit: string): { targetCommit: string } {
  if (gitHead(root) !== targetCommit) throw new Error('HEAD_MISMATCH');
  const dirty = dirtyOutsideChange(root, changeId);
  if (dirty.length) throw new Error('DIRTY_WORKTREE:' + dirty.join(','));
  return { targetCommit };
}
export function assertReceiptArtifacts(root: string, receipts: Control['receipts']): void {
  for (const receipt of receipts) {
    const reportAbs = resolveInside(root, receipt.reportPath);
    if (!existsSync(reportAbs)) throw new Error('MISSING_ARTIFACT:' + receipt.reportPath);
    if (fileDigest(root, receipt.reportPath) !== receipt.reportDigest) throw new Error('ARTIFACT_CHANGED:' + receipt.reportPath);
  }
}
export function assertCandidateStart(root: string, attempt: NonNullable<Control['activeAttempt']>): void {
  if (attempt.startCommit && !isAncestor(root, attempt.sliceBase, attempt.startCommit)) throw new Error('NOT_DESCENDANT');
}
export function gitChangedPaths(root: string, base: string, target: string): string[] {
  if (!isAncestor(root, base, target)) throw new Error('NOT_DESCENDANT');
  return nulPaths(git(root, ['diff', '--name-only', '-z', '--no-renames', base, target])).sort();
}
function isWithin(path: string, prefix: string): boolean {
  const clean = prefix.replace(/\/$/, '');
  return clean === '.' || path === clean || path.startsWith(clean + '/');
}
export function assertCandidate(root: string, plan: unknown, control: unknown, attemptId: string, targetInput: string): { targetCommit: string; changedPaths: string[] } {
  const p = validatePlan(plan); const c = validateControl(control);
  if (!c.activeAttempt || c.activeAttempt.id !== attemptId) throw new Error('WRONG_ATTEMPT');
  const targetCommit = commitOid(root, targetInput);
  if (gitHead(root) !== targetCommit) throw new Error('HEAD_MISMATCH');
  const dirty = dirtyOutsideChange(root, c.changeId);
  if (dirty.length) throw new Error('DIRTY_WORKTREE:' + dirty.join(','));
  const sliceBase = c.activeAttempt.sliceBase;
  if (c.activeAttempt.startCommit && !isAncestor(root, c.activeAttempt.startCommit, targetCommit)) throw new Error('NOT_DESCENDANT');
  const paths = gitChangedPaths(root, sliceBase, targetCommit);
  if (paths.length === 0) throw new Error('EMPTY_CANDIDATE');
  const task = p.tasks.find(t => t.id === c.activeAttempt?.taskId);
  if (!task) throw new Error('TASK_NOT_FOUND');
  const fullPaths = gitChangedPaths(root, p.baseCommit, targetCommit);
  const allAllowed = p.tasks.flatMap(t => t.writeScope);
  const protectedPaths = ['.sdd', ...p.protectedPaths, ...p.sourceRefs.map(source => source.path)];
  for (const path of fullPaths) if (!allAllowed.some(prefix => isWithin(path, prefix)) || protectedPaths.some(prefix => isWithin(path, prefix))) throw new Error('SCOPE_DRIFT:' + path);
  for (const path of paths) if (!task.writeScope.some(prefix => isWithin(path, prefix))) throw new Error('SCOPE_DRIFT:' + path);
  return { targetCommit, changedPaths: paths };
}
type JUnitCase = Control['receipts'][number]['cases'][number];
function xmlElement(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('BAD_REPORT');
  return value as Record<string, unknown>;
}
function xmlList(value: unknown): unknown[] { return value === undefined ? [] : Array.isArray(value) ? value : [value]; }
function checkTotals(element: Record<string, unknown>, totals: number[]): void {
  const attrs = ['tests', 'failures', 'errors', 'skipped'];
  for (const [index, attr] of attrs.entries()) {
    const value = element['@_' + attr];
    if (value !== undefined && (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) !== totals[index])) throw new Error('SUMMARY_MISMATCH');
  }
}
export function parseJUnit(text: string, expectedCases: Check['expectedCases']): JUnitCase[] {
  if (Buffer.byteLength(text, 'utf8') > MAX_REPORT) throw new Error('REPORT_TOO_LARGE');
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || !text.trim().startsWith('<')) throw new Error('UNSAFE_XML');
  if (XMLValidator.validate(text) !== true) throw new Error('BAD_REPORT');
  const parsed = xmlElement(new XMLParser({ ignoreAttributes: false, ignoreDeclaration: true, ignorePiTags: true, trimValues: true, parseTagValue: false }).parse(text));
  const keys = Object.keys(parsed);
  if (keys.length !== 1 || !['testsuite', 'testsuites'].includes(keys[0])) throw new Error('BAD_REPORT');
  const container = keys[0] === 'testsuites' ? xmlElement(parsed.testsuites) : undefined;
  const suites = container ? xmlList(container.testsuite) : [parsed.testsuite];
  const cases: JUnitCase[] = [];
  const totals = [0, 0, 0, 0];
  for (const value of suites) {
    const suite = xmlElement(value);
    if (Object.hasOwn(suite, 'testsuite') || Object.hasOwn(suite, 'testsuites')) throw new Error('BAD_REPORT');
    const suiteTotals = [0, 0, 0, 0];
    for (const value of xmlList(suite.testcase)) {
      const tc = xmlElement(value);
      const classname = tc['@_classname'];
      const name = tc['@_name'];
      if (typeof classname !== 'string' || !classname || typeof name !== 'string' || !name) throw new Error('BAD_REPORT');
      const failure = Object.hasOwn(tc, 'failure');
      const error = Object.hasOwn(tc, 'error');
      const skipped = Object.hasOwn(tc, 'skipped');
      suiteTotals[0]++;
      if (failure) suiteTotals[1]++;
      if (error) suiteTotals[2]++;
      if (skipped) suiteTotals[3]++;
      cases.push({ classname, name, result: failure || error ? 'fail' : skipped ? 'skipped' : 'pass' });
    }
    checkTotals(suite, suiteTotals);
    suiteTotals.forEach((total, index) => { totals[index] += total; });
  }
  if (cases.length === 0) throw new Error('BAD_REPORT');
  if (container) checkTotals(container, totals);
  for (const expected of expectedCases) {
    const matched = cases.filter(c => c.classname === expected.classname && c.name === expected.name);
    if (matched.length !== 1) throw new Error('DUPLICATE_OR_MISSING_CASE');
  }
  return cases;
}
export function assertCheckAllowed(root: string, check: Check, boundPolicy?: string) {
  const policy = readJson(root, '.sdd/policies/checks.json') as any;
  const policyHash = digest(policy);
  if (boundPolicy && policyHash !== boundPolicy) throw new Error('POLICY_CHANGED');
  const allowed: string[] = Array.isArray(policy?.allowedExecutables) ? policy.allowedExecutables : [];
  if (!allowed.includes(check.executable)) throw new Error('UNAUTHORIZED_EXECUTABLE');
  if (check.executable !== 'node') throw new Error('PLATFORM_UNSUPPORTED');
  const cwd = resolveInside(root, check.cwd);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) throw new Error('CHECK_CWD_INVALID');
  return { policy, policyHash, cwd };
}
export function runCheck(root: string, check: Check, runId: string, boundPolicy?: string) {
  const { policy, policyHash, cwd } = assertCheckAllowed(root, check, boundPolicy);
  const outRel = '.sdd/local/runs/' + runId;
  const outAbs = resolveInside(root, outRel);
  mkdirSync(dirname(outAbs), { recursive: true });
  mkdirSync(outAbs);
  const reportRel = check.mode === 'junit' ? outRel + '/junit.xml' : outRel + '/exit.json';
  const reportAbs = resolveInside(root, reportRel);
  const allowedEnv = new Set<string>(Array.isArray(policy?.envAllow) ? policy.envAllow.map(String) : ['PATH','TMPDIR','SDD_REPORT']);
  const envValues: Record<string,string> = { PATH: process.env.PATH ?? '', TMPDIR: outAbs, SDD_REPORT: reportAbs };
  for (const [key,value] of Object.entries(policy?.envValues ?? {})) if (typeof value === 'string') envValues[key] = value;
  const env: Record<string,string> = {};
  for (const key of allowedEnv) if (Object.prototype.hasOwnProperty.call(envValues,key)) env[key] = envValues[key];
  const result = spawnSync(process.execPath, check.argv, { cwd, env, shell: false, encoding: 'utf8', timeout: check.timeoutMs, maxBuffer: MAX_LOG, windowsHide: true });
  const stdout = String(result.stdout ?? '').slice(0, MAX_LOG);
  const stderr = String(result.stderr ?? '').slice(0, MAX_LOG);
  const stdoutRel = outRel + '/stdout.log'; const stderrRel = outRel + '/stderr.log';
  writeAtomic(resolveInside(root, stdoutRel), stdout); writeAtomic(resolveInside(root, stderrRel), stderr);
  const endedAt = new Date().toISOString();
  let cases: JUnitCase[] = [];
  let verdict: 'pass'|'fail'|'skipped' = 'skipped';
  let reasonCode = 'NOT_RUN';
  let original: string | null = null;
  const timedOut = result.error && 'code' in result.error && result.error.code === 'ETIMEDOUT';
  const terminationKnown = !result.error && result.signal === null && result.status !== null;
  if (!terminationKnown) { reasonCode = timedOut ? 'TIMEOUT' : 'PROCESS_ERROR'; }
  else if (check.mode === 'exit') {
    verdict = result.status === 0 ? 'pass' : 'fail';
    reasonCode = verdict === 'pass' ? 'PASS' : 'EXIT_FAILURE';
    writeAtomic(reportAbs, JSON.stringify({ exitCode: result.status, stdout: stdoutRel, stderr: stderrRel }, null, 2) + '\n');
    original = reportRel;
  } else if (!existsSync(reportAbs)) { verdict = 'fail'; reasonCode = 'REPORT_MISSING'; }
  else {
    try {
      const stat = statSync(reportAbs);
      if (!stat.isFile()) throw new Error('BAD_REPORT');
      if (stat.size > MAX_REPORT) throw new Error('REPORT_TOO_LARGE');
      cases = parseJUnit(readFileSync(reportAbs, 'utf8'), check.expectedCases);
      original = reportRel;
      const expectedPass = check.expectedCases.every(e => cases.filter(c => c.classname === e.classname && c.name === e.name && c.result === 'pass').length === 1);
      const skipped = cases.some(c => c.result === 'skipped');
      const allPass = cases.every(c => c.result === 'pass');
      verdict = expectedPass && allPass && result.status === 0 ? 'pass' : (skipped && policy?.skipIsFailure === false) ? 'skipped' : 'fail';
      reasonCode = verdict === 'pass' ? 'PASS' : verdict === 'skipped' ? 'SKIPPED_CASE' : expectedPass && allPass ? 'EXIT_FAILURE' : 'CASE_NOT_PASSED';
    } catch (error) { verdict = 'fail'; reasonCode = error instanceof Error ? error.message : 'BAD_REPORT'; }
  }
  const resultRel = outRel + '/result.json';
  writeAtomic(resolveInside(root, resultRel), JSON.stringify({ runId, checkId: check.id, executable: check.executable, argv: check.argv, exitCode: result.status, signal: result.signal, timedOut, reasonCode, verdict, reportPath: original, policyDigest: policyHash }, null, 2) + '\n');
  const attachment = original ?? resultRel;
  return { runId, checkId: check.id, exitCode: result.status, terminationKnown, timedOut, result: verdict, reasonCode, cases, endedAt, reportPath: attachment, reportDigest: fileDigest(root, attachment), stdoutLog: stdoutRel, stderrLog: stderrRel, policyDigest: policyHash, commandDigest: digest({ executable: check.executable, argv: check.argv, cwd: check.cwd, policy }) };
}
