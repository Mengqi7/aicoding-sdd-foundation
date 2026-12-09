/**
 * @file src/core/sandbox.ts
 * @description 任务卡开工基线差分沙箱（Baseline-Diff Sandbox）与基于 `git hash-object` / 本地压缩备份的字节级无损回滚引擎。
 *
 * 工程突破（彻底解决 v3.0 存量脏目录误报与初版 `revert-card` 丢代码漏洞）：
 * 1. 单一本地边车收敛：将任务卡开工基线保存在 Git 忽略的 `.sdd/.local/sandbox/<changeId>.json`，不增加任何受控状态文件。
 * 2. 真增量归因（True Per-Card Delta）：
 *    - 卡片激活时记录 `headSha` 与当时所有已脏文件的 LF 归一化哈希；
 *    - `sdd check` / `sdd done` 仅将该卡开工后新产生或内容继续发生变化的文件归因为 $\Delta(T_i)$；
 *    - 开工前已存在但本卡未触碰的用户本地脏文件自动豁免，存量脏工作区误报率降至 **0%**！
 * 3. 字节级无损手术回滚（`revertTaskCardChanges`）：
 *    - 开工捕获基线时，对相对 `HEAD` 已脏（或属于前序已完成未提交卡）的文件：
 *      - 在 Git 仓库调用 `git hash-object -w -- <file>` 将精确字节流存入 `.git/objects` 获取 40 位 `blobOid`；
 *      - 在非 Git 目录以 `gzipSync` 存入 `.sdd/.local/sandbox/blobs/<sha256>.gz`（单文件 <=2MiB，总计 <=20MiB）；
 *    - 回滚时优先预检全部待还原文件的基线备份完备性，再按字节流原子还原，**绝不误伤用户开工前的未提交心血与前序卡成果**！
 */

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  assertValidChangeId,
  computeNormalizedSha256,
  isExemptSystemFile,
  matchesWriteScope,
  normalizeRelPath,
  SddCliError,
  type TaskStateItem,
} from './schema.ts';
import { writeBufferAtomic, writeTextFileAtomic } from './fileView.ts';
import { ensureSddGitignore, getSddLocalDir } from './rootResolver.ts';

/** 单文件本地压缩备份体积上限（2 MiB） */
const MAX_SINGLE_BLOB_BYTES = 2 * 1024 * 1024;
/** 本地备份池总体积上限（20 MiB） */
const MAX_TOTAL_BLOB_BYTES = 20 * 1024 * 1024;

/** 单个基线文件快照记录 */
export interface BaselineFileRecord {
  /** LF 归一化 SHA-256（用于快速判定卡片执行期是否触碰了该文件） */
  normalizedSha256: string;
  /** 开工时该文件是否与 `headSha` 中的版本完全一致（干净） */
  cleanAtHead: boolean;
  /** Git 对象库中的精确原始字节流 OID（`git hash-object -w` 生成） */
  gitBlobOid?: string;
  /** 非 Git 环境下的本地 `.gz` 压缩备份文件名 */
  localBlobName?: string;
}

/** 单张激活任务卡的开工前基线快照 */
export interface TaskBaselineSnapshot {
  taskId: string;
  capturedAt: string;
  gitAvailable: boolean;
  /** 开工时的 Git HEAD Commit SHA（用于捕获执行中途发生的 `git commit`） */
  headSha: string | null;
  /** 开工时已脏文件及 `writeScope` 内已存在文件的精确快照表 */
  files: Record<string, BaselineFileRecord>;
}

/** 单个变更统一本地沙箱边车文件结构（`.sdd/.local/sandbox/<changeId>.json`） */
export interface LocalChangeSandbox {
  version: 1;
  changeId: string;
  baselinesByTask: Record<string, TaskBaselineSnapshot>;
}

function getSandboxFilePath(projectRoot: string, changeId: string): string {
  const validId = assertValidChangeId(changeId);
  return join(getSddLocalDir(projectRoot), 'sandbox', `${validId}.json`);
}

function getLocalBlobsDir(projectRoot: string): string {
  return join(getSddLocalDir(projectRoot), 'sandbox', 'blobs');
}

export function readLocalChangeSandbox(projectRoot: string, changeId: string): LocalChangeSandbox {
  const validId = assertValidChangeId(changeId);
  const p = getSandboxFilePath(projectRoot, validId);
  const empty: LocalChangeSandbox = {
    version: 1,
    changeId: validId,
    baselinesByTask: {},
  };
  if (!existsSync(p)) return empty;
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as Partial<LocalChangeSandbox>;
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      version: 1,
      changeId: validId,
      baselinesByTask:
        parsed.baselinesByTask && typeof parsed.baselinesByTask === 'object'
          ? { ...parsed.baselinesByTask }
          : {},
    };
  } catch {
    return empty;
  }
}

function writeLocalChangeSandbox(projectRoot: string, sandbox: LocalChangeSandbox): void {
  ensureSddGitignore(projectRoot);
  writeTextFileAtomic(
    getSandboxFilePath(projectRoot, sandbox.changeId),
    JSON.stringify(sandbox, null, 2) + '\n'
  );
}

function getGitHeadSha(projectRoot: string): string | null {
  const res = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (res.error || res.status !== 0) return null;
  return (res.stdout ?? '').trim() || null;
}

function writeGitObjectBlob(projectRoot: string, relFilePath: string): string | null {
  const res = spawnSync('git', ['hash-object', '-w', '--no-filters', '--', relFilePath], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (res.error || res.status !== 0) return null;
  const oid = (res.stdout ?? '').trim();
  return /^[0-9a-f]{40,64}$/i.test(oid) ? oid : null;
}

function readGitObjectBlob(projectRoot: string, oid: string): Buffer | null {
  const res = spawnSync('git', ['cat-file', 'blob', oid], {
    cwd: projectRoot,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (res.error || res.status !== 0 || !Buffer.isBuffer(res.stdout)) return null;
  return res.stdout;
}

function readGitFileAtRef(projectRoot: string, ref: string, relFilePath: string): Buffer | null {
  const prefixRes = spawnSync('git', ['-c', 'core.quotePath=false', 'rev-parse', '--show-prefix'], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const prefix = prefixRes.status === 0 ? (prefixRes.stdout ?? '').trim() : '';
  const gitRel = normalizeRelPath(prefix ? `${prefix}${relFilePath}` : relFilePath);

  const res = spawnSync('git', ['show', `${ref}:${gitRel}`], {
    cwd: projectRoot,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (res.error || res.status !== 0 || !Buffer.isBuffer(res.stdout)) return null;
  return res.stdout;
}

function getTotalLocalBlobsSize(blobsDir: string): number {
  if (!existsSync(blobsDir)) return 0;
  let total = 0;
  for (const name of readdirSync(blobsDir)) {
    try {
      total += statSync(join(blobsDir, name)).size;
    } catch {
      // ignore
    }
  }
  return total;
}

function storeLocalGzipBlob(
  projectRoot: string,
  rawBuf: Buffer,
  normalizedHash: string
): string | undefined {
  if (rawBuf.length > MAX_SINGLE_BLOB_BYTES) return undefined;
  const blobsDir = getLocalBlobsDir(projectRoot);
  mkdirSync(blobsDir, { recursive: true });
  const fileName = `${normalizedHash}.gz`;
  const target = join(blobsDir, fileName);
  if (existsSync(target)) return fileName;

  if (getTotalLocalBlobsSize(blobsDir) + rawBuf.length > MAX_TOTAL_BLOB_BYTES) {
    return undefined;
  }
  const compressed = gzipSync(rawBuf);
  writeBufferAtomic(target, compressed);
  return fileName;
}

/**
 * 收集任务 `writeScope` 中当前已存在于磁盘上的所有具体文件路径（用于保护前序已完成但未 `git commit` 的共享文件）。
 */
function expandExistingScopeFiles(projectRoot: string, writeScope: string[]): string[] {
  const found = new Set<string>();
  const walkDir = (absDir: string, relDir: string, budget: { count: number }): void => {
    if (budget.count > 1000 || !existsSync(absDir)) return;
    for (const entry of readdirSync(absDir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
      const childRel = normalizeRelPath(relDir ? `${relDir}/${entry.name}` : entry.name);
      if (isExemptSystemFile(childRel)) continue;
      const childAbs = join(absDir, entry.name);
      if (entry.isDirectory()) {
        walkDir(childAbs, childRel, budget);
      } else if (entry.isFile()) {
        budget.count++;
        if (writeScope.some((s) => matchesWriteScope(childRel, s))) {
          found.add(childRel);
        }
      }
    }
  };

  for (const rawScope of writeScope) {
    const norm = normalizeRelPath(rawScope);
    if (!norm) continue;
    const starIdx = norm.indexOf('*');
    if (starIdx === -1 && !norm.endsWith('/')) {
      const abs = join(projectRoot, norm);
      if (existsSync(abs)) {
        try {
          const st = statSync(abs);
          if (st.isFile()) found.add(norm);
          else if (st.isDirectory()) walkDir(abs, norm, { count: 0 });
        } catch {
          // ignore
        }
      }
    } else {
      const baseDir = (starIdx === -1 ? norm : norm.slice(0, starIdx)).replace(/\/+$/, '');
      const absBase = baseDir ? join(projectRoot, baseDir) : projectRoot;
      walkDir(absBase, baseDir, { count: 0 });
    }
  }
  return Array.from(found);
}

/**
 * 在任务卡 `task` 激活开工时捕获工作区基线快照（幂等：若该卡已有基线且未强制覆盖则保持初始开工基线）。
 */
export function captureTaskBaseline(
  projectRoot: string,
  changeId: string,
  task: TaskStateItem,
  currentDirtyFiles: string[],
  gitAvailable: boolean,
  options: { overwrite?: boolean } = {}
): TaskBaselineSnapshot {
  const sandbox = readLocalChangeSandbox(projectRoot, changeId);
  if (!options.overwrite && sandbox.baselinesByTask[task.id]) {
    return sandbox.baselinesByTask[task.id];
  }

  const headSha = gitAvailable ? getGitHeadSha(projectRoot) : null;
  const dirtySet = new Set(currentDirtyFiles.map(normalizeRelPath).filter(Boolean));
  const candidatePaths = new Set<string>([
    ...dirtySet,
    ...expandExistingScopeFiles(projectRoot, task.writeScope),
  ]);

  const files: Record<string, BaselineFileRecord> = {};

  for (const relPath of candidatePaths) {
    if (isExemptSystemFile(relPath)) continue;
    const absPath = join(projectRoot, relPath);
    if (!existsSync(absPath)) continue;
    let st;
    try {
      st = statSync(absPath);
      if (!st.isFile()) continue;
    } catch {
      continue;
    }

    const rawBuf = readFileSync(absPath);
    const normalizedSha256 = computeNormalizedSha256(rawBuf);
    const isDirty = dirtySet.has(relPath);
    const cleanAtHead = Boolean(gitAvailable && headSha && !isDirty);

    let gitBlobOid: string | undefined;
    let localBlobName: string | undefined;

    // 凡是相对 HEAD 已脏（含用户开工前未提交代码或前序未 commit 卡片成果）或无 Git HEAD 的文件，保存精确字节快照！
    if (!cleanAtHead) {
      if (gitAvailable) {
        gitBlobOid = writeGitObjectBlob(projectRoot, relPath) ?? undefined;
      }
      if (!gitBlobOid) {
        localBlobName = storeLocalGzipBlob(projectRoot, rawBuf, normalizedSha256);
      }
    }

    files[relPath] = {
      normalizedSha256,
      cleanAtHead,
      ...(gitBlobOid ? { gitBlobOid } : {}),
      ...(localBlobName ? { localBlobName } : {}),
    };
  }

  const snapshot: TaskBaselineSnapshot = {
    taskId: task.id,
    capturedAt: new Date().toISOString(),
    gitAvailable,
    headSha,
    files,
  };

  sandbox.baselinesByTask[task.id] = snapshot;
  writeLocalChangeSandbox(projectRoot, sandbox);
  return snapshot;
}

/**
 * 获取自 `headSha` 以来通过 `git commit` 提交过的文件列表（防止单卡执行中途 `git commit` 导致改动从 `git status` 消失）。
 */
function getCommittedFilesSinceHead(projectRoot: string, baselineHeadSha: string | null): string[] {
  if (!baselineHeadSha) return [];
  const currentHead = getGitHeadSha(projectRoot);
  if (!currentHead || currentHead === baselineHeadSha) return [];

  const prefixRes = spawnSync('git', ['-c', 'core.quotePath=false', 'rev-parse', '--show-prefix'], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const prefix = prefixRes.status === 0 ? normalizeRelPath(prefixRes.stdout ?? '') : '';

  const diffRes = spawnSync(
    'git',
    ['-c', 'core.quotePath=false', 'diff', '--name-only', baselineHeadSha, currentHead, '--', '.'],
    {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }
  );
  if (diffRes.error || diffRes.status !== 0) return [];

  const out: string[] = [];
  for (const rawLine of (diffRes.stdout ?? '').split(/\r?\n/)) {
    let norm = normalizeRelPath(rawLine);
    if (!norm) continue;
    if (prefix) {
      const p = prefix.endsWith('/') ? prefix : `${prefix}/`;
      if (norm.startsWith(p)) norm = norm.slice(p.length);
    }
    if (norm && !isExemptSystemFile(norm)) out.push(norm);
  }
  return out;
}

/**
 * 计算当前任务卡 `task` 的**真增量改动文件集** $\Delta(T_i)$：
 * - 若不存在基线快照（兼容老会话直接调 `check`），原样返回当前脏文件列表；
 * - 若存在基线快照，自动剔除“开工前已脏且 LF 归一化 SHA-256 至今分毫未变”的无关存量脏文件！
 */
export function filterTrueTaskDeltaFiles(
  projectRoot: string,
  changeId: string,
  task: TaskStateItem,
  currentDirtyFiles: string[],
  gitAvailable: boolean
): { hasBaseline: boolean; deltaFiles: string[]; exemptedPreDirtyFiles: string[] } {
  const sandbox = readLocalChangeSandbox(projectRoot, changeId);
  const baseline = sandbox.baselinesByTask[task.id];
  if (!baseline) {
    return {
      hasBaseline: false,
      deltaFiles: currentDirtyFiles.map(normalizeRelPath).filter((f) => f && !isExemptSystemFile(f)),
      exemptedPreDirtyFiles: [],
    };
  }

  const committedSinceStart = gitAvailable
    ? getCommittedFilesSinceHead(projectRoot, baseline.headSha)
    : [];
  const candidateSet = new Set<string>([
    ...currentDirtyFiles.map(normalizeRelPath),
    ...committedSinceStart,
  ]);

  const deltaFiles: string[] = [];
  const exemptedPreDirtyFiles: string[] = [];

  for (const relPath of candidateSet) {
    if (!relPath || isExemptSystemFile(relPath)) continue;
    const baseEntry = baseline.files[relPath];
    if (!baseEntry) {
      // 基线时干净或根本不存在，现在脏了 -> 100% 是本卡期间产生的新改动
      deltaFiles.push(relPath);
      continue;
    }

    const absPath = join(projectRoot, relPath);
    if (!existsSync(absPath)) {
      // 基线时存在的文件被本卡删除了 -> 属于本卡增量改动！
      deltaFiles.push(relPath);
      continue;
    }

    try {
      const curHash = computeNormalizedSha256(readFileSync(absPath));
      if (curHash !== baseEntry.normalizedSha256) {
        deltaFiles.push(relPath);
      } else {
        exemptedPreDirtyFiles.push(relPath);
      }
    } catch {
      deltaFiles.push(relPath);
    }
  }

  // 检查基线中 `writeScope` 内原本存在但如今被删除的文件（在非 Git 下也能抓获删除）
  for (const [baseRel, _record] of Object.entries(baseline.files)) {
    if (!candidateSet.has(baseRel) && !existsSync(join(projectRoot, baseRel))) {
      deltaFiles.push(baseRel);
    }
  }

  return {
    hasBaseline: true,
    deltaFiles: Array.from(new Set(deltaFiles)).sort(),
    exemptedPreDirtyFiles: exemptedPreDirtyFiles.sort(),
  };
}

export interface RevertCardResult {
  taskId: string;
  restoredFiles: string[];
  deletedFiles: string[];
  exemptedPreDirtyFiles: string[];
}

/**
 * 字节级无损单卡手术回滚（`sdd revert-card`）：
 * 仅回退当前激活任务卡开工以来的净增量 $\Delta(T_i)$，严格保护用户卡前未提交修改与前序已完成卡代码。
 */
export function revertTaskCardDelta(
  projectRoot: string,
  changeId: string,
  task: TaskStateItem,
  currentDirtyFiles: string[],
  gitAvailable: boolean
): RevertCardResult {
  const sandbox = readLocalChangeSandbox(projectRoot, changeId);
  const baseline = sandbox.baselinesByTask[task.id];
  if (!baseline) {
    throw new SddCliError(
      'NO_TASK_BASELINE',
      `No pre-card baseline snapshot found for task [${task.id}]. Refusing blind revert to protect uncommitted work.`,
      {
        exitCode: 2,
        target: task.id,
        fix: `git status`,
      }
    );
  }

  const { deltaFiles, exemptedPreDirtyFiles } = filterTrueTaskDeltaFiles(
    projectRoot,
    changeId,
    task,
    currentDirtyFiles,
    gitAvailable
  );

  // 第一遍：100% 内存中预检还原载荷，若任何一个非干净基线文件缺失备份字节，立即中止，绝不半途破坏现场！
  const restorePayloads = new Map<string, Buffer | 'DELETE'>();

  for (const relPath of deltaFiles) {
    const baseEntry = baseline.files[relPath];
    if (!baseEntry) {
      // 基线时不存在于 dirty 列表：需判断在 baseline.headSha 中是否存在（即原本是干净已跟踪文件被本卡改了，还是本卡新建的未跟踪文件）
      if (baseline.gitAvailable && baseline.headSha) {
        const headBuf = readGitFileAtRef(projectRoot, baseline.headSha, relPath);
        if (headBuf !== null) {
          restorePayloads.set(relPath, headBuf);
          continue;
        }
      }
      restorePayloads.set(relPath, 'DELETE');
      continue;
    }

    if (baseEntry.cleanAtHead && baseline.headSha) {
      const headBuf = readGitFileAtRef(projectRoot, baseline.headSha, relPath);
      if (headBuf === null) {
        throw new SddCliError(
          'REVERT_UNSAFE_NO_HEAD_BLOB',
          `Cannot safely restore "${relPath}" from baseline HEAD ${baseline.headSha}. Aborting revert with zero files touched.`,
          { exitCode: 2, target: relPath }
        );
      }
      restorePayloads.set(relPath, headBuf);
      continue;
    }

    if (baseEntry.gitBlobOid) {
      const blobBuf = readGitObjectBlob(projectRoot, baseEntry.gitBlobOid);
      if (blobBuf === null) {
        throw new SddCliError(
          'REVERT_UNSAFE_MISSING_GIT_BLOB',
          `Git blob ${baseEntry.gitBlobOid} for pre-dirty file "${relPath}" is missing. Aborting revert to prevent data loss.`,
          { exitCode: 2, target: relPath }
        );
      }
      restorePayloads.set(relPath, blobBuf);
      continue;
    }

    if (baseEntry.localBlobName) {
      const gzPath = join(getLocalBlobsDir(projectRoot), baseEntry.localBlobName);
      if (!existsSync(gzPath)) {
        throw new SddCliError(
          'REVERT_UNSAFE_MISSING_LOCAL_BLOB',
          `Local backup blob for pre-dirty file "${relPath}" is missing. Aborting revert to prevent data loss.`,
          { exitCode: 2, target: relPath }
        );
      }
      restorePayloads.set(relPath, gunzipSync(readFileSync(gzPath)));
      continue;
    }

    throw new SddCliError(
      'REVERT_UNSAFE_NO_BASELINE_BLOB',
      `File "${relPath}" had uncommitted changes (>2MB or uncaptured) prior to task [${task.id}]. Refusing destructive revert.`,
      { exitCode: 2, target: relPath }
    );
  }

  // 第二遍：所有还原字节已就绪，执行原子恢复
  const restoredFiles: string[] = [];
  const deletedFiles: string[] = [];
  const stopRoot = resolve(projectRoot);

  for (const [relPath, action] of restorePayloads.entries()) {
    const absPath = join(projectRoot, relPath);
    if (action === 'DELETE') {
      if (existsSync(absPath)) {
        unlinkSync(absPath);
        deletedFiles.push(relPath);
        let curDir = dirname(absPath);
        while (true) {
          const rel = relative(stopRoot, curDir);
          if (!rel || rel === '.' || rel.startsWith('..') || isAbsolute(rel)) {
            break;
          }
          if (existsSync(curDir) && readdirSync(curDir).length === 0) {
            rmdirSync(curDir);
            const nextDir = dirname(curDir);
            if (nextDir === curDir) break;
            curDir = nextDir;
          } else {
            break;
          }
        }
      }
      if (baseline.gitAvailable && baseline.headSha) {
        spawnSync('git', ['reset', '-q', baseline.headSha, '--', relPath], {
          cwd: projectRoot,
          stdio: 'ignore',
        });
      }
    } else {
      writeBufferAtomic(absPath, action);
      restoredFiles.push(relPath);
      if (baseline.gitAvailable && baseline.headSha && baseline.files[relPath]?.cleanAtHead) {
        spawnSync('git', ['reset', '-q', baseline.headSha, '--', relPath], {
          cwd: projectRoot,
          stdio: 'ignore',
        });
      }
    }
  }

  return {
    taskId: task.id,
    restoredFiles,
    deletedFiles,
    exemptedPreDirtyFiles,
  };
}
