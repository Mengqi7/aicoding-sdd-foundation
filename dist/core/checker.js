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

import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  isExemptSystemFile,
  isValidChangeState,
  matchesWriteScope,
  normalizeRelPath,
  SddCliError,
                   
                  
                   
                     
} from './schema.js';
import { getSddLocalDir } from './rootResolver.js';
import { writeTextFileAtomic } from './fileView.js';
import { filterTrueTaskDeltaFiles } from './sandbox.js';
import {
  buildVerificationReceipt,
  checkVerifyCmdAuthenticity,
  isTestFilePath,
  scanLexicalCode,
  scanSingleTestFile,
  verifyLatestOwnerReceipts,
} from './testGuard.js';
import { syncTasksMarkdownAndState } from './taskTracker.js';
import { detectParallelChangeConflicts, validateSpecsAndChanges } from './specs.js';
import { scanAndSyncTaskCards } from './frontmatter.js';
import { inspectDigestWaterline } from './digest.js';
import {
  detectNonGitModifiedFiles,
  verifyLockedTaskFileIntegrity,
} from './snapshots.js';
import {
  getChangeDir,
  getConfigPath,
  getDigestPath,
  readChangeState,
  readProjectConfig,
  writeChangeState,
} from './workspace.js';
export { isExemptSystemFile, matchesWriteScope };

/**
 * 解析 `git status --porcelain` 输出为归一化的项目内相对路径数组。
 * - 重命名/复制行（如 `R  src/old.ts -> src/new.ts`）会同时提取源路径与目标路径，防止借重命名删除越界文件；
 * - 若当前项目位于 Git 仓库子目录（`repoSubdirPrefix` 非空），自动剥离父级目录前缀。
 */
export function parseGitPorcelainPaths(
  porcelainOutput        ,
  repoSubdirPrefix         = ''
)           {
  const result = new Set        ();
  const prefixNorm = repoSubdirPrefix ? normalizeRelPath(repoSubdirPrefix) : '';
  const lines = porcelainOutput.split(/\r?\n/);

  const addCandidate = (rawPath        )       => {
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
export function inspectGitModifiedFiles(projectRoot        )   
                     
                  
  {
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
export function getGitModifiedFiles(projectRoot        )           {
  return inspectGitModifiedFiles(projectRoot).files;
}

                                  
                    
                      
                                         
                               
 

/**
 * 执行阶段产物完整性软检核、RTM 覆盖率核验、文件快照防越界雷达与测试真实性扫描（`sdd check`）。
 */
export function runSoftCheck(
  projectRoot        ,
  options                  = {}
)                                           {
  const state = readChangeState(projectRoot, options.changeId);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const issues               = [];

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
      for (const task of state.tasks) {
        checkVerifyCmdAuthenticity(task, issues);
      }
      const boxSync = syncTasksMarkdownAndState(
        join(changeDir, '03-tasks.md'),
        '03-tasks.md',
        state.tasks
      );
      if (boxSync.unverifiedTickedTaskIds.length > 0) {
        issues.push({
          level: 'warn',
          code: 'UNVERIFIED_CHECKBOX_TICK',
          file: '03-tasks.md',
          message: `检测到 03-tasks.md 中手工勾选了尚未通过验证锁卡的任务：${boxSync.unverifiedTickedTaskIds.join(', ')}。`,
          suggestion: '手工修改 [x] 不会执行 verifyCmd 与文件快照锁定，请运行 `sdd done --run-verify` 完成正式打卡。',
        });
      }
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
  let modifiedFiles           = [];
  if (options.mockModifiedFiles !== undefined) {
    modifiedFiles = options.mockModifiedFiles
      .map(normalizeRelPath)
      .filter((p) => !isExemptSystemFile(p));
  } else {
    const gitState = inspectGitModifiedFiles(projectRoot);
    gitAvailable = gitState.available;
    modifiedFiles = gitState.files;
  }

  const outOfScopeFiles           = [];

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
      checkVerifyCmdAuthenticity(activeTask, issues);

      // 计算本卡真增量改动集 Δ(T_i)：自动豁免开工前已存在且哈希未变的无关存量脏文件！
      const effectiveModifiedFiles =
        options.mockModifiedFiles !== undefined
          ? modifiedFiles
          : filterTrueTaskDeltaFiles(
              projectRoot,
              state.changeId,
              activeTask,
              modifiedFiles,
              gitAvailable
            ).deltaFiles;

      const doneScopes           = [];
      for (const t of state.tasks) {
        if (t.status === 'done') {
          doneScopes.push(...t.writeScope);
        }
      }

      const tamperedDetails           = [];

      for (const modFile of effectiveModifiedFiles) {
        const inActiveScope = activeTask.writeScope.some((scope) =>
          matchesWriteScope(modFile, scope)
        );
        if (inActiveScope) continue;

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
            '请确认：(A) 若该修改确属本卡必要范围，请将其路径补充至当前任务卡 Frontmatter 的 writeScope 中；(B) 若属顺手误改或误动前序卡文件，请立即运行 `sdd revert-card` 或手动回滚。',
        });
      }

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
        scanTaskTestAuthenticity(projectRoot, activeTask, effectiveModifiedFiles, issues);
      }

      if (options.runVerify && activeTask.verifyCmd) {
        const startMs = Date.now();
        const verifyRes = spawnSync(activeTask.verifyCmd, {
          cwd: projectRoot,
          shell: true,
          encoding: 'utf8',
          timeout: 120_000,
          maxBuffer: 16 * 1024 * 1024,
        });
        const durationMs = Date.now() - startMs;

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
          const nowIso = new Date().toISOString();
          activeTask.verifiedAt = nowIso;
          activeTask.verifyReceipt = buildVerificationReceipt(
            projectRoot,
            activeTask,
            effectiveModifiedFiles,
            durationMs,
            nowIso
          );
          writeChangeState(projectRoot, state);
        }
      }

      if (options.mockModifiedFiles === undefined) {
        const boxSync = syncTasksMarkdownAndState(
          join(changeDir, '03-tasks.md'),
          '03-tasks.md',
          state.tasks
        );
        if (boxSync.unverifiedTickedTaskIds.length > 0) {
          issues.push({
            level: 'warn',
            code: 'UNVERIFIED_CHECKBOX_TICK',
            file: '03-tasks.md',
            message: `检测到 03-tasks.md 中存在未经过正式验证打卡的 [x] 勾选任务：${boxSync.unverifiedTickedTaskIds.join(', ')}。`,
            suggestion: '请运行 `sdd done --run-verify` 执行真实测试与快照锁定。',
          });
        }
      }
    }

    if (options.mockModifiedFiles === undefined) {
      verifyLatestOwnerReceipts(projectRoot, state, issues, 'warn');
    }
  } else if (state.stage === 'verify' && options.mockModifiedFiles === undefined) {
    verifyLatestOwnerReceipts(projectRoot, state, issues, 'warn');
  }

  // 多活跃变更并行范围/规格冲突内联预警
  if (options.mockModifiedFiles === undefined && state.stage !== 'archived') {
    for (const conflict of detectParallelChangeConflicts(projectRoot, state.changeId)) {
      issues.push({
        level: 'warn',
        code: 'PARALLEL_CHANGE_CONFLICT',
        message: conflict.detail,
        suggestion: '建议协调两变更合并先后顺序，或通过 `/sdd-update` 错开重叠边界。',
      });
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
  const report              = {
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

                                                                         

/**
 * 检查阶段 Markdown 产物是否存在、非空、章节齐全且已替换初始模板占位符。
 */
function checkMarkdownArtifact(
  changeDir        ,
  fileName        ,
  requiredSections                      ,
  issues              ,
  checkPlaceholders          = true
)       {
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
  const TEMPLATE_STUB_PATTERNS                                      = [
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
  text        ,
  ignoreTemplateStubs          = false
)           {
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

  const ids = new Set        ();
  const exactMatches = source.match(/\bREQ-\d+\b/g);
  if (exactMatches) {
    for (const m of exactMatches) ids.add(m);
  }
  const rangeRe = /\bREQ-(\d+)`?\s*(?:~|～|-|–|—|至|to)\s*`?REQ-(\d+)\b/gi;
  let match                        ;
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
  tasksIndexContent        ,
  reqId        ,
  activePhase        
)          {
  const escaped = reqId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reqTokenRe = new RegExp(`\\b${escaped}\\b`);
  const deferRe =
    /(?:DEFERRED\s*:\s*Phase\s*(\d+)|(?:延期|延后|待)\s*[:：]?\s*(?:Phase\s*|第\s*)(\d+)\s*期?)/gi;

  for (const line of tasksIndexContent.split(/\r?\n/)) {
    if (!reqTokenRe.test(line)) continue;
    deferRe.lastIndex = 0;
    let m                        ;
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
  changeDir        ,
  state             ,
  issues              ,
  ignoreTemplateStubs          = false
)       {
  const reqFilePath = join(changeDir, '01-explore-and-req.md');
  if (!existsSync(reqFilePath)) return;

  const definedReqs = extractReqIds(readFileSync(reqFilePath, 'utf8'), ignoreTemplateStubs);
  if (definedReqs.length === 0) return;

  const coveredByCards = new Set        ();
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

/** 判断路径是否属于工程配置/迁移/文档类非核心源码文件 */
function isConfigOrAssetPath(relPath        )          {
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
function checkTaskScopeGranularity(state             , issues              )       {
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
export function stripCommentsAndStrings(code        , ext        )         {
  return scanLexicalCode(code, ext, { preserveStrings: false });
}

/**
 * 多语言测试真实性静态扫描器：委托 `testGuard.ts` 执行 `.only`、空测试体、恒真伪断言、`.skip`、零断言及空 `catch` 扫描。
 */
export function scanTaskTestAuthenticity(
  projectRoot        ,
  activeTask               ,
  modifiedFiles          ,
  issues              
)       {
  const candidates = new Set        ();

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
    scanSingleTestFile(projectRoot, relFile, issues, activeTask.writeScope);
  }
}

/** 净室独立验收数据包输出结构（`sdd check --packet`） */
                                              
           
                   
                     
                        
                     
                            
                     
                           
 

/**
 * 生成有界（`<=32 KiB`）的净室双盲验收数据包 `.sdd/.local/verify-packet-<changeId>.md`（闭环 `ISS-006` / `CAP-010`）：
 * - 仅包含原始量化需求 `[REQ-*]`、增量规格 `specs/`、`02-design.md §1` 架构红线、`git diff --stat` 与有界代码差异、
 *   各卡实测回执账本及反假测静态扫描事实；
 * - **完全剥离开发者 Agent 在会话中的自我辩解**，供独立只读 `sdd-judge` 子代理或新窗口盲审！
 */
export function generateCleanRoomVerifyPacket(
  projectRoot        ,
  options                                          = {}
)                              {
  const state = readChangeState(projectRoot, options.changeId);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const soft = runSoftCheck(projectRoot, { changeId: state.changeId });

  const reqPath = join(changeDir, '01-explore-and-req.md');
  const reqText = existsSync(reqPath) ? readFileSync(reqPath, 'utf8') : '_(missing 01-explore-and-req.md)_';
  const reqLines = reqText
    .split(/\r?\n/)
    .filter((l) => /REQ-\d+|##\s*(?:Part\s*2|第\s*2\s*部分)|###\s*2\.[123]/i.test(l))
    .join('\n')
    .slice(0, 5000);

  const designPath = join(changeDir, '02-design.md');
  let designRedlines = '_(no 02-design.md)_';
  if (existsSync(designPath)) {
    const dNorm = readFileSync(designPath, 'utf8').replace(/\r\n/g, '\n');
    const sec1 = dNorm.match(/^##\s*1\.[\s\S]*?(?=^##\s*2\.|$)/m);
    designRedlines = (sec1 ? sec1[0] : dNorm).slice(0, 4000);
  }

  // 提取 git diff --stat 与有界核心代码 diff（排除 .sdd/** 与锁文件，严格限制在 16KB 以内）
  const diffArgs = options.baseRef
    ? ['-c', 'core.quotePath=false', 'diff', `${options.baseRef}...HEAD`, '--', '.', ':!.sdd', ':!package-lock.json', ':!pnpm-lock.yaml']
    : ['-c', 'core.quotePath=false', 'diff', 'HEAD', '--', '.', ':!.sdd', ':!package-lock.json', ':!pnpm-lock.yaml'];
  const statRes = spawnSync('git', [...diffArgs.slice(0, 4), '--stat', ...diffArgs.slice(4)], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const patchRes = spawnSync('git', diffArgs, {
    cwd: projectRoot,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });

  const diffStat =
    statRes.status === 0 && (statRes.stdout ?? '').trim()
      ? statRes.stdout.trim().slice(0, 3000)
      : soft.report.modifiedFiles.join('\n') || '(working tree clean against HEAD; pass --base <branch> for committed PR diff)';
  const rawPatch = patchRes.status === 0 ? (patchRes.stdout ?? '').trim() : '';
  const boundedPatch =
    rawPatch.length > 14000
      ? `${rawPatch.slice(0, 14000)}\n... [TRUNCATED AT 14KB TO RESPECT CLEAN-ROOM CONTEXT BUDGET — inspect remaining files directly on disk]`
      : rawPatch || '(no uncommitted diff against HEAD)';

  const receiptRows = state.tasks.map((t) => {
    const rc = t.verifyReceipt
      ? `verifiedAt=${t.verifyReceipt.verifiedAt} (${t.verifyReceipt.durationMs}ms, ${Object.keys(t.verifyReceipt.normalizedFileHashes).length} files hashed)`
      : t.verifiedAt
        ? `verifiedAt=${t.verifiedAt}`
        : 'UNVERIFIED';
    return `- [${t.status === 'done' ? 'x' : ' '}] **${t.id}** (${t.title}) | scope: \`${t.writeScope.join(', ')}\` | cmd: \`${t.verifyCmd}\` | receipt: ${rc}`;
  });

  const issueLines =
    soft.report.issues.length > 0
      ? soft.report.issues.map((i) => `- [${i.level.toUpperCase()}] \`${i.code}\`: ${i.message}`).join('\n')
      : '- No static check warnings or errors.';

  const packetMarkdown = `# SDD Clean-Room Blind Verification Packet: ${state.changeId}

> **ROLE**: Independent Clean-Room Verifier (\`sdd-judge\`). You did NOT author this code.
> **MANDATE**: Verify every \`[REQ-*]\` requirement against actual disk code and live command execution. Never trust task titles alone.

## 1. Requirements & Acceptance Scenarios (\`01-explore-and-req.md\`)
${reqLines || reqText.slice(0, 3000)}

## 2. Global Architecture Invariants (\`02-design.md §1\`)
${designRedlines}

## 3. Task Execution & Verification Receipts Ledger
${receiptRows.join('\n') || '_(no task cards)_'}

## 4. Deterministic Static Guard Findings (\`sdd check\`)
${issueLines}

## 5. Changed Files Summary (\`git diff --stat\`)
\`\`\`text
${diffStat}
\`\`\`

## 6. Bounded Code Diff Excerpt
\`\`\`diff
${boundedPatch}
\`\`\`
`.slice(0, 32768);

  const localDir = getSddLocalDir(projectRoot);
  mkdirSync(localDir, { recursive: true });
  const packetRelPath = `.sdd/.local/verify-packet-${state.changeId}.md`;
  const packetPath = join(projectRoot, packetRelPath);
  writeTextFileAtomic(packetPath, packetMarkdown);

  return {
    ok: true,
    changeId: state.changeId,
    packetPath,
    packetRelPath,
    byteLength: Buffer.byteLength(packetMarkdown, 'utf8'),
    filesChangedCount: soft.report.modifiedFiles.length,
    issueCount: soft.report.issues.length,
    judgeInstruction: `Dispatch a fresh read-only subagent (\`sdd-judge\`) to audit "${packetRelPath}", run live sandbox probes, and write ".sdd/changes/${state.changeId}/04-verify-report.md".`,
  };
}

/** CI 零信任门禁报告结构（`sdd check --ci`） */
                               
              
                   
                         
                                  
                            
                            
                             
                           
                       
                          
 

function resolveCiBaseRef(projectRoot        , explicitBase         )                {
  const candidates = [
    explicitBase?.trim(),
    process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : undefined,
    process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME
      ? `origin/${process.env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME}`
      : undefined,
    'origin/main',
    'origin/master',
    'main',
    'master',
    'HEAD~1',
  ].filter((c)              => Boolean(c));

  for (const ref of candidates) {
    const mb = spawnSync('git', ['merge-base', ref, 'HEAD'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (mb.status === 0 && (mb.stdout ?? '').trim()) {
      return (mb.stdout ?? '').trim();
    }
  }
  if (explicitBase) {
    throw new SddCliError(
      'INVALID_CI_BASE_REF',
      `Cannot compute git merge-base between "${explicitBase}" and HEAD.`,
      { target: explicitBase, fix: 'git fetch origin main --depth=50' }
    );
  }
  return null;
}

/**
 * 专为 GitHub Actions / GitLab CI / Jenkins 设计的零信任流水线硬门禁（`sdd check --ci [--base <ref>]`）：
 * - 彻底修复复用 `git status --porcelain` 在干净 CI 检出目录恒为空数组导致 100% 虚绿放行的致命漏洞！
 * - 强制基于 `git diff --name-only <merge-base>...HEAD`（叠加未提交工作树改动）核验：
 *   1. 所有改动源码是否 100% 落在已完成任务卡声明的 `writeScope` 并集之内（抓获绕过 SDD 的私自提交）；
 *   2. 需求 `REQ-*` 100% 被已完成任务卡闭合覆盖；
 *   3. 增量规格与活体规格通过严格语义校验（`validateSpecsAndChanges --strict`）；
 *   4. 所有变更涉及的测试文件无 `.only`、空壳或恒真伪断言；
 *   5. 真实执行项目测试命令（除非显式 `--skip-tests`）。
 */
export function runCiGateCheck(
  projectRoot        ,
  options   
                      
                     
                     
                        
    = {}
)                                            {
  // 支持 PR 在推送 CI 前已运行过 `sdd archive` 的场景：若活动变更不存在，自动在 `.sdd/changes/archive/` 中定位目标归档变更！
  let state             ;
  let changeDir        ;
  let isArchivedChange = false;
  try {
    state = readChangeState(projectRoot, options.changeId);
    changeDir = getChangeDir(projectRoot, state.changeId);
  } catch (err) {
    const archiveRoot = join(projectRoot, '.sdd', 'changes', 'archive');
    if (!existsSync(archiveRoot)) throw err;
    const archivedDirs = readdirSync(archiveRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => b.localeCompare(a));
    const matchedDir = options.changeId
      ? archivedDirs.find((d) => d === options.changeId || d.endsWith(`-${options.changeId}`))
      : archivedDirs[0];
    if (!matchedDir) throw err;
    const candDir = join(archiveRoot, matchedDir);
    const candStatePath = join(candDir, 'state.json');
    if (!existsSync(candStatePath)) throw err;
    const raw = JSON.parse(readFileSync(candStatePath, 'utf8'));
    if (!isValidChangeState(raw)) throw err;
    state = raw;
    changeDir = candDir;
    isArchivedChange = true;
  }
  const issues               = [];

  const synced = scanAndSyncTaskCards(changeDir, state.tasks);
  if (synced.tasks.length > 0 && synced.errors.length === 0) {
    state.tasks = synced.tasks;
  }
  for (const err of synced.errors) {
    issues.push({
      level: 'error',
      code: 'INVALID_FRONTMATTER',
      file: err.file,
      message: err.message,
      suggestion: 'Fix invalid task card YAML frontmatter.',
    });
  }

  // 1. 计算提交区间 <merge-base>...HEAD + 工作树脏文件的完整改动集合
  const resolvedBase = resolveCiBaseRef(projectRoot, options.baseRef);
  const changedSet = new Set        (inspectGitModifiedFiles(projectRoot).files);

  if (resolvedBase) {
    const prefixRes = spawnSync('git', ['-c', 'core.quotePath=false', 'rev-parse', '--show-prefix'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const prefix = prefixRes.status === 0 ? normalizeRelPath(prefixRes.stdout ?? '') : '';
    const diffRes = spawnSync(
      'git',
      ['-c', 'core.quotePath=false', 'diff', '--name-only', `${resolvedBase}...HEAD`, '--', '.'],
      { cwd: projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    if (diffRes.status === 0) {
      for (const raw of (diffRes.stdout ?? '').split(/\r?\n/)) {
        let norm = normalizeRelPath(raw);
        if (!norm) continue;
        if (prefix) {
          const p = prefix.endsWith('/') ? prefix : `${prefix}/`;
          if (norm.startsWith(p)) norm = norm.slice(p.length);
        }
        if (norm && !isExemptSystemFile(norm)) {
          changedSet.add(norm);
        }
      }
    }
  }

  const committedChangedFiles = Array.from(changedSet).sort();
  const allowedUnionScopes = state.tasks
    .filter((t) => t.status === 'done' || (state.stage === 'implement' && t.id === state.activeTaskId))
    .flatMap((t) => t.writeScope);

  const outOfScopeFiles           = [];
  if (state.tasks.length > 0) {
    for (const file of committedChangedFiles) {
      if (!allowedUnionScopes.some((s) => matchesWriteScope(file, s))) {
        outOfScopeFiles.push(file);
      }
    }
  }
  if (outOfScopeFiles.length > 0) {
    issues.push({
      level: 'error',
      code: 'OUT_OF_SCOPE_EDIT',
      file: outOfScopeFiles.join(', '),
      message: `CI 门禁发现 ${outOfScopeFiles.length} 个未纳入已完成任务卡 writeScope 的越界提交文件：${outOfScopeFiles.join(', ')}`,
      suggestion: '请核实是否为计划外混入修改，或在对应任务卡补充契约范围。',
    });
  }

  // 2. 校验任务完成度与 RTM 覆盖率
  const incomplete = state.tasks.filter((t) => t.status !== 'done' && t.status !== 'skipped');
  if (incomplete.length > 0) {
    issues.push({
      level: 'error',
      code: 'EMPTY_TASKS',
      message: `尚有 ${incomplete.length} 张任务卡未完成打卡 (${incomplete.map((t) => t.id).join(', ')})。`,
      suggestion: '合并前须完成所有计划内任务卡并通过实测。',
    });
  }
  checkRtmCoverage(changeDir, state, issues, true);

  // 3. 扫描本次 PR 触碰的全部测试文件真实性（无论当前处于哪个阶段）
  const allTaskScopes = state.tasks.flatMap((t) => t.writeScope);
  for (const file of committedChangedFiles) {
    if (isTestFilePath(file)) {
      scanSingleTestFile(projectRoot, file, issues, allTaskScopes);
    }
  }
  for (const t of state.tasks) {
    checkVerifyCmdAuthenticity(t, issues);
  }
  verifyLatestOwnerReceipts(projectRoot, state, issues, 'warn');

  // 4. 增量规格与活体规格严格语义校验
  const specVal = validateSpecsAndChanges(projectRoot, {
    ...(isArchivedChange ? { all: true } : { target: state.changeId }),
    strict: options.strict ?? true,
  });
  if (!specVal.ok) {
    for (const item of specVal.items) {
      for (const spIssue of item.issues) {
        if (spIssue.level === 'ERROR' || (options.strict && spIssue.level === 'WARNING')) {
          issues.push({
            level: 'error',
            code: 'MISSING_SECTION',
            file: spIssue.path,
            message: `[Spec Validate] ${spIssue.message}`,
            suggestion: 'Run `sdd validate --strict` and fix delta spec requirement/scenario blocks.',
          });
        }
      }
    }
  }

  // 5. 执行真实测试命令（不信任本地静态回执 JSON 代替 CI 真跑测试！）
  let testSuiteExecuted = false;
  let testSuitePassed = true;
  if (!options.skipTests && existsSync(getConfigPath(projectRoot))) {
    const cfg = readProjectConfig(projectRoot);
    const testCmd = cfg.commands?.test?.trim();
    if (testCmd) {
      testSuiteExecuted = true;
      const res = spawnSync(testCmd, {
        cwd: projectRoot,
        shell: true,
        encoding: 'utf8',
        timeout: 180_000,
        maxBuffer: 16 * 1024 * 1024,
      });
      if (res.error || res.status !== 0) {
        testSuitePassed = false;
        const tail = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim().split(/\r?\n/).slice(-20).join('\n');
        issues.push({
          level: 'error',
          code: 'VERIFY_CMD_FAILED',
          message: `CI 测试套件执行失败 (${testCmd}):\n${tail}`,
          suggestion: 'Fix failing tests before merging.',
        });
      }
    }
  }

  const blockingErrors = issues.filter(
    (i) => i.level === 'error' || (options.strict && i.level === 'warn')
  );
  const ok = blockingErrors.length === 0;

  const mdLines = [
    `## SDD Zero-Trust CI Gate: ${ok ? 'PASSED ✅' : 'BLOCKED ❌'} (\`${state.changeId}\`)`,
    `- **Stage**: \`${state.stage}\` | **Tasks**: ${state.tasks.filter((t) => t.status === 'done').length}/${state.tasks.length} done`,
    `- **Diff Base**: \`${resolvedBase ? resolvedBase.slice(0, 12) : 'working-tree'}\` (${committedChangedFiles.length} non-exempt files changed, ${outOfScopeFiles.length} out-of-scope)`,
    `- **Spec Validation**: ${specVal.ok ? 'OK' : 'FAILED'} | **Test Suite**: ${testSuiteExecuted ? (testSuitePassed ? 'PASSED' : 'FAILED') : 'SKIPPED'}`,
    ...(issues.length > 0
      ? ['', '### Findings', ...issues.map((i) => `- **[${i.level.toUpperCase()}] \`${i.code}\`**: ${i.message}`)]
      : []),
  ];

  const report               = {
    ok,
    changeId: state.changeId,
    baseRef: resolvedBase,
    committedChangedFiles,
    outOfScopeFiles,
    specValidationOk: specVal.ok,
    testSuiteExecuted,
    testSuitePassed,
    issues,
    markdownSummary: mdLines.join('\n'),
  };

  return { report, exitCode: ok ? 0 : 2 };
}
