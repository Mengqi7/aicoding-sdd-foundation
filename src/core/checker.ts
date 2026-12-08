/**
 * @file src/core/checker.ts
 * @description Non-strict soft quality checker and Git Scope Radar (`sdd check`).
 *              Implements artifact structure checks, Frontmatter synchronization,
 *              Git modified file detection, noise exemption (Rule 6.2), and POSIX path matching (Rule 6.3).
 */

import { existsSync, readFileSync } from 'node:fs';
import { execSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  normalizeRelPath,
  type ChangeState,
  type CheckIssue,
  type CheckReport,
} from './schema.ts';
import { scanAndSyncTaskCards } from './frontmatter.ts';
import { getChangeDir, readChangeState, writeChangeState } from './workspace.ts';

const SYSTEM_EXEMPT_PREFIXES = [
  '.sdd/',
  '.cursor/',
  '.agents/',
  '.claude/',
];

const SYSTEM_EXEMPT_FILES: Record<string, true> = {
  '.sdd': true,
  'AGENTS.md': true,
  'CLAUDE.md': true,
  '.github/copilot-instructions.md': true,
};

/**
 * Checks whether a normalized relative file path is exempted as SDD/host metadata (Rule 6.2.1).
 */
export function isExemptSystemFile(relPath: string): boolean {
  const norm = normalizeRelPath(relPath);
  if (!norm || SYSTEM_EXEMPT_FILES[norm]) return true;
  return SYSTEM_EXEMPT_PREFIXES.some((prefix) => norm.startsWith(prefix));
}

/**
 * Checks whether a normalized relative file path matches an allowed writeScope pattern (Rule 6.2.3).
 * Supports exact file paths, directory prefixes (`src/services/` or `src/services`), and trailing globs (`src/**`).
 */
export function matchesWriteScope(relFilePath: string, scopeEntry: string): boolean {
  const fileNorm = normalizeRelPath(relFilePath);
  let scopeNorm = normalizeRelPath(scopeEntry);
  if (!fileNorm || !scopeNorm) return false;

  if (scopeNorm === '*' || scopeNorm === '**' || scopeNorm === '.') {
    return true;
  }

  // Strip trailing `/**` or `/*` into directory prefix
  if (scopeNorm.endsWith('/**')) {
    scopeNorm = scopeNorm.slice(0, -2); // leaves trailing `/`
  } else if (scopeNorm.endsWith('/*')) {
    scopeNorm = scopeNorm.slice(0, -1); // leaves trailing `/`
  }

  if (scopeNorm.endsWith('/')) {
    return fileNorm.startsWith(scopeNorm);
  }

  // Exact match or directory prefix when scopeNorm has no file extension
  if (fileNorm === scopeNorm) {
    return true;
  }
  if (!scopeNorm.includes('.') && fileNorm.startsWith(`${scopeNorm}/`)) {
    return true;
  }

  return false;
}

/**
 * Parses `git status --porcelain` output into normalized relative file paths.
 */
export function parseGitPorcelainPaths(porcelainOutput: string): string[] {
  const result = new Set<string>();
  const lines = porcelainOutput.replace(/\r\n/g, '\n').split('\n');

  for (const rawLine of lines) {
    if (rawLine.length < 4) continue;
    // Porcelain format: XY PATH or XY ORIG -> RENAMED
    let pathPart = rawLine.slice(3).trim();
    if (pathPart.includes(' -> ')) {
      const parts = pathPart.split(' -> ');
      pathPart = parts[parts.length - 1].trim();
    }
    if (pathPart.startsWith('"') && pathPart.endsWith('"')) {
      pathPart = pathPart.slice(1, -1);
    }
    const norm = normalizeRelPath(pathPart);
    if (norm && !isExemptSystemFile(norm)) {
      result.add(norm);
    }
  }

  return Array.from(result).sort();
}

/**
 * Collects modified / untracked working tree files via `git status --porcelain`.
 * Returns an empty array if the directory is not a Git repository.
 */
export function getGitModifiedFiles(projectRoot: string): string[] {
  try {
    const out = execSync('git status --porcelain -uall', {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return parseGitPorcelainPaths(out);
  } catch {
    return [];
  }
}

export interface RunCheckOptions {
  changeId?: string;
  runVerify?: boolean;
  /** Optional override for unit testing without spawning git */
  mockModifiedFiles?: string[];
}

/**
 * Runs non-strict soft checks and Git scope radar for the active change (`sdd check`).
 */
export function runSoftCheck(
  projectRoot: string,
  options: RunCheckOptions = {}
): { report: CheckReport; exitCode: 0 | 2 } {
  const state = readChangeState(projectRoot, options.changeId);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const issues: CheckIssue[] = [];

  // 1. Stage-specific artifact & frontmatter checks
  if (state.stage === 'explore_clarify') {
    checkMarkdownArtifact(
      changeDir,
      '01-explore-and-req.md',
      ['Part 1', 'Part 2'],
      issues
    );
  } else if (state.stage === 'design') {
    checkMarkdownArtifact(
      changeDir,
      '02-design.md',
      ['## 1.', '## 2.'],
      issues
    );
  } else if (state.stage === 'decompose') {
    checkMarkdownArtifact(changeDir, '03-tasks.md', [], issues);
    const synced = scanAndSyncTaskCards(changeDir, state.tasks);
    for (const err of synced.errors) {
      issues.push({
        level: 'error',
        code: 'INVALID_FRONTMATTER',
        file: err.file,
        message: err.message,
        suggestion:
          '请确保任务卡顶部包含合法的 YAML Frontmatter (id, phase, title, writeScope, verifyCmd)。',
      });
    }
    if (synced.tasks.length === 0 && synced.errors.length === 0) {
      issues.push({
        level: 'error',
        code: 'EMPTY_TASKS',
        file: 'tasks/',
        message: '在 tasks/ 目录下未检测到任何任务卡 (T*.md)。',
        suggestion: '请使用 sdd-task-decompose Skill 在 tasks/ 目录下生成原子任务卡。',
      });
    } else if (synced.errors.length === 0) {
      state.tasks = synced.tasks;
      writeChangeState(projectRoot, state);
      checkRtmCoverage(changeDir, state, issues);
    }
  } else if (state.stage === 'verify') {
    checkMarkdownArtifact(
      changeDir,
      '04-verify-report.md',
      ['## 1.', '## 2.', '## 3.'],
      issues
    );
  } else if (state.stage === 'archive') {
    checkMarkdownArtifact(
      changeDir,
      '05-summary.md',
      ['## 1.', '## 2.'],
      issues
    );
  }

  // 2. Git Scope Radar during `implement` stage (Rules 6.2 & 6.3)
  const modifiedFiles =
    options.mockModifiedFiles !== undefined
      ? options.mockModifiedFiles.map(normalizeRelPath).filter((p) => !isExemptSystemFile(p))
      : getGitModifiedFiles(projectRoot);

  const outOfScopeFiles: string[] = [];

  if (state.stage === 'implement') {
    // Re-sync task cards so updated writeScope in frontmatter takes effect immediately
    const synced = scanAndSyncTaskCards(changeDir, state.tasks);
    if (synced.tasks.length > 0 && synced.errors.length === 0) {
      state.tasks = synced.tasks;
      writeChangeState(projectRoot, state);
    }

    const activeTask =
      state.tasks.find((t) => t.id === state.activeTaskId) ??
      state.tasks.find((t) => t.status !== 'done' && t.status !== 'skipped') ??
      null;

    if (activeTask) {
      // Allowed scopes = activeTask.writeScope UNION previously completed tasks' writeScope (Rule 6.2.2)
      const allowedScopes: string[] = [...activeTask.writeScope];
      for (const t of state.tasks) {
        if (t.status === 'done') {
          allowedScopes.push(...t.writeScope);
        }
      }

      for (const modFile of modifiedFiles) {
        const isAllowed = allowedScopes.some((scope) =>
          matchesWriteScope(modFile, scope)
        );
        if (!isAllowed) {
          outOfScopeFiles.push(modFile);
        }
      }

      if (outOfScopeFiles.length > 0) {
        issues.push({
          level: 'warn',
          code: 'OUT_OF_SCOPE_EDIT',
          file: outOfScopeFiles.join(', '),
          message: `检测到 ${outOfScopeFiles.length} 个文件改动超出当前任务卡 [${activeTask.id}] 的 writeScope (${activeTask.writeScope.join(', ')})：${outOfScopeFiles.join(', ')}`,
          suggestion:
            '请确认：(A) 若该修改确属本任务必要范围，请将其路径补充至任务卡 Frontmatter 的 writeScope 中；(B) 若属于顺手误改，请回滚该文件改动。',
        });
      }

      if (options.runVerify && activeTask.verifyCmd) {
        const verifyRes = spawnSync(activeTask.verifyCmd, {
          cwd: projectRoot,
          shell: true,
          encoding: 'utf8',
        });
        if (verifyRes.status !== 0) {
          issues.push({
            level: 'error',
            code: 'VERIFY_CMD_FAILED',
            message: `任务卡 [${activeTask.id}] 验证命令执行失败 (exit ${verifyRes.status ?? 1}): ${activeTask.verifyCmd}`,
            suggestion: '请根据测试输出修复代码缺陷，严禁通过删减断言或假 Mock 绕过测试。',
          });
        }
      }
    }
  }

  const ok = issues.length === 0;
  const report: CheckReport = {
    ok,
    changeId: state.changeId,
    stage: state.stage,
    activeTaskId: state.activeTaskId,
    modifiedFiles,
    outOfScopeFiles,
    issues,
  };

  return {
    report,
    exitCode: ok ? 0 : 2,
  };
}

function checkMarkdownArtifact(
  changeDir: string,
  fileName: string,
  requiredSubstrings: string[],
  issues: CheckIssue[]
): void {
  const fullPath = join(changeDir, fileName);
  if (!existsSync(fullPath)) {
    issues.push({
      level: 'error',
      code: 'MISSING_ARTIFACT',
      file: fileName,
      message: `缺少当前阶段必需产物文件: ${fileName}`,
      suggestion: `请按照当前阶段 Skill 指南生成 ${fileName}。`,
    });
    return;
  }

  const content = readFileSync(fullPath, 'utf8').trim();
  if (content.length === 0) {
    issues.push({
      level: 'error',
      code: 'MISSING_ARTIFACT',
      file: fileName,
      message: `阶段产物文件为空: ${fileName}`,
      suggestion: `请填写 ${fileName} 的实质内容。`,
    });
    return;
  }

  for (const sub of requiredSubstrings) {
    if (!content.includes(sub)) {
      issues.push({
        level: 'warn',
        code: 'MISSING_SECTION',
        file: fileName,
        message: `产物 ${fileName} 缺少建议章节标识 "${sub}"`,
        suggestion: `请核对是否已完整覆盖 "${sub}" 章节内容。`,
      });
    }
  }

  const UNFILLED_PLACEHOLDERS = [
    '(待探索填写)',
    '(明确本次不修改的边界)',
    '(记录真实运行通过的套件与用例数)',
    'Command: `...`',
    'Observed Output: `...`',
  ];
  for (const ph of UNFILLED_PLACEHOLDERS) {
    if (content.includes(ph)) {
      issues.push({
        level: 'warn',
        code: 'MISSING_SECTION',
        file: fileName,
        message: `产物 ${fileName} 中仍包含未填写的模板占位符 "${ph.trim()}"`,
        suggestion: `请按照当前阶段 Skill 指南完成真实分析或实测填写，替换所有模板占位符。`,
      });
      break;
    }
  }
}

/**
 * Extracts all `REQ-\d+` identifiers from `01-explore-and-req.md` and verifies
 * they are referenced in `03-tasks.md` or at least one task card `tasks/*.md`.
 */
function checkRtmCoverage(
  changeDir: string,
  state: ChangeState,
  issues: CheckIssue[]
): void {
  const reqFilePath = join(changeDir, '01-explore-and-req.md');
  if (!existsSync(reqFilePath)) return;

  const reqContent = readFileSync(reqFilePath, 'utf8');
  const reqMatches = reqContent.match(/\bREQ-\d+\b/g);
  if (!reqMatches || reqMatches.length === 0) return;

  const definedReqs = Array.from(new Set(reqMatches));

  // Collect all text from 03-tasks.md and tasks/*.md
  const combinedTaskTexts: string[] = [];
  const tasksIndexPath = join(changeDir, '03-tasks.md');
  if (existsSync(tasksIndexPath)) {
    combinedTaskTexts.push(readFileSync(tasksIndexPath, 'utf8'));
  }
  for (const t of state.tasks) {
    const cardPath = join(changeDir, t.file);
    if (existsSync(cardPath)) {
      combinedTaskTexts.push(readFileSync(cardPath, 'utf8'));
    }
  }

  const fullTaskCorpus = combinedTaskTexts.join('\n');
  const uncoveredReqs = definedReqs.filter((reqId) => !fullTaskCorpus.includes(reqId));

  if (uncoveredReqs.length > 0 && state.track !== 'epic') {
    issues.push({
      level: 'warn',
      code: 'UNCOVERED_REQUIREMENT',
      file: '03-tasks.md',
      message: `检测到 01-explore-and-req.md 中的需求编号未被任何任务卡或 RTM 认领（孤儿需求）：${uncoveredReqs.join(', ')}`,
      suggestion: `请确保每项需求 (${uncoveredReqs.join(', ')}) 都至少被一张任务卡 (tasks/T*.md) 覆盖，并在 03-tasks.md 的 RTM 表中登记。`,
    });
  }
}
