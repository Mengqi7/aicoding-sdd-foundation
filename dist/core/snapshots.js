/**
 * @file src/core/snapshots.ts
 * @description 单卡文件哈希快照沙箱引擎（Snapshot Scope Guard）。
 *
 * 为什么要引入该模块？（解决 v1.x Rule 6.2.2 的核心盲区）：
 * 1. 防篡改前序已完成卡代码：在多任务卡开发且未逐卡 `git commit` 时，v1.x 将所有已完成卡（`done`）的
 *    `writeScope` 无条件并入允许列表，导致做到 `T12` 时几乎全仓文件都可被静默篡改而不报警。
 *    本模块在每张任务卡完成打卡时将其触碰文件的 `sha256` 锁定在 `.sdd/changes/<id>/.snapshots.json`；
 *    后续卡片若未在自身 `writeScope` 声明该文件却改动了其内容（`sha256` 变化），立即精准拦截！
 * 2. 无 Git 目录有界兜底：当项目尚未执行 `git init` 时，提供带目录剪枝与数量上限（≤5,000 文件、≤5MB/文件）
 *    的工作区快照比对，无需依赖 Git 也能检测出新增/修改/删除的越界文件，同时绝不在大型仓库卡死 CLI。
 * 3. 性能保证：Git 仓库下绝不全量遍历磁盘（仅对少量变更文件计算指纹，耗时 <2ms）；比对时优先用 `size + mtimeMs`
 *    做快速短路，只有元数据变化时才重算 `sha256`，彻底消除 IDE 自动保存导致的 `mtime` 假阳性告警。
 */

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  assertValidChangeId,
  isExemptSystemFile,
  matchesWriteScope,
  normalizeRelPath,
                     
} from './schema.js';

/** 单个文件的轻量内容指纹 */
                                  
                                      
                  
               
                  
                 
 

/** 已完成任务卡锁定的文件指纹条目 */
                                                          
                                       
                 
 

/** 持久化在 `.sdd/changes/<changeId>/.snapshots.json` 的快照边车结构 */
                                  
                       
                                    
                                                    
                                
                    
                       
                                           
    
 

/** 非 Git 目录全量扫描时的重型目录剪枝黑名单 */
const IGNORED_SCAN_DIRS                       = {
  '.git': true,
  '.sdd': true,
  node_modules: true,
  '.venv': true,
  venv: true,
  __pycache__: true,
  dist: true,
  build: true,
  out: true,
  target: true,
  '.next': true,
  '.nuxt': true,
  coverage: true,
  vendor: true,
  '.gradle': true,
  '.cargo': true,
  '.idea': true,
  '.vscode': true,
};

/** 非 Git 工作区扫描安全上限：超过 5000 个文件自动降级，防止大目录阻塞 CLI */
const MAX_NONGIT_SCAN_FILES = 5000;
/** 单文件哈希上限：跳过 >5 MiB 的二进制大文件 */
const MAX_HASH_FILE_BYTES = 5 * 1024 * 1024;

/** 获取指定变更的快照边车文件路径 */
export function getSnapshotsPath(projectRoot        , changeId        )         {
  const validId = assertValidChangeId(changeId);
  return join(projectRoot, '.sdd', 'changes', validId, '.snapshots.json');
}

/** 读取快照文件；若不存在或损坏则安全返回空结构 */
export function readChangeSnapshots(projectRoot        , changeId        )                  {
  const snapPath = getSnapshotsPath(projectRoot, changeId);
  if (!existsSync(snapPath)) {
    return { schemaVersion: '1.0', lockedByDoneTask: {} };
  }
  try {
    const raw = JSON.parse(readFileSync(snapPath, 'utf8'))                            ;
    if (raw && raw.schemaVersion === '1.0' && raw.lockedByDoneTask) {
      return {
        schemaVersion: '1.0',
        lockedByDoneTask: raw.lockedByDoneTask,
        ...(raw.nonGitBaseline ? { nonGitBaseline: raw.nonGitBaseline } : {}),
      };
    }
  } catch {
    // 快照边车损坏时不影响主流程，自动重建空快照
  }
  return { schemaVersion: '1.0', lockedByDoneTask: {} };
}

/** 原子化写入快照边车文件（临时文件 + rename，防止中断产生半截 JSON） */
export function writeChangeSnapshots(
  projectRoot        ,
  changeId        ,
  snapshots                 
)       {
  const snapPath = getSnapshotsPath(projectRoot, changeId);
  mkdirSync(dirname(snapPath), { recursive: true });
  const tmpPath = `${snapPath}.${process.pid}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(snapshots, null, 2) + '\n', 'utf8');
  renameSync(tmpPath, snapPath);
}

/**
 * 计算单个工作区文件的指纹；可传入旧指纹利用 `size + mtimeMs` 跳过未变文件的磁盘读取。
 */
export function computeFileFingerprint(
  projectRoot        ,
  relPath        ,
  previous                  
)                         {
  const norm = normalizeRelPath(relPath);
  const absPath = join(projectRoot, norm);
  if (!existsSync(absPath)) {
    return { exists: false, size: 0, mtimeMs: 0, sha256: '' };
  }
  try {
    const st = statSync(absPath);
    if (!st.isFile() || st.size > MAX_HASH_FILE_BYTES) {
      return null;
    }
    if (
      previous &&
      previous.exists &&
      previous.size === st.size &&
      previous.mtimeMs === st.mtimeMs &&
      previous.sha256
    ) {
      return previous;
    }
    const buf = readFileSync(absPath);
    const sha256 = createHash('sha256').update(buf).digest('hex');
    return {
      exists: true,
      size: st.size,
      mtimeMs: st.mtimeMs,
      sha256,
    };
  } catch {
    return null;
  }
}

/**
 * 有界扫描工作区普通文件（仅在无 `.git` 仓库时调用）。
 */
function scanWorkspaceBounded(
  projectRoot        ,
  previousFiles                                  
)                                                                 {
  const files                                  = {};
  let count = 0;
  let cappedOut = false;

  const walk = (currentDir        )       => {
    if (cappedOut) return;
    let entries;
    try {
      entries = readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (cappedOut) return;
      if (entry.isSymbolicLink()) continue;

      const absChild = join(currentDir, entry.name);
      const relChild = normalizeRelPath(relative(projectRoot, absChild));
      if (!relChild || isExemptSystemFile(relChild)) continue;

      if (entry.isDirectory()) {
        if (IGNORED_SCAN_DIRS[entry.name]) continue;
        walk(absChild);
      } else if (entry.isFile()) {
        count++;
        if (count > MAX_NONGIT_SCAN_FILES) {
          cappedOut = true;
          return;
        }
        const fp = computeFileFingerprint(projectRoot, relChild, previousFiles?.[relChild]);
        if (fp && fp.exists) {
          files[relChild] = fp;
        }
      }
    }
  };

  walk(projectRoot);
  return { cappedOut, files };
}

/**
 * 在进入 `implement` 阶段（且当前环境无 Git）时记录初始工作区快照基线，
 * 以便后续 `sdd check` 能准确识别任务执行期间新增、修改或删除的文件。
 */
export function ensureNonGitBaseline(projectRoot        , changeId        )       {
  const snapshots = readChangeSnapshots(projectRoot, changeId);
  if (snapshots.nonGitBaseline) return;
  snapshots.nonGitBaseline = scanWorkspaceBounded(projectRoot);
  writeChangeSnapshots(projectRoot, changeId, snapshots);
}

/**
 * 在无 Git 环境下，对比当前工作区与 `nonGitBaseline` 找出所有实际发生内容变化的文件列表。
 */
export function detectNonGitModifiedFiles(
  projectRoot        ,
  changeId        
)                                          {
  const snapshots = readChangeSnapshots(projectRoot, changeId);
  if (!snapshots.nonGitBaseline) {
    const initial = scanWorkspaceBounded(projectRoot);
    snapshots.nonGitBaseline = initial;
    writeChangeSnapshots(projectRoot, changeId, snapshots);
    return { cappedOut: initial.cappedOut, files: [] };
  }

  if (snapshots.nonGitBaseline.cappedOut) {
    return { cappedOut: true, files: [] };
  }

  const baseFiles = snapshots.nonGitBaseline.files;
  const current = scanWorkspaceBounded(projectRoot, baseFiles);
  if (current.cappedOut) {
    return { cappedOut: true, files: [] };
  }

  const changed = new Set        ();
  for (const [relPath, curFp] of Object.entries(current.files)) {
    const baseFp = baseFiles[relPath];
    if (!baseFp || baseFp.sha256 !== curFp.sha256) {
      changed.add(relPath);
    }
  }
  for (const relPath of Object.keys(baseFiles)) {
    if (!current.files[relPath]) {
      changed.add(relPath);
    }
  }

  return { cappedOut: false, files: Array.from(changed).sort() };
}

/**
 * 当任务卡 `completedTask` 完成 `review -> done` 时调用：
 * 将本卡 `writeScope` 内涉及的文件当前 `sha256` 写入 `lockedByDoneTask` 锁定。
 */
export function lockCompletedTaskSnapshot(
  projectRoot        ,
  changeId        ,
  completedTask               ,
  dirtyFiles          ,
  isGitAvailable         
)       {
  const snapshots = readChangeSnapshots(projectRoot, changeId);
  const candidates = new Set        ();

  for (const f of dirtyFiles) {
    const norm = normalizeRelPath(f);
    if (completedTask.writeScope.some((s) => matchesWriteScope(norm, s))) {
      candidates.add(norm);
    }
  }

  for (const scopeEntry of completedTask.writeScope) {
    const norm = normalizeRelPath(scopeEntry);
    if (!norm || norm.endsWith('/') || norm.includes('*')) continue;
    const abs = join(projectRoot, norm);
    if (existsSync(abs)) {
      try {
        if (statSync(abs).isFile()) candidates.add(norm);
      } catch {
        // 忽略不可读路径
      }
    }
  }

  for (const relPath of candidates) {
    const fp = computeFileFingerprint(
      projectRoot,
      relPath,
      snapshots.lockedByDoneTask[relPath]
    );
    if (fp) {
      snapshots.lockedByDoneTask[relPath] = {
        ...fp,
        taskId: completedTask.id,
      };
    }
  }

  if (!isGitAvailable && !snapshots.nonGitBaseline) {
    snapshots.nonGitBaseline = scanWorkspaceBounded(projectRoot);
  }

  writeChangeSnapshots(projectRoot, changeId, snapshots);
}

/**
 * 校验一个“不属于当前活动卡 `writeScope`、但曾属于前序已完成卡 `writeScope`”的文件
 * 是否在当前卡执行期间被偷偷篡改过内容。
 */
export function verifyLockedTaskFileIntegrity(
  projectRoot        ,
  changeId        ,
  relFilePath        
)                                                 {
  const norm = normalizeRelPath(relFilePath);
  const snapshots = readChangeSnapshots(projectRoot, changeId);
  const locked = snapshots.lockedByDoneTask[norm];

  if (!locked) {
    return { tampered: false };
  }

  const currentFp = computeFileFingerprint(projectRoot, norm, locked);
  if (!currentFp) {
    return { tampered: false };
  }

  if (currentFp.exists !== locked.exists || currentFp.sha256 !== locked.sha256) {
    return { tampered: true, lockedByTaskId: locked.taskId };
  }

  if (currentFp.mtimeMs !== locked.mtimeMs) {
    snapshots.lockedByDoneTask[norm] = { ...currentFp, taskId: locked.taskId };
    writeChangeSnapshots(projectRoot, changeId, snapshots);
  }

  return { tampered: false };
}
