/**
 * @file src/core/checker.ts
 * @description SDD 软检核雷达、单卡快照防篡改校验、拆卡粒度分析与多语言测试反作弊扫描引擎（`sdd check`）。
 *
 * v2.0 核心增强能力：
 * 1. Git 检核加固：禁用 `core.quotePath` 防止中文文件名变成八进制乱码；重命名（`R a -> b`）同时校验源与目标路径；
 *    自动剥离 Monorepo 子目录前缀。
 * 2. 前序已完成卡片哈希防篡改（配合 `snapshots.ts`）：即使前序卡未 `git commit`，若当前卡未经声明偷改了前序已锁卡片
 *    文件内容（`sha256` 变化），立即报 `OUT_OF_SCOPE_EDIT`！同时在无 Git 目录下启用有界快照差分捕获越界文件。
 * 3. 拆卡复杂度与耦合度检核（`BROAD_TASK_SCOPE`）：识别全仓宽泛通配、单卡过多业务源码文件及非 `fast` 轨道的前后端混改。
 * 4. 多语言静态测试真实性扫描（`FAKE_OR_SKIPPED_TEST`）：先用线性词法器剥离注释和字符串字面量（防止字符串 `'.skip'` 误报），
 *    再精准拦截 `.only` 聚焦泄漏、空测试函数体、无条件 `.skip/.todo` 及跨 JS/TS/Python/Go/Java/Rust 的零断言空测。
 * 5. 健壮的 `verifyCmd` 执行器：设置 120s 超时与 16MB 输出缓冲（解决大测试套件默认 1MB `ENOBUFS` 假失败），
 *    通过后写入 `verifiedAt` 实测凭证，失败时附带末尾 20 行真实报错日志。
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { extname, join } from 'node:path';
import {
  isExemptSystemFile,
  matchesWriteScope,
  normalizeRelPath,
  type ChangeState,
  type CheckIssue,
  type CheckReport,
  type TaskStateItem,
} from './schema.ts';
import { scanAndSyncTaskCards } from './frontmatter.ts';
import { inspectDigestWaterline } from './digest.ts';
import {
  detectNonGitModifiedFiles,
  verifyLockedTaskFileIntegrity,
} from './snapshots.ts';
import {
  getChangeDir,
  getDigestPath,
  readChangeState,
  writeChangeState,
} from './workspace.ts';

export { isExemptSystemFile, matchesWriteScope };

/**
 * 解析 `git status --porcelain` 输出为归一化的项目内相对路径数组。
 * - 重命名/复制行（如 `R  src/old.ts -> src/new.ts`）会同时提取源路径与目标路径，防止借重命名删除越界文件；
 * - 若当前项目位于 Git 仓库子目录（`repoSubdirPrefix` 非空），自动剥离父级目录前缀。
 */
export function parseGitPorcelainPaths(
  porcelainOutput: string,
  repoSubdirPrefix: string = ''
): string[] {
  const result = new Set<string>();
  const prefixNorm = repoSubdirPrefix ? normalizeRelPath(repoSubdirPrefix) : '';
  const lines = porcelainOutput.split(/\r?\n/);

  const addCandidate = (rawPath: string): void => {
    let p = rawPath.trim();
    if (p.startsWith('"') && p.endsWith('"')) {
      p = p.slice(1, -1);
    }
    let norm = normalizeRelPath(p);
    if (prefixNorm) {
      const withSlash = prefixNorm.endsWith('/') ? prefixNorm : `${prefixNorm}/`;
      if (!norm.startsWith(withSlash)) return;
      norm = norm.slice(withSlash.length);
    }
    if (norm && !isExemptSystemFile(norm)) {
      result.add(norm);
    }
  };

  for (const rawLine of lines) {
    if (rawLine.length < 4) continue;
    const statusHead = rawLine.slice(0, 2);
    const pathPart = rawLine.slice(3).trim();

    if ((statusHead.includes('R') || statusHead.includes('C')) && pathPart.includes(' -> ')) {
      const parts = pathPart.split(' -> ');
      for (const seg of parts) addCandidate(seg);
    } else {
      addCandidate(pathPart);
    }
  }
  return Array.from(result);
}

/**
 * 探测当前项目是否处于可用的 Git 工作树，并返回所有未提交的改动文件路径。
 * 显式传入 `-c core.quotePath=false` 避免中文路径被转义为八进制 `\346\250...` 破坏匹配。
 */
export function inspectGitModifiedFiles(projectRoot: string): {
  available: boolean;
  files: string[];
} {
  const prefixRes = spawnSync(
    'git',
    ['-c', 'core.quotePath=false', 'rev-parse', '--show-prefix'],
    {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }
  );
  if (prefixRes.error || prefixRes.status !== 0) {
    return { available: false, files: [] };
  }

  const statusRes = spawnSync(
    'git',
    ['-c', 'core.quotePath=false', 'status', '--porcelain', '-uall', '--', '.'],
    {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }
  );
  if (statusRes.error || statusRes.status !== 0) {
    return { available: false, files: [] };
  }

  return {
    available: true,
    files: parseGitPorcelainPaths(statusRes.stdout ?? '', (prefixRes.stdout ?? '').trim()),
  };
}

/** 兼容层导出：获取 Git 修改文件列表（非 Git 目录返回空数组） */
export function getGitModifiedFiles(projectRoot: string): string[] {
  return inspectGitModifiedFiles(projectRoot).files;
}

export interface RunCheckOptions {
  changeId?: string;
  runVerify?: boolean;
  /** 仅供单元测试注入模拟的变更文件列表，免去启动真实 git 子进程 */
  mockModifiedFiles?: string[];
}

/**
 * 执行阶段产物完整性软检核、RTM 覆盖率核验、文件快照防越界雷达与测试真实性扫描（`sdd check`）。
 */
export function runSoftCheck(
  projectRoot: string,
  options: RunCheckOptions = {}
): { report: CheckReport; exitCode: 0 | 2 } {
  const state = readChangeState(projectRoot, options.changeId);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const issues: CheckIssue[] = [];

  // 1. 按当前所处宏观阶段校验对应 Markdown 产物与任务卡
  if (state.stage === 'explore_clarify') {
    checkMarkdownArtifact(
      changeDir,
      '01-explore-and-req.md',
      [
        {
          label: 'Part 1 / 第 1 部分',
          patterns: [/^##\s*(?:Part\s*1|第\s*1\s*部分)\b/m, /^###\s*1\.1\b/m],
        },
        {
          label: 'Part 2 / 第 2 部分',
          patterns: [/^##\s*(?:Part\s*2|第\s*2\s*部分)\b/m, /^###\s*2\.1\b/m],
        },
      ],
      issues,
      true
    );
  } else if (state.stage === 'design') {
    checkMarkdownArtifact(
      changeDir,
      '02-design.md',
      ['## 1.', '## 2.', '## 3.', '## 4.', '## 5.'],
      issues,
      true
    );
  } else if (state.stage === 'decompose') {
    checkMarkdownArtifact(changeDir, '03-tasks.md', [], issues, false);
    const synced = scanAndSyncTaskCards(changeDir, state.tasks);
    for (const err of synced.errors) {
      issues.push({
        level: 'error',
        code: 'INVALID_FRONTMATTER',
        file: err.file,
        message: err.message,
        suggestion:
          '请确保任务卡顶部包含合法的 YAML Frontmatter (id 为 T01 格式, phase, title, writeScope, verifyCmd) 且依赖顺序合法。',
      });
    }
    if (synced.tasks.length === 0 && synced.errors.length === 0) {
      issues.push({
        level: 'error',
        code: 'EMPTY_TASKS',
        file: 'tasks/',
        message: '在 tasks/ 目录下未检测到任何任务卡 (T*.md)。',
        suggestion: '请按阶段规程在 tasks/ 目录下生成原子任务卡。',
      });
    } else if (synced.errors.length === 0) {
      state.tasks = synced.tasks;
      writeChangeState(projectRoot, state);
      checkRtmCoverage(changeDir, state, issues);
      checkTaskScopeGranularity(state, issues);
    }
  } else if (state.stage === 'verify') {
    checkMarkdownArtifact(
      changeDir,
      '04-verify-report.md',
      ['## 1.', '## 2.', '## 3.'],
      issues,
      true
    );
  } else if (state.stage === 'archive') {
    checkMarkdownArtifact(
      changeDir,
      '05-summary.md',
      ['## 1.', '## 2.'],
      issues,
      true
    );
  }

  // 2. Stage 4（implement）文件越界雷达、前序卡片篡改检测与测试反作弊扫描
  let gitAvailable = true;
  let modifiedFiles: string[] = [];
  if (options.mockModifiedFiles !== undefined) {
    modifiedFiles = options.mockModifiedFiles
      .map(normalizeRelPath)
      .filter((p) => !isExemptSystemFile(p));
  } else {
    const gitState = inspectGitModifiedFiles(projectRoot);
    gitAvailable = gitState.available;
    modifiedFiles = gitState.files;
  }

  const outOfScopeFiles: string[] = [];

  if (state.stage === 'implement') {
    // 同步任务卡 Frontmatter，且不再静默吞掉编码期间意外改坏的 YAML 语法错误
    const synced = scanAndSyncTaskCards(changeDir, state.tasks);
    if (synced.errors.length > 0) {
      for (const err of synced.errors) {
        issues.push({
          level: 'error',
          code: 'INVALID_FRONTMATTER',
          file: err.file,
          message: err.message,
          suggestion: '请修复任务卡顶部的 YAML Frontmatter 语法错误后再执行检查与推进。',
        });
      }
    } else if (synced.tasks.length > 0) {
      state.tasks = synced.tasks;
      writeChangeState(projectRoot, state);
    }

    // 若项目无 Git，发出明确警示并启用有界文件哈希快照比对，绝不伪造空变更假绿灯
    if (!gitAvailable && options.mockModifiedFiles === undefined) {
      const nonGitDiff = detectNonGitModifiedFiles(projectRoot, state.changeId);
      modifiedFiles = nonGitDiff.files;
      issues.push({
        level: 'warn',
        code: 'GIT_SCOPE_UNAVAILABLE',
        message: nonGitDiff.cappedOut
          ? '当前目录未初始化 Git 且文件数超过快照上限，无法自动核验 writeScope 文件修改边界。'
          : '当前目录未初始化 Git 仓库，已降级使用本地文件快照比对边界；建议初始化 Git 以获得完整保护。',
        suggestion:
          '建议运行 `git init` 建立版本基线，或由人工核对本次改动文件列表，切勿将无 Git 状态视为 Git 检查通过。',
      });
    }

    const activeTask =
      state.tasks.find(
        (t) =>
          t.id === state.activeTaskId &&
          t.phase === state.activePhase &&
          t.status !== 'done' &&
          t.status !== 'skipped'
      ) ??
      state.tasks.find(
        (t) =>
          t.phase === state.activePhase &&
          t.status !== 'done' &&
          t.status !== 'skipped'
      ) ??
      null;

    if (activeTask) {
      const doneScopes: string[] = [];
      for (const t of state.tasks) {
        if (t.status === 'done') {
          doneScopes.push(...t.writeScope);
        }
      }

      const tamperedDetails: string[] = [];

      for (const modFile of modifiedFiles) {
        // (1) 当前激活任务卡显式允许的范围 -> 直接放行
        const inActiveScope = activeTask.writeScope.some((scope) =>
          matchesWriteScope(modFile, scope)
        );
        if (inActiveScope) continue;

        // (2) 曾属于前序已完成卡的范围 -> 校验快照哈希是否被当前卡偷偷篡改
        const inDoneScope = doneScopes.some((scope) =>
          matchesWriteScope(modFile, scope)
        );
        if (inDoneScope) {
          if (options.mockModifiedFiles === undefined) {
            const integrity = verifyLockedTaskFileIntegrity(
              projectRoot,
              state.changeId,
              modFile
            );
            if (integrity.tampered) {
              outOfScopeFiles.push(modFile);
              tamperedDetails.push(`${modFile}（已由前序卡 ${integrity.lockedByTaskId} 锁定）`);
            }
          }
          continue;
        }

        // (3) 既不在当前卡也不在前序已完成卡 -> 越界修改
        outOfScopeFiles.push(modFile);
      }

      if (outOfScopeFiles.length > 0) {
        const tamperSuffix =
          tamperedDetails.length > 0
            ? `；其中检测到篡改前序已完成任务卡锁定文件：${tamperedDetails.join(', ')}`
            : '';
        issues.push({
          level: 'warn',
          code: 'OUT_OF_SCOPE_EDIT',
          file: outOfScopeFiles.join(', '),
          message: `检测到 ${outOfScopeFiles.length} 个文件改动超出当前任务卡 [${activeTask.id}] 的 writeScope (${activeTask.writeScope.join(', ')})：${outOfScopeFiles.join(', ')}${tamperSuffix}`,
          suggestion:
            '请确认：(A) 若该修改确属本卡必要范围，请将其路径补充至当前任务卡 Frontmatter 的 writeScope 中；(B) 若属顺手误改或误动前序卡文件，请立即回滚。',
        });
      }

      // 在 test 或 review 子步对本卡涉及的测试文件进行反作弊静态扫描
      const activeSub =
        activeTask.subSteps.code !== 'done'
          ? 'code'
          : activeTask.subSteps.test !== 'done'
            ? 'test'
            : 'review';
      if (
        (activeSub === 'test' || activeSub === 'review' || options.runVerify) &&
        options.mockModifiedFiles === undefined
      ) {
        scanTaskTestAuthenticity(projectRoot, activeTask, modifiedFiles, issues);
      }

      // 执行任务卡声明的真实 `verifyCmd`（含大缓冲、超时保护与实测凭证写回）
      if (options.runVerify && activeTask.verifyCmd) {
        const verifyRes = spawnSync(activeTask.verifyCmd, {
          cwd: projectRoot,
          shell: true,
          encoding: 'utf8',
          timeout: 120_000,
          maxBuffer: 16 * 1024 * 1024,
        });

        if (verifyRes.error || verifyRes.status !== 0) {
          const combinedOut = `${verifyRes.stdout ?? ''}\n${verifyRes.stderr ?? ''}`.trim();
          const tailLines = combinedOut
            ? combinedOut.split(/\r?\n/).slice(-20).join('\n').slice(-1500)
            : verifyRes.error?.message ?? 'no output';
          issues.push({
            level: 'error',
            code: 'VERIFY_CMD_FAILED',
            message: `任务卡 [${activeTask.id}] 验证命令执行失败 (exit ${verifyRes.status ?? 1}): ${activeTask.verifyCmd}\n--- 输出摘要 ---\n${tailLines}`,
            suggestion: '请根据真实测试报错修复业务代码缺陷，严禁通过删减断言、.skip 或假 Mock 绕过测试。',
          });
        } else {
          // 测试真实通过，记录时间戳凭证到当前任务卡状态
          activeTask.verifiedAt = new Date().toISOString();
          writeChangeState(projectRoot, state);
        }
      }
    }
  }

  // 3. 检查 context-digest.md 水位线（仅做温和提醒）
  const digestPath = getDigestPath(projectRoot, state.changeId);
  if (existsSync(digestPath)) {
    const wl = inspectDigestWaterline(readFileSync(digestPath, 'utf8'));
    if (wl.exceeded) {
      issues.push({
        level: 'warn',
        code: 'DIGEST_WATERLINE_WARN',
        file: 'context-digest.md',
        message: `context-digest.md 当前已达 ${wl.lineCount} 行 / ${wl.charCount} 字符，超出推荐抗压缩预算（80 行 / 3000 字符）。`,
        suggestion: '建议精简已过期的局部记录，仅保留全局架构决策与有效死路（Dead-ends）。',
      });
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

type SectionRequirement = string | { label: string; patterns: RegExp[] };

/**
 * 检查阶段 Markdown 产物是否存在、非空、章节齐全且已替换初始模板占位符。
 */
function checkMarkdownArtifact(
  changeDir: string,
  fileName: string,
  requiredSections: SectionRequirement[],
  issues: CheckIssue[],
  checkPlaceholders: boolean = true
): void {
  const fullPath = join(changeDir, fileName);
  if (!existsSync(fullPath)) {
    issues.push({
      level: 'error',
      code: 'MISSING_ARTIFACT',
      file: fileName,
      message: `缺少当前阶段必需产物文件: ${fileName}`,
      suggestion: `请按照当前阶段执行规程生成 ${fileName}。`,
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

  for (const req of requiredSections) {
    if (typeof req === 'string') {
      if (!content.includes(req)) {
        issues.push({
          level: 'warn',
          code: 'MISSING_SECTION',
          file: fileName,
          message: `产物 ${fileName} 缺少必需章节标识 "${req}"`,
          suggestion: `请核对是否已完整覆盖 "${req}" 章节内容。`,
        });
      }
    } else if (!req.patterns.some((re) => re.test(content))) {
      issues.push({
        level: 'warn',
        code: 'MISSING_SECTION',
        file: fileName,
        message: `产物 ${fileName} 缺少必需章节标识 "${req.label}"`,
        suggestion: `请核对是否已完整覆盖 "${req.label}" 章节内容。`,
      });
    }
  }

  if (!checkPlaceholders) return;

  const UNFILLED_LITERALS = [
    '(待探索填写)',
    '(明确本次不修改的边界)',
    '(记录真实运行通过的套件与用例数)',
    'Command: `...`',
    'Observed Output: `...`',
  ];
  for (const ph of UNFILLED_LITERALS) {
    if (content.includes(ph)) {
      issues.push({
        level: 'warn',
        code: 'UNFILLED_PLACEHOLDER',
        file: fileName,
        message: `产物 ${fileName} 中仍包含未填写的模板占位符 "${ph.trim()}"`,
        suggestion: '请完成真实工程分析或实测后替换所有模板占位符。',
      });
      return;
    }
  }

  // 仅匹配明确的未填模板骨架行，避免误伤正文中合法的省略号描述
  const TEMPLATE_STUB_PATTERNS: Array<{ re: RegExp; hint: string }> = [
    { re: /^-\s*\.\.\.\s*$/m, hint: '- ...' },
    {
      re: /^-\s*(?:\*\*[^*]+\*\*|入口、调用方、依赖|推荐轨道|理由|评估理由|待确认事项[^\n]*|已确认决定|待用户确认建议|选定方案|取舍理由|组件树[^\n]*|当前期[^\n]*|启动命令[^\n]*|本期结论[^\n]*|整体交付[^\n]*|验证限制[^\n]*|Pending decisions[^\n]*|Scope, actual commands[^\n]*|Phase result[^\n]*|Overall delivery[^\n]*|Component tree[^\n]*)\s*[:：]\s*\.\.\.\s*$/m,
      hint: ': ...',
    },
    { re: /^\|(?:\s*\.\.\.\s*\|)+$/m, hint: '| ... |' },
    { re: /\bGiven\s+\.\.\.\s+When\s+\.\.\.\s+Then\s+\.\.\./i, hint: 'Given ... When ... Then ...' },
    { re: /给定\s*\.\.\.\s*[，,]\s*当\s*\.\.\.\s*[，,]\s*则\s*\.\.\./, hint: '给定 ...，当 ...，则 ...' },
  ];
  for (const stub of TEMPLATE_STUB_PATTERNS) {
    if (stub.re.test(content)) {
      issues.push({
        level: 'warn',
        code: 'UNFILLED_PLACEHOLDER',
        file: fileName,
        message: `产物 ${fileName} 中仍包含未填写的模板占位符 "${stub.hint}"`,
        suggestion: '请按照当前阶段执行规程填写真实内容，替换所有模板默认占位符。',
      });
      return;
    }
  }
}

/**
 * 从文本中精确提取 `REQ-\d+` 需求编号（支持 `REQ-01`–`REQ-08` 显式区间展开，且绝不把 `REQ-010` 误判为 `REQ-01`）。
 * 当 `ignoreTemplateStubs = true` 时，自动跳过未填写的初始模板占位行。
 */
export function extractReqIds(
  text: string,
  ignoreTemplateStubs: boolean = false
): string[] {
  const source = ignoreTemplateStubs
    ? text
        .split(/\r?\n/)
        .filter(
          (line) =>
            !/\bGiven\s+\.\.\.\s+When\s+\.\.\.\s+Then\s+\.\.\./i.test(line) &&
            !/给定\s*\.\.\.\s*[，,]\s*当\s*\.\.\.\s*[，,]\s*则\s*\.\.\./.test(line)
        )
        .join('\n')
    : text;

  const ids = new Set<string>();
  const exactMatches = source.match(/\bREQ-\d+\b/g);
  if (exactMatches) {
    for (const m of exactMatches) ids.add(m);
  }
  const rangeRe = /\bREQ-(\d+)`?\s*(?:~|～|-|–|—|至|to)\s*`?REQ-(\d+)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = rangeRe.exec(source)) !== null) {
    const startRaw = match[1];
    const endRaw = match[2];
    const start = Number.parseInt(startRaw, 10);
    const end = Number.parseInt(endRaw, 10);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start && end - start <= 50) {
      const width = startRaw.length;
      for (let n = start; n <= end; n++) {
        ids.add(`REQ-${String(n).padStart(width, '0')}`);
      }
    }
  }
  return Array.from(ids);
}

/** 检查 Epic 模式下未在本期拆卡的需求是否在 `03-tasks.md` 显式延期至 `> activePhase` 的未来分期 */
function isDeferredToLaterPhase(
  tasksIndexContent: string,
  reqId: string,
  activePhase: number
): boolean {
  const escaped = reqId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reqTokenRe = new RegExp(`\\b${escaped}\\b`);
  const deferRe =
    /(?:DEFERRED\s*:\s*Phase\s*(\d+)|(?:延期|延后|待)\s*[:：]?\s*(?:Phase\s*|第\s*)(\d+)\s*期?)/gi;

  for (const line of tasksIndexContent.split(/\r?\n/)) {
    if (!reqTokenRe.test(line)) continue;
    deferRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    let sawDefer = false;
    let allFuture = true;
    while ((m = deferRe.exec(line)) !== null) {
      sawDefer = true;
      const targetPhase = Number.parseInt(m[1] ?? m[2], 10);
      if (!Number.isFinite(targetPhase) || targetPhase <= activePhase) {
        allFuture = false;
      }
    }
    if (sawDefer && allFuture) return true;
  }
  return false;
}

/**
 * 校验 `01-explore-and-req.md` 中定义的所有真实 `REQ-*` 是否均已被实际任务卡 `tasks/T*.md` 覆盖（或合法延期）。
 */
export function checkRtmCoverage(
  changeDir: string,
  state: ChangeState,
  issues: CheckIssue[],
  ignoreTemplateStubs: boolean = false
): void {
  const reqFilePath = join(changeDir, '01-explore-and-req.md');
  if (!existsSync(reqFilePath)) return;

  const definedReqs = extractReqIds(readFileSync(reqFilePath, 'utf8'), ignoreTemplateStubs);
  if (definedReqs.length === 0) return;

  const coveredByCards = new Set<string>();
  for (const t of state.tasks) {
    const cardPath = join(changeDir, t.file);
    if (existsSync(cardPath)) {
      for (const reqId of extractReqIds(readFileSync(cardPath, 'utf8'))) {
        coveredByCards.add(reqId);
      }
    }
  }

  const tasksIndexPath = join(changeDir, '03-tasks.md');
  const tasksIndexContent = existsSync(tasksIndexPath)
    ? readFileSync(tasksIndexPath, 'utf8')
    : '';

  const uncoveredReqs = definedReqs.filter((reqId) => {
    if (coveredByCards.has(reqId)) return false;
    if (
      state.track === 'epic' &&
      isDeferredToLaterPhase(tasksIndexContent, reqId, state.activePhase)
    ) {
      return false;
    }
    return true;
  });

  if (uncoveredReqs.length > 0) {
    issues.push({
      level: 'warn',
      code: 'UNCOVERED_REQUIREMENT',
      file: '03-tasks.md',
      message: `检测到 01-explore-and-req.md 中的需求编号未被任何实际任务卡认领（或未合法延期至后续期）：${uncoveredReqs.join(', ')}`,
      suggestion: `请确保每项需求 (${uncoveredReqs.join(', ')}) 都至少被一张实际任务卡 (tasks/T*.md) 覆盖；若为 Epic 分期延后实现，请在 03-tasks.md 中明确标记 DEFERRED: Phase N（N > ${state.activePhase}）。`,
    });
  }
}

/** 判断路径是否属于测试文件 */
function isTestFilePath(relPath: string): boolean {
  return (
    /(?:^|\/)(?:__tests__|tests?|e2e|cypress|playwright)(?:\/|$)/i.test(relPath) ||
    /\.(?:test|spec)\.[a-z0-9]+$/i.test(relPath) ||
    /(?:^|\/)(?:test_[^/]+\.py|[^/]+_test\.(?:py|go)|[^/]+(?:Test|Tests|IT)\.(?:java|kt))$/.test(
      relPath
    )
  );
}

/** 判断路径是否属于工程配置/迁移/文档类非核心源码文件 */
function isConfigOrAssetPath(relPath: string): boolean {
  return (
    /(?:^|\/)(?:migrations?|prisma|docs?|scripts?)(?:\/|$)/i.test(relPath) ||
    /\.(?:json|ya?ml|toml|lock|sql|md|svg|png|css|scss|less|env|example)$/i.test(relPath) ||
    /(?:^|\/)\.[^/]+$/.test(relPath) ||
    /\.config\.[a-z0-9]+$/i.test(relPath)
  );
}

/**
 * 在 `decompose` 阶段评估任务卡颗粒度与跨端耦合风险（仅在 `standard` / `epic` 轨道生效）。
 * - 拦截全仓通配符（`*` / `**` / `.`）；
 * - 提醒单卡核心源码文件过多（>8 个显式源码文件）或单卡同时横跨后端服务与前端页面两套子系统。
 */
function checkTaskScopeGranularity(state: ChangeState, issues: CheckIssue[]): void {
  if (state.track === 'fast') return;

  for (const task of state.tasks) {
    if (task.status === 'done' || task.status === 'skipped') continue;

    const hasRootWildcard = task.writeScope.some(
      (s) => s === '*' || s === '**' || s === '.'
    );
    if (hasRootWildcard) {
      issues.push({
        level: 'warn',
        code: 'BROAD_TASK_SCOPE',
        file: task.file,
        message: `任务卡 [${task.id}] 的 writeScope 使用了全仓通配符 (${task.writeScope.join(', ')})，会导致越界雷达失效。`,
        suggestion: '请将 writeScope 精确收敛到本卡实际修改的文件或子模块目录。',
      });
      continue;
    }

    const sourceFiles = task.writeScope.filter(
      (s) => !s.endsWith('/') && !s.includes('*') && !isTestFilePath(s) && !isConfigOrAssetPath(s)
    );

    if (sourceFiles.length > 8) {
      issues.push({
        level: 'warn',
        code: 'BROAD_TASK_SCOPE',
        file: task.file,
        message: `任务卡 [${task.id}] 包含 ${sourceFiles.length} 个业务源码文件，超出推荐的单卡上下文颗粒度上限。`,
        suggestion: '建议按“数据契约/底座 -> 业务服务 -> 接口/界面组装”拆分为两张独立可验证的原子卡。',
      });
    }

    const touchesBackend = sourceFiles.some((s) =>
      /(?:^|\/)(?:api|server|backend)(?:\/|$)/i.test(s)
    );
    const touchesFrontend = sourceFiles.some(
      (s) =>
        /(?:^|\/)(?:web|client|frontend|ui)(?:\/|$)/i.test(s) ||
        /\.(?:vue|svelte|jsx|tsx)$/i.test(s)
    );
    if (touchesBackend && touchesFrontend) {
      issues.push({
        level: 'warn',
        code: 'BROAD_TASK_SCOPE',
        file: task.file,
        message: `任务卡 [${task.id}] 同时包含后端与前端源码路径，跨端耦合容易引发单卡膨胀与联调返工。`,
        suggestion: '建议拆分为“后端接口与测试卡”和“前端页面接入卡”分步闭环。',
      });
    }
  }
}

/**
 * 线性词法清洗器：将源码中的行注释（`//`、`#`）、块注释（`/* ... * /`）及字符串字面量内部字符替换为空格。
 * 为什么必须先做词法清洗？
 * 否则测试断言里包含字符串 `'.skip'`（如检查文档关键字 `requiredKeywords: ['.skip']`）会被正则误判为跳过测试！
 */
export function stripCommentsAndStrings(code: string, ext: string): string {
  const isHashCommentLang = ext === '.py' || ext === '.rb' || ext === '.sh';
  let out = '';
  let i = 0;
  const len = code.length;

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    // C 系单行注释 `// ...`
    if (!isHashCommentLang && ch === '/' && next === '/') {
      while (i < len && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // C 系多行块注释 `/* ... */`
    if (!isHashCommentLang && ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        out += code[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Python 三引号多行字符串 `"""..."""` 或 `'''...'''`
    if (
      isHashCommentLang &&
      ((ch === '"' && next === '"' && code[i + 2] === '"') ||
        (ch === "'" && next === "'" && code[i + 2] === "'"))
    ) {
      const quote = ch;
      out += `${quote}${quote}${quote}`;
      i += 3;
      while (
        i < len &&
        !(code[i] === quote && code[i + 1] === quote && code[i + 2] === quote)
      ) {
        out += code[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len) {
        out += `${quote}${quote}${quote}`;
        i += 3;
      }
      continue;
    }

    // Python / Shell `# ...` 行注释（注意保留 Rust `#[ignore]` 属性宏不剥离！）
    if (isHashCommentLang && ch === '#') {
      while (i < len && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // 单引号、双引号或模板反引号字符串字面量
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += quote;
      i++;
      while (i < len && code[i] !== quote) {
        if (code[i] === '\\' && i + 1 < len) {
          out += '  ';
          i += 2;
          continue;
        }
        if (quote !== '`' && code[i] === '\n') {
          break;
        }
        out += code[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len && code[i] === quote) {
        out += quote;
        i++;
      }
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * 多语言测试真实性静态扫描器：精准拦截 `.only` 聚焦漏测、空测试体、`.skip/.todo` 逃避测试及零断言假测试。
 */
export function scanTaskTestAuthenticity(
  projectRoot: string,
  activeTask: TaskStateItem,
  modifiedFiles: string[],
  issues: CheckIssue[]
): void {
  const candidates = new Set<string>();

  // 仅检查当前卡明确指向的测试文件及本次实际修改的本卡测试文件，绝不牵连无关历史测试目录
  for (const s of activeTask.writeScope) {
    const norm = normalizeRelPath(s);
    if (!norm.endsWith('/') && !norm.includes('*') && isTestFilePath(norm)) {
      candidates.add(norm);
    }
  }
  for (const mod of modifiedFiles) {
    const norm = normalizeRelPath(mod);
    if (
      isTestFilePath(norm) &&
      activeTask.writeScope.some((s) => matchesWriteScope(norm, s))
    ) {
      candidates.add(norm);
    }
  }

  for (const relFile of candidates) {
    const absFile = join(projectRoot, relFile);
    if (!existsSync(absFile)) continue;
    try {
      if (!statSync(absFile).isFile()) continue;
    } catch {
      continue;
    }

    // 编译期类型断言文件（如 `*.types.ts` / `*.test-d.ts`）使用 `@ts-expect-error` 注释测试类型，跳过运行时断言扫描
    if (/\.(?:types|test-d)\.ts$/i.test(relFile)) continue;

    const rawCode = readFileSync(absFile, 'utf8');
    const ext = extname(relFile).toLowerCase();
    const clean = stripCommentsAndStrings(rawCode, ext);

    // 1. 聚焦测试泄漏（`.only` 会导致其余用例全部被静默跳过却返回 exit 0，属高危错误）
    if (
      /\b(?:it|test|describe|suite|context)\s*\.\s*only\s*\(/.test(clean) ||
      /\b(?:fit|ftest|fdescribe)\s*\(/.test(clean)
    ) {
      issues.push({
        level: 'error',
        code: 'FAKE_OR_SKIPPED_TEST',
        file: relFile,
        message: `测试文件 ${relFile} 残留了聚焦执行标记 (.only / fit / fdescribe)，会导致其他测试被静默跳过。`,
        suggestion: '请移除 `.only` 并确保整个测试文件全部用例真实运行通过。',
      });
    }

    // 2. 空测试函数体（如 `it("...", () => {})` 或 Python `def test_x(): pass`）
    const hasEmptyJsTest =
      /\b(?:it|test)\s*\([^,]+,\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>\s*\{\s*\}\s*\)/.test(
        clean
      ) ||
      /\b(?:it|test)\s*\([^,]+,\s*(?:async\s+)?function\s*\([^)]*\)\s*\{\s*\}\s*\)/.test(clean);
    const hasEmptyPyTest =
      ext === '.py' &&
      /^\s*def\s+test_[a-zA-Z0-9_]+\s*\([^)]*\)\s*:\s*\n\s*(?:pass|\.\.\.)\s*(?:\n|$)/m.test(
        clean
      );
    if (hasEmptyJsTest || hasEmptyPyTest) {
      issues.push({
        level: 'error',
        code: 'FAKE_OR_SKIPPED_TEST',
        file: relFile,
        message: `测试文件 ${relFile} 存在空测试函数体（无任何执行与断言逻辑）。`,
        suggestion: '请针对设计契约编写真实的调用与业务字段断言，严禁空壳测试糊弄过关。',
      });
    }

    // 3. 无条件跳过测试（锚定测试运行器对象，避免误伤业务分页 `query.skip(10)`）
    const hasSkippedTest =
      /\b(?:it|test|describe|suite|context)\s*\.\s*(?:skip|todo)\s*\(/.test(clean) ||
      /\b(?:xit|xtest|xdescribe)\s*\(/.test(clean) ||
      (ext === '.py' && /@(?:pytest\.mark\.skip|unittest\.skip)\b/.test(clean)) ||
      ((ext === '.java' || ext === '.kt') && /@(?:Disabled|Ignore)\b/.test(clean)) ||
      (ext === '.rs' && /#\[\s*ignore\b/.test(clean));

    if (hasSkippedTest) {
      issues.push({
        level: 'warn',
        code: 'FAKE_OR_SKIPPED_TEST',
        file: relFile,
        message: `测试文件 ${relFile} 包含被跳过的测试用例 (.skip / .todo / @Disabled)。`,
        suggestion: '请修复代码使所有相关用例真实通过，禁止通过跳过报错用例凑绿灯。',
      });
    }

    // 4. 多语言零断言信号检测（兼容 JS/TS、Python、Go 标准库 t.Errorf/Fatalf、Java、Rust）
    let hasAssertion = true;
    if (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.jsx' || ext === '.mjs') {
      hasAssertion = /\b(?:assert|expect|expectTypeOf|should|verify)\b|\.expect\s*\(/.test(clean);
    } else if (ext === '.py') {
      hasAssertion =
        /\bassert\s+|\bpytest\.(?:raises|warns|approx)\b|\bself\.assert[A-Z]\w*\s*\(/.test(clean);
    } else if (ext === '.go') {
      hasAssertion =
        /\bt\.(?:Error|Errorf|Fatal|Fatalf|Fail|FailNow)\s*\(|\b(?:assert|require)\.[A-Z]\w*\s*\(/.test(
          clean
        );
    } else if (ext === '.java' || ext === '.kt') {
      hasAssertion = /\b(?:assert\w+|verify|assertThat)\s*\(|\.andExpect\s*\(/.test(clean);
    } else if (ext === '.rs') {
      hasAssertion = /\b(?:assert|assert_eq|assert_ne|debug_assert)!\s*\(|#\[\s*should_panic\b/.test(
        clean
      );
    }

    if (!hasAssertion && clean.trim().length > 0) {
      issues.push({
        level: 'warn',
        code: 'FAKE_OR_SKIPPED_TEST',
        file: relFile,
        message: `测试文件 ${relFile} 未检测到任何标准断言语句（疑似无断言裸调用测试）。`,
        suggestion: '请确认测试对返回值具体字段、状态码或副作用进行了明确断言。',
      });
    }
  }
}
