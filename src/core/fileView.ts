/**
 * @file src/core/fileView.ts
 * @description 虚拟文件系统接缝（`FileView` + `UpdatePlanRecorder`）与 Windows 防锁句柄重试原子写入器。
 *
 * 工程借鉴与加固：
 * 1. 吸收自 OpenSpec `file-view.ts` 与 `update-plan.ts`：所有宿主适配与卸载操作统一面向 `FileOps` 编程，
 *    使 `sdd init/update --dry-run` 与真实磁盘写入走 100% 同一套代码分支，彻底杜绝“预览一套、真写另一套”的双轨偏差。
 * 2. Windows NTFS 句柄竞争加固（解决首席架构师评审指出的 `renameSync` `EPERM` 问题）：
 *    在 Windows 环境下，VS Code 文件监听或杀毒软件短暂持有目标文件句柄会导致 `renameSync` 偶发 `EPERM`/`EACCES`/`EBUSY`，
 *    内置短退避同步重试（`15ms -> 35ms -> 70ms`）并在极端锁定下安全回退覆盖写。
 */

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path';
import { normalizeRelPath } from './schema.ts';

/** 同步微休眠（仅在 Windows `renameSync` 极罕见触发 `EPERM/EBUSY` 重试时调用，零异步传染） */
function sleepSync(ms: number): void {
  try {
    const sab = new SharedArrayBuffer(4);
    const view = new Int32Array(sab);
    Atomics.wait(view, 0, 0, ms);
  } catch {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      // busy-wait fallback if SharedArrayBuffer is restricted
    }
  }
}

/**
 * 跨平台稳健原子文本写入：先写同目录进程隔离 `.tmp` 文件再原子重命名，
 * 在 Windows 下对杀软/IDE 瞬时句柄锁提供最多 4 次退避重试。
 */
export function writeTextFileAtomic(targetPath: string, content: string): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, content, 'utf8');

  const delays = [15, 35, 70];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const retryable =
        process.platform === 'win32' &&
        (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY');
      if (retryable && attempt < delays.length) {
        sleepSync(delays[attempt]);
        continue;
      }
      if (retryable) {
        try {
          writeFileSync(targetPath, content, 'utf8');
          rmSync(tmpPath, { force: true });
          return;
        } catch {
          rmSync(tmpPath, { force: true });
          throw err;
        }
      }
      rmSync(tmpPath, { force: true });
      throw err;
    }
  }
}

/**
 * 跨平台稳健原子二进制写入（供单卡无损回滚恢复非文本资产或原始字节流使用）。
 */
export function writeBufferAtomic(targetPath: string, content: Buffer): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, content);

  const delays = [15, 35, 70];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      renameSync(tmpPath, targetPath);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      const retryable =
        process.platform === 'win32' &&
        (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY');
      if (retryable && attempt < delays.length) {
        sleepSync(delays[attempt]);
        continue;
      }
      if (retryable) {
        try {
          writeFileSync(targetPath, content);
          rmSync(tmpPath, { force: true });
          return;
        } catch {
          rmSync(tmpPath, { force: true });
          throw err;
        }
      }
      rmSync(tmpPath, { force: true });
      throw err;
    }
  }
}

/** 抽象只读文件视图（真实磁盘或 Dry-run 叠加态） */
export interface FileView {
  exists(filePath: string): boolean;
  readText(filePath: string): string;
  listDir(dirPath: string): string[];
}

/** 单条安装/更新/卸载对账计划动作记录 */
export interface ReconcilePlanEntry {
  /** 项目相对路径（外部路径使用绝对路径） */
  path: string;
  action: 'add' | 'update' | 'delete' | 'unchanged' | 'keep_user_modified';
  ownerTool: string;
  reason?: string;
}

/** 抽象文件变更操作接缝（真实磁盘写入 vs Dry-run 计划录制器） */
export interface ReconcileFileOps {
  readonly view: FileView;
  readonly dryRun: boolean;
  writeFile(filePath: string, content: string, ownerTool: string, isNew: boolean): void;
  removeFile(filePath: string, ownerTool: string): void;
  recordSkippedUserEdit(filePath: string, ownerTool: string, reason: string): void;
  recordUnchanged(filePath: string, ownerTool: string): void;
  getPlanEntries(): ReconcilePlanEntry[];
}

/** 真实磁盘只读视图 */
export const DISK_FILE_VIEW: FileView = {
  exists(filePath: string): boolean {
    return existsSync(filePath);
  },
  readText(filePath: string): string {
    return readFileSync(filePath, 'utf8');
  },
  listDir(dirPath: string): string[] {
    if (!existsSync(dirPath)) return [];
    try {
      if (!lstatSync(dirPath).isDirectory()) return [];
      return readdirSync(dirPath);
    } catch {
      return [];
    }
  },
};

function toDisplayPlanPath(projectRoot: string, targetPath: string): string {
  const rel = normalizeRelPath(relative(resolve(projectRoot), resolve(targetPath)));
  if (!rel || rel.startsWith('..')) {
    return normalizeRelPath(resolve(targetPath));
  }
  return rel;
}

/**
 * 创建文件变更执行器：
 * - `dryRun = false`：真实执行原子写盘/删除并清理空父目录，同时记录变更台账；
 * - `dryRun = true`：在内存 Copy-on-Write 映射表中演练全部读写删动作，磁盘 0 副作用。
 */
export function createReconcileFileOps(projectRoot: string, dryRun = false): ReconcileFileOps {
  const toMapKey = (p: string): string => {
    const abs = resolve(p);
    return process.platform === 'win32' ? abs.toLowerCase() : abs;
  };
  const staged = new Map<string, { actualPath: string; content: string | null }>();
  const entries: ReconcilePlanEntry[] = [];

  const view: FileView = {
    exists(filePath: string): boolean {
      const key = toMapKey(filePath);
      if (staged.has(key)) {
        return staged.get(key)!.content !== null;
      }
      return DISK_FILE_VIEW.exists(resolve(filePath));
    },
    readText(filePath: string): string {
      const key = toMapKey(filePath);
      if (staged.has(key)) {
        const val = staged.get(key)!.content;
        if (val === null) {
          throw new Error(`ENOENT: Staged deleted file ${filePath}`);
        }
        return val;
      }
      return DISK_FILE_VIEW.readText(resolve(filePath));
    },
    listDir(dirPath: string): string[] {
      const diskItems = new Set(DISK_FILE_VIEW.listDir(dirPath));
      const normDirKey = toMapKey(dirPath);
      for (const entry of staged.values()) {
        if (toMapKey(dirname(entry.actualPath)) === normDirKey) {
          const base = basename(entry.actualPath);
          if (entry.content === null) diskItems.delete(base);
          else diskItems.add(base);
        }
      }
      return Array.from(diskItems).sort();
    },
  };

  return {
    view,
    dryRun,
    writeFile(filePath: string, content: string, ownerTool: string, isNew: boolean): void {
      const abs = resolve(filePath);
      staged.set(toMapKey(abs), { actualPath: abs, content });
      entries.push({
        path: toDisplayPlanPath(projectRoot, abs),
        action: isNew ? 'add' : 'update',
        ownerTool,
      });
      if (!dryRun) {
        writeTextFileAtomic(abs, content);
      }
    },
    removeFile(filePath: string, ownerTool: string): void {
      const abs = resolve(filePath);
      staged.set(toMapKey(abs), { actualPath: abs, content: null });
      entries.push({
        path: toDisplayPlanPath(projectRoot, abs),
        action: 'delete',
        ownerTool,
      });
      if (!dryRun && existsSync(abs)) {
        try {
          unlinkSync(abs);
          let curDir = dirname(abs);
          const stopRoot = resolve(projectRoot);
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
        } catch {
          // 忽略并发清理失败
        }
      }
    },
    recordSkippedUserEdit(filePath: string, ownerTool: string, reason: string): void {
      entries.push({
        path: toDisplayPlanPath(projectRoot, filePath),
        action: 'keep_user_modified',
        ownerTool,
        reason,
      });
    },
    recordUnchanged(filePath: string, ownerTool: string): void {
      entries.push({
        path: toDisplayPlanPath(projectRoot, filePath),
        action: 'unchanged',
        ownerTool,
      });
    },
    getPlanEntries(): ReconcilePlanEntry[] {
      return [...entries];
    },
  };
}
