/**
 * @file src/core/rootResolver.ts
 * @description 遇 `.git` 封顶的向上自动寻根器（Nearest Root Resolver）与按分支索引的 Worktree 本地会话隔离引擎。
 *
 * 解决三大真实工程缺陷（落实 `CAP-004` 专家评审修正项）：
 * 1. 子目录无感执行：在 `packages/web/src` 等任意子目录执行 `sdd` 命令自动向上定位最近 `.sdd/` 工作区；
 * 2. 嵌套 Worktree 越界防护：向上遍历一旦遇到 `.git`（无论是常规 `.git/` 目录还是 `git worktree` 的 `.git` 指针文件），
 *    立即作为硬天花板停止，绝不让 `.worktrees/wt-1` 穿透绑到父工作树的 `.sdd/`；
 * 3. 分支切换零串号与多人零冲突：将动态活动变更指针存入 Git 忽略的 `.sdd/.local/session.json`，
 *    并按 Git 分支名 `byBranch[branch]` 独立索引——单工作树 `git switch` 切分支或双 Worktree 并行开发均 100% 零冲突、零串号！
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { assertValidChangeId, SddCliError } from './schema.ts';
import { writeTextFileAtomic } from './fileView.ts';

/** Worktree 本地会话指针文件结构（位于 `.sdd/.local/session.json`，不入 Git） */
export interface LocalSessionState {
  version: 1;
  /** 按 Git 分支名索引的活动变更映射表，解决单工作树 `git switch` 切分支串号问题 */
  byBranch: Record<string, string>;
  /** 非 Git 目录或 Detached HEAD 状态下的活动变更 ID */
  detachedChangeId: string | null;
  updatedAt: string;
}

/**
 * 跨平台安全获取原生规范化路径（消除 Windows 盘符 `d:\` vs `D:\` 及 8.3 短路径差异）。
 */
export function realpathNativeSafe(targetPath: string): string {
  const abs = resolve(targetPath);
  if (!existsSync(abs)) return abs;
  try {
    return typeof realpathSync.native === 'function'
      ? realpathSync.native(abs)
      : realpathSync(abs);
  } catch {
    return abs;
  }
}

/**
 * 从起始目录向上查找最近的 `.sdd/` 项目根目录，遇到 `.git` 边界（目录或 worktree gitfile）立即封顶。
 * - 若显式传入 `explicitRoot`（`--root <dir>`），则直接返回该路径（保持 100% 单元测试显式路径语义）；
 * - 若直到 `.git` 天花板或文件系统根仍未找到 `.sdd/`，则返回起始目录（供 `sdd init` 原地初始化）。
 */
export function resolveProjectRoot(
  options: { explicitRoot?: string; cwd?: string } = {}
): { root: string; foundSdd: boolean; fromAncestor: boolean } {
  if (options.explicitRoot) {
    const explicit = realpathNativeSafe(options.explicitRoot);
    return {
      root: explicit,
      foundSdd: existsSync(join(explicit, '.sdd', 'config.json')),
      fromAncestor: false,
    };
  }

  const startDir = realpathNativeSafe(options.cwd ?? process.cwd());
  let cursor = startDir;

  while (true) {
    if (existsSync(join(cursor, '.sdd', 'config.json'))) {
      return {
        root: cursor,
        foundSdd: true,
        fromAncestor: cursor !== startDir,
      };
    }

    if (existsSync(join(cursor, '.git'))) {
      return {
        root: cursor,
        foundSdd: false,
        fromAncestor: cursor !== startDir,
      };
    }

    const parent = dirname(cursor);
    if (parent === cursor) {
      return {
        root: startDir,
        foundSdd: false,
        fromAncestor: false,
      };
    }
    cursor = parent;
  }
}

/** 获取 `.sdd/.local` 本机/工作树私有目录路径 */
export function getSddLocalDir(projectRoot: string): string {
  return join(projectRoot, '.sdd', '.local');
}

/** 获取 `.sdd/.local/session.json` 路径 */
export function getLocalSessionPath(projectRoot: string): string {
  return join(getSddLocalDir(projectRoot), 'session.json');
}

/**
 * 确保 `.sdd/.gitignore` 存在并忽略 `/.local/`，使任何分支与子工作树的本地状态永不污染 Git。
 */
export function ensureSddGitignore(projectRoot: string): void {
  const sddDir = join(projectRoot, '.sdd');
  mkdirSync(sddDir, { recursive: true });
  const gitignorePath = join(sddDir, '.gitignore');
  const ruleLine = '/.local/';

  if (!existsSync(gitignorePath)) {
    writeTextFileAtomic(gitignorePath, `# SDD machine/worktree-local state\n${ruleLine}\n`);
    return;
  }

  try {
    const existing = readFileSync(gitignorePath, 'utf8');
    const lines = existing.split(/\r?\n/).map((l) => l.trim());
    if (!lines.includes(ruleLine) && !lines.includes('.local/') && !lines.includes('.local')) {
      const sep = existing.endsWith('\n') ? '' : '\n';
      writeTextFileAtomic(gitignorePath, `${existing}${sep}${ruleLine}\n`);
    }
  } catch {
    // 忽略只读文件系统异常
  }
}

/**
 * 获取当前项目所在 Git 工作树的分支名；若处于 Detached HEAD 或非 Git 仓库则返回 `null`。
 */
export function getCurrentGitBranch(projectRoot: string): string | null {
  const res = spawnSync('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (res.error || res.status !== 0) return null;
  const branch = (res.stdout ?? '').trim();
  return branch || null;
}

/** 读取 `.sdd/.local/session.json`，不存在或损坏时安全返回初始空结构 */
export function readLocalSession(projectRoot: string): LocalSessionState {
  const p = getLocalSessionPath(projectRoot);
  const empty: LocalSessionState = {
    version: 1,
    byBranch: {},
    detachedChangeId: null,
    updatedAt: new Date().toISOString(),
  };
  if (!existsSync(p)) return empty;
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as Partial<LocalSessionState>;
    if (!parsed || typeof parsed !== 'object') return empty;
    return {
      version: 1,
      byBranch:
        parsed.byBranch && typeof parsed.byBranch === 'object'
          ? { ...parsed.byBranch }
          : {},
      detachedChangeId:
        typeof parsed.detachedChangeId === 'string' ? parsed.detachedChangeId : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : empty.updatedAt,
    };
  } catch {
    return empty;
  }
}

/**
 * 记录当前工作树（及当前 Git 分支）的活动变更 ID 至 `.sdd/.local/session.json`。
 */
export function writeLocalSessionActiveChange(
  projectRoot: string,
  changeId: string | null
): void {
  ensureSddGitignore(projectRoot);
  const session = readLocalSession(projectRoot);
  const branch = getCurrentGitBranch(projectRoot);

  if (branch) {
    if (changeId) {
      session.byBranch[branch] = changeId;
    } else {
      delete session.byBranch[branch];
    }
  } else {
    session.detachedChangeId = changeId;
  }
  session.updatedAt = new Date().toISOString();
  writeTextFileAtomic(getLocalSessionPath(projectRoot), JSON.stringify(session, null, 2) + '\n');
}

function changeStateExistsOnDisk(projectRoot: string, candidateId: string | null | undefined): candidateId is string {
  if (!candidateId) return false;
  try {
    const valid = assertValidChangeId(candidateId);
    return existsSync(join(projectRoot, '.sdd', 'changes', valid, 'state.json'));
  } catch {
    return false;
  }
}

function listActiveChangeIdsOnDisk(projectRoot: string): string[] {
  const changesRoot = join(projectRoot, '.sdd', 'changes');
  if (!existsSync(changesRoot)) return [];
  const active: string[] = [];
  for (const entry of readdirSync(changesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'archive') continue;
    const stateFile = join(changesRoot, entry.name, 'state.json');
    if (!existsSync(stateFile)) continue;
    try {
      const raw = JSON.parse(readFileSync(stateFile, 'utf8')) as { stage?: string };
      if (raw.stage !== 'archived') {
        active.push(entry.name);
      }
    } catch {
      // 跳过损坏目录
    }
  }
  return active.sort();
}

/**
 * 多级安全解析当前目标 `changeId`（解决切分支串号与多 Worktree 冲突）：
 * 优先级：
 * 1. 显式参数 `--change <id>`
 * 2. 环境变量 `SDD_CHANGE`
 * 3. `.sdd/.local/session.json` 中当前分支绑定的 `byBranch[currentBranch]`（若目录仍存在；失效自动清理）
 * 4. 当前 Git 分支名约定匹配（如 `feat/add-auth` 命中 `.sdd/changes/add-auth` 或 `feat-add-auth`）
 * 5. 非 Git / Detached HEAD 下的 `session.detachedChangeId`
 * 6. 传统 `.sdd/config.json` 中的 `activeChangeId`（100% 兼容旧版配置与单测）
 * 7. 若当前工作区仅有唯一 1 个未归档活跃变更，则自动选中
 */
export function resolveActiveChangeId(
  projectRoot: string,
  options: { explicitChangeId?: string; configActiveChangeId?: string | null } = {}
): string {
  if (options.explicitChangeId) {
    const valid = assertValidChangeId(options.explicitChangeId);
    if (!changeStateExistsOnDisk(projectRoot, valid)) {
      throw new SddCliError(
        'CHANGE_NOT_FOUND',
        `Change "${valid}" does not exist in .sdd/changes/${valid}.`,
        {
          target: `.sdd/changes/${valid}/state.json`,
          fix: `sdd list`,
        }
      );
    }
    return valid;
  }

  const envChange = process.env.SDD_CHANGE?.trim();
  if (envChange) {
    const valid = assertValidChangeId(envChange);
    if (!changeStateExistsOnDisk(projectRoot, valid)) {
      throw new SddCliError(
        'CHANGE_NOT_FOUND',
        `Change "${valid}" (from SDD_CHANGE) does not exist in .sdd/changes/${valid}.`,
        {
          target: `.sdd/changes/${valid}/state.json`,
          fix: 'sdd list',
        }
      );
    }
    return valid;
  }
  const session = readLocalSession(projectRoot);
  const branch = getCurrentGitBranch(projectRoot);

  if (branch) {
    const branchSessionId = session.byBranch[branch];
    if (changeStateExistsOnDisk(projectRoot, branchSessionId)) {
      return branchSessionId;
    }
    if (branchSessionId) {
      // 自动剥离已归档或已删除的陈旧分支指针，绝不抛错卡死
      delete session.byBranch[branch];
      try {
        writeTextFileAtomic(getLocalSessionPath(projectRoot), JSON.stringify(session, null, 2) + '\n');
      } catch {
        // ignore
      }
    }

    // 尝试从分支名自动推导，如 `feat/order-export` -> `order-export` 或 `feat-order-export`
    const branchMatch = branch.match(/^(?:feat|feature|fix|bugfix|chore|refactor|sdd)[/-](.+)$/i);
    if (branchMatch) {
      const tailSlug = branchMatch[1].replace(/\//g, '-');
      const fullSlug = branch.replace(/\//g, '-');
      if (changeStateExistsOnDisk(projectRoot, tailSlug)) return tailSlug;
      if (changeStateExistsOnDisk(projectRoot, fullSlug)) return fullSlug;
    }
  } else if (changeStateExistsOnDisk(projectRoot, session.detachedChangeId)) {
    return session.detachedChangeId;
  }

  if (changeStateExistsOnDisk(projectRoot, options.configActiveChangeId)) {
    return options.configActiveChangeId;
  }

  const activeOnDisk = listActiveChangeIdsOnDisk(projectRoot);
  if (activeOnDisk.length === 1) {
    return activeOnDisk[0];
  }

  if (activeOnDisk.length > 1) {
    throw new SddCliError(
      'AMBIGUOUS_ACTIVE_CHANGE',
      `Multiple active changes exist (${activeOnDisk.join(', ')}). Specify --change <id> or switch with "sdd start --switch <id>".`,
      {
        target: '.sdd/changes',
        fix: `sdd start --switch ${activeOnDisk[0]}`,
      }
    );
  }

  throw new SddCliError(
    'NO_ACTIVE_CHANGE',
    'No active change found. Run `sdd propose "<title>"` or `sdd start "<title>"` first.',
    {
      target: '.sdd/changes',
      fix: 'sdd propose "feat-title" --id feat-title',
    }
  );
}
