/**
 * @file src/core/navigator.ts
 * @description SDD 守卫式宏观阶段与单卡微循环导航状态机（`sdd next` & `sdd advance`）。
 *
 * v2.0 核心架构升级：
 * 1. 智能按需加载与去重：
 *    - `design` 阶段自动识别纯后端/CLI 变更，免去无条件注入 7KB 前端 `sdd-design-ui` 的上下文浪费；
 *    - `implement (test)` 子步补齐设计契约上下文引用，消除新开会话写测试时的“契约致盲”；
 *    - 当 `activeSkillProtocol` 已内联注入时，行动指令不再诱导 AI 重复从磁盘 `read` 同一份 `SKILL.md`。
 * 2. 真·章节级契约切片接入（`slicer.ts`）：对 >8KB 的大型 `02-design.md` 自动计算当前任务卡精确行号选择器与置顶全局红线。
 * 3. 守卫式流转拦截与审计逃生阀（`--force --reason`）：
 *    - `decompose` 推进时自动校验任务卡与 `REQ-*` 覆盖率，拦截孤儿需求；
 *    - `implement (test)` 支持 `--run-verify` 一键实测并登记 `verifiedAt` 凭证；
 *    - `implement (review -> done)` 打卡前自动运行越界/篡改前序锁定卡片/假测试检核，违规硬拦截（Exit 2），
 *      通过后调用 `lockCompletedTaskSnapshot` 锁定本卡文件 `sha256` 基线；
 *    - 所有拦截均支持 `--force --reason "..."` 显式留痕放行（自动写入 `context-digest.md` 供人类终审），绝不死锁。
 * 4. 严谨的 `--back-to` 方向校验：禁止把 `--back-to` 当成向后跳步或跳往 `archived`，回退至 `implement` 时自动重新激活待办卡。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMBEDDED_STAGE_PROTOCOLS } from '../generated/assets.ts';
import {
  normalizeRelPath,
  SddCliError,
  VALID_STAGES,
  type ActionPacket,
  type ArtifactLanguage,
  type ChangeState,
  type CheckIssue,
  type StageName,
  type SubStepName,
  type TaskStateItem,
} from './schema.ts';
import { getLifecycleHooksForStage, resolveLifecycleHookActions } from './lifecycle.ts';
import {
  findRelatedLivingSpecs,
  formatAutoScopedDeadEnd,
  recallScopeMatchedDeadEnds,
} from './memory.ts';
import {
  captureTaskBaseline,
  revertTaskCardDelta,
  type RevertCardResult,
} from './sandbox.ts';
import { scanAndSyncTaskCards } from './frontmatter.ts';
import { getTaskProgress } from './digest.ts';
import { computeDesignContextSlice } from './slicer.ts';
import {
  detectNonGitModifiedFiles,
  ensureNonGitBaseline,
  lockCompletedTaskSnapshot,
} from './snapshots.ts';
import {
  checkRtmCoverage,
  inspectGitModifiedFiles,
  runSoftCheck,
} from './checker.ts';
import {
  detectParallelChangeConflicts,
  listLivingSpecs,
  renderDeltaSpecTemplate,
  resolveCrossRepoReferences,
} from './specs.ts';
import {
  getArtifactLanguage,
  getChangeDir,
  getConfigPath,
  readChangeState,
  readProjectConfig,
  renderDesignTemplate,
  renderSummaryTemplate,
  renderTaskCardTemplate,
  renderTasksIndexTemplate,
  renderVerifyReportTemplate,
  startOrSwitchChange,
  writeChangeState,
} from './workspace.ts';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(CURRENT_DIR, '..', '..');

/** 宏观阶段标准先后顺序表（用于校验 `--back-to` 是否为合法逆向回退） */
const STAGE_ORDER: readonly StageName[] = [
  'explore_clarify',
  'design',
  'decompose',
  'implement',
  'verify',
  'archive',
  'archived',
];

/**
 * 双模解析阶段专家规程逻辑路径：
 * 1. 若业务项目存在自定义阶段规程覆盖 `.sdd/protocols/<name>.md`，优先返回该路径；
 * 2. 若业务项目显式安装了旧版 `.agents/skills/<name>/SKILL.md`，返回兼容路径；
 * 3. 默认指向内置规程路径 `skills/<name>/SKILL.md`。
 */
export function resolveSkillRelPath(projectRoot: string, skillName: string): string {
  const customProtocolRel = `.sdd/protocols/${skillName}.md`;
  if (existsSync(join(projectRoot, customProtocolRel))) {
    return customProtocolRel;
  }
  const consumerPath = `.agents/skills/${skillName}/SKILL.md`;
  if (existsSync(join(projectRoot, consumerPath))) {
    return consumerPath;
  }
  return `skills/${skillName}/SKILL.md`;
}

/**
 * 安全读取内置阶段专家规程正文（解决两大历史缺陷）：
 * 1. 优先读取项目级独立隔离目录 `.sdd/protocols/<name>.md`（**绝不再从 `.agents/skills/` 读取**，
 *    彻底杜绝公开工作流技能 `sdd-explore` 覆盖内部两跳探索专家规程的同名冲突 Bug！）；
 * 2. 默认直接从编译期内嵌内存模块 `EMBEDDED_STAGE_PROTOCOLS` 读取（0ms 零磁盘 IO，彻底解决单文件二进制虚拟盘 `ENOENT`）。
 */
export function loadBundledSkillProtocols(
  projectRoot: string,
  skillNames: string[]
): string {
  const blocks: string[] = [];
  for (const name of skillNames) {
    const customProtocolFile = join(projectRoot, '.sdd', 'protocols', `${name}.md`);
    let body = '';
    if (existsSync(customProtocolFile)) {
      const raw = readFileSync(customProtocolFile, 'utf8');
      body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
    } else if (EMBEDDED_STAGE_PROTOCOLS[name]) {
      body = EMBEDDED_STAGE_PROTOCOLS[name];
    } else {
      const diskFallback = join(PLUGIN_ROOT, 'skills', name, 'SKILL.md');
      if (existsSync(diskFallback)) {
        body = readFileSync(diskFallback, 'utf8')
          .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')
          .trim();
      }
    }
    if (body) {
      blocks.push(`<!-- INTERNAL-STAGE-PROTOCOL: ${name} -->\n${body}`);
    }
  }
  return blocks.join('\n\n---\n\n');
}

/** 计算当前激活任务卡所处的微循环子步（`code` -> `test` -> `review`） */
export function getActiveSubStep(task: TaskStateItem): SubStepName {
  if (task.subSteps.code !== 'done') return 'code';
  if (task.subSteps.test !== 'done') return 'test';
  return 'review';
}

function isPendingInPhase(task: TaskStateItem, phase: number): boolean {
  return task.phase === phase && task.status !== 'done' && task.status !== 'skipped';
}

/**
 * 判断 `design` 阶段是否需要同时内联加载前端 `sdd-design-ui` 规程。
 * 若已填写的 `01-explore-and-req.md` 明确声明为纯后端/纯 CLI 且不含任何界面关键词，则自动省略 7KB 前端规程。
 */
function shouldIncludeUiDesignSkill(changeDir: string, state: ChangeState): boolean {
  const uiPattern =
    /(?:前端|界面|页面|浏览器|组件|弹窗|样式|路由|原型|全栈|UI|Web|SPA|Frontend|Vue|React|HTML|CSS|Page|Layout)/i;
  const backendOnlyPattern =
    /(?:纯后端|仅\s*API|不涉及前端|无前端界面|纯命令行|API[- ]only|CLI[- ]only|backend[- ]only|headless)/i;

  if (uiPattern.test(state.title)) return true;

  const reqPath = join(changeDir, '01-explore-and-req.md');
  if (!existsSync(reqPath)) return true;
  const reqText = readFileSync(reqPath, 'utf8');

  if (backendOnlyPattern.test(reqText) && !uiPattern.test(state.title)) {
    return false;
  }
  return true;
}

export interface ComputePacketOptions {
  /** 是否在 ActionPacket 中直接附带切好的 `designSlice` 正文（供 `sdd next --slice` 使用） */
  includeSlice?: boolean;
}

/**
 * 纯函数计算当前状态的渐进式导航动作包（`ActionPacket`），不修改磁盘文件。
 */
export function computeActionPacket(
  projectRoot: string,
  state: ChangeState,
  options: ComputePacketOptions = {}
): ActionPacket {
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const changePrefix = normalizeRelPath(`.sdd/changes/${state.changeId}`);
  const digestRel = `${changePrefix}/context-digest.md`;
  const projectContextRel = '.sdd/project-context.md';
  const artifactLanguage = getArtifactLanguage(projectRoot);

  const activeTaskItem =
    state.stage === 'implement'
      ? (state.tasks.find((t) => t.id === state.activeTaskId && isPendingInPhase(t, state.activePhase)) ??
        state.tasks.find((t) => isPendingInPhase(t, state.activePhase)) ??
        null)
      : null;

  let activeSkillNames: string[] = [];
  let requiredContextFiles: string[] = [];
  let contextSelectors: string[] | undefined;
  let designSlice: string | undefined;
  let instruction = '';
  let humanCheckpointPrompt: string | null = null;

  switch (state.stage) {
    case 'explore_clarify': {
      const isFluidProposalDraft =
        state.approvalStatus !== 'waiting_human_approval' &&
        existsSync(join(changeDir, '03-tasks.md')) &&
        (state.track === 'fast' || existsSync(join(changeDir, '02-design.md')));
      if (isFluidProposalDraft) {
        const includeUi = shouldIncludeUiDesignSkill(changeDir, state);
        activeSkillNames = [
          'sdd-explore',
          'sdd-clarify',
          ...(state.track === 'fast'
            ? []
            : includeUi
              ? ['sdd-design-arch', 'sdd-design-ui']
              : ['sdd-design-arch']),
          'sdd-task-decompose',
        ];
        requiredContextFiles = [
          projectContextRel,
          digestRel,
          `${changePrefix}/01-explore-and-req.md`,
          ...(state.track === 'fast' ? [] : [`${changePrefix}/02-design.md`]),
          `${changePrefix}/03-tasks.md`,
        ];
        instruction =
          `当前处于一键提案规划模式 [${state.changeId}]：请一气呵成编写 01-explore-and-req.md、specs/<domain>/spec.md${state.track === 'fast' ? '' : '、02-design.md'}、03-tasks.md 与 tasks/T*.md（严禁写业务代码），完成后运行 \`sdd propose --finish\` 进入唯一一次蓝图审核门！`;
        break;
      }

      activeSkillNames = ['sdd-explore', 'sdd-clarify'];
      requiredContextFiles = [
        projectContextRel,
        digestRel,
        `${changePrefix}/01-explore-and-req.md`,
      ];
      if (state.approvalStatus === 'waiting_human_approval') {
        humanCheckpointPrompt =
          '请向用户展示《阶段决策确认卡 1：存量影响面、已确认决定、待确认建议与推荐轨道》，待用户明确确认后运行 `sdd advance --approve`。';
        instruction = `当前处于 [explore_clarify] 人工确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请遵循下方内联的探索与澄清规程，扫描存量调用链并向用户澄清关键分叉（最多3~5问），将结果写入 `01-explore-and-req.md`，完成后运行 `sdd check` 与 `sdd advance` 进入人工确认。';
      }
      break;
    }

    case 'design': {
      const includeUi = shouldIncludeUiDesignSkill(changeDir, state);
      activeSkillNames = includeUi
        ? ['sdd-design-arch', 'sdd-design-ui']
        : ['sdd-design-arch'];
      requiredContextFiles = [
        projectContextRel,
        digestRel,
        `${changePrefix}/01-explore-and-req.md`,
        `${changePrefix}/02-design.md`,
      ];
      if (state.approvalStatus === 'waiting_human_approval') {
        humanCheckpointPrompt =
          '请向用户展示《阶段决策确认卡 2：架构选型、接口契约与 UI 摘要》，新建界面须附上可预览原型或注明豁免原因。待用户确认后运行 `sdd advance --approve`。';
        instruction = `当前处于 [design] 人工确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请遵循下方内联的设计规程，基于已批准的 `01-explore-and-req.md` 编写 `02-design.md`（按轨道控制篇幅，不涉及界面则在第 5 节写明原因），完成后运行 `sdd check` 与 `sdd advance`。';
      }
      break;
    }

    case 'decompose': {
      activeSkillNames = ['sdd-task-decompose'];
      requiredContextFiles = [
        digestRel,
        `${changePrefix}/01-explore-and-req.md`,
        `${changePrefix}/02-design.md`,
        `${changePrefix}/03-tasks.md`,
      ];
      if (state.approvalStatus === 'waiting_human_approval') {
        humanCheckpointPrompt =
          '请向用户展示《阶段决策确认卡 3：分期计划、原子任务卡列表（含各自修改文件范围与验证命令）》，待用户确认后运行 `sdd advance --approve` 进入单卡微循环编码。';
        instruction = `当前处于 [decompose] 人工确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请遵循下方内联的拆卡规程，将设计拆解为独立可验证的原子任务卡 `.sdd/changes/<id>/tasks/T*.md`（含 YAML Frontmatter）并更新 `03-tasks.md`，完成后运行 `sdd check` 和 `sdd advance`。';
      }
      break;
    }

    case 'implement': {
      if (!activeTaskItem) {
        activeSkillNames = ['sdd-sandbox-verify'];
        requiredContextFiles = [digestRel];
        instruction = `本期（第 ${state.activePhase} 期）没有待执行卡，请运行 \`sdd advance\` 进入本期验收。`;
        break;
      }

      const subStep = getActiveSubStep(activeTaskItem);
      const taskCardRel = `${changePrefix}/${normalizeRelPath(activeTaskItem.file)}`;
      const isDesignSkipped = state.stages.design.status === 'skipped';
      const referenceSpecRel = isDesignSkipped
        ? `${changePrefix}/01-explore-and-req.md`
        : `${changePrefix}/02-design.md`;

      // 若存在大型 02-design.md，按任务卡章节引用计算安全切片选择器（始终置顶 §1 全局红线）
      const designDiskPath = join(changeDir, '02-design.md');
      const cardDiskPath = join(changeDir, activeTaskItem.file);
      if (!isDesignSkipped && existsSync(designDiskPath) && existsSync(cardDiskPath)) {
        const sliceRes = computeDesignContextSlice(
          readFileSync(designDiskPath, 'utf8'),
          referenceSpecRel,
          readFileSync(cardDiskPath, 'utf8'),
          activeTaskItem.designSections
        );
        if (sliceRes.sliced) {
          contextSelectors = sliceRes.selectors;
          if (options.includeSlice) {
            designSlice = sliceRes.sliceText;
          }
        }
      }

      if (subStep === 'code') {
        activeSkillNames = ['sdd-implement'];
        requiredContextFiles = [digestRel, taskCardRel, referenceSpecRel];
        instruction = `正在执行任务卡 [${activeTaskItem.id}: ${activeTaskItem.title}] 的 [code (受控编码)] 步。请仅读取最小上下文切片，在允许范围 (${activeTaskItem.writeScope.join(', ')}) 内编码；遇死路立即运行 \`sdd note --dead-end "..."\` 记录。完成后运行 \`sdd advance\` 进入测试步。`;
      } else if (subStep === 'test') {
        activeSkillNames = ['sdd-test'];
        // 修复 v1.x 契约断层：test 步同样包含 referenceSpecRel，防止新开会话写测试看不到契约字段与错误码
        requiredContextFiles = [digestRel, taskCardRel, referenceSpecRel];
        instruction = `正在执行任务卡 [${activeTaskItem.id}: ${activeTaskItem.title}] 的 [test (契约真测试)] 步。请对照契约编写覆盖正常、边界与异常路径的真实测试（严禁空断言与 .skip），运行 \`sdd advance --run-verify\`（或先跑 \`${activeTaskItem.verifyCmd}\` 再 \`sdd advance\`）进入审查步。`;
      } else {
        activeSkillNames = ['sdd-code-review'];
        requiredContextFiles = [digestRel, taskCardRel, referenceSpecRel];
        instruction = `正在执行任务卡 [${activeTaskItem.id}: ${activeTaskItem.title}] 的 [review (契约与越界审查)] 步。请先运行 \`sdd check --run-verify\` 核查越界与测试真实性，完成四维审查后运行 \`sdd advance\` 锁定本卡并切换下一张卡。`;
      }
      break;
    }

    case 'verify': {
      activeSkillNames = ['sdd-sandbox-verify'];
      requiredContextFiles = [
        digestRel,
        `${changePrefix}/01-explore-and-req.md`,
        `${changePrefix}/04-verify-report.md`,
      ];
      if (state.approvalStatus === 'waiting_human_approval') {
        humanCheckpointPrompt = `请向用户展示《阶段决策确认卡 4：第 ${state.activePhase} 期验收》，分别说明本期结论、整体交付状态及尚未验证的需求。待用户验收后运行 \`sdd advance --approve\` 进入归档。`;
        instruction = `当前处于 [verify] 本期验收确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请遵循下方内联的沙箱验证规程，在隔离数据源前提下执行回归与真实运行探测，区分本期验收与整体交付状态写入 `04-verify-report.md`，完成后运行 `sdd advance`。';
      }
      break;
    }

    case 'archive': {
      activeSkillNames = ['sdd-archive'];
      requiredContextFiles = [
        digestRel,
        `${changePrefix}/04-verify-report.md`,
        `${changePrefix}/05-summary.md`,
      ];
      const hasFuturePhases = state.tasks.some(
        (task) => task.phase > state.activePhase && isPendingInPhase(task, task.phase)
      );
      instruction = hasFuturePhases
        ? '请遵循下方内联的归档规程，汇总本期成果写入 `05-summary.md`，完成后运行 `sdd advance` 收口当前分期。'
        : '请遵循下方内联的归档规程，汇总成果写入 `05-summary.md`，提炼跨变更通用经验，最后运行 `sdd archive` 自动合并活体规格并迁入 `changes/archive/`（兼容 `sdd advance`）。';
      break;
    }

    case 'archived': {
      activeSkillNames = [];
      requiredContextFiles = [`${changePrefix}/05-summary.md`];
      if (state.tasks.some((task) => task.phase > state.activePhase && isPendingInPhase(task, task.phase))) {
        instruction = `第 ${state.activePhase} 期已归档，仍有后续任务，尚未整体完成。经用户确认后运行 \`sdd advance --next-phase\`。`;
      } else if (state.track === 'epic') {
        instruction = `第 ${state.activePhase} 期已归档；根据分期计划和验收证据判断整体验收结论。如有后续期，经用户确认运行 \`sdd advance --next-phase\`。`;
      } else {
        instruction = `变更 [${state.changeId}] 已归档。如需开启新需求，请运行 \`sdd start "<新需求标题>"\`。`;
      }
      break;
    }
  }

  const activeSkillPaths = activeSkillNames.map((name) =>
    resolveSkillRelPath(projectRoot, name)
  );
  const protocol =
    state.approvalStatus === 'waiting_human_approval'
      ? undefined
      : loadBundledSkillProtocols(projectRoot, activeSkillNames) || undefined;

  // 读取项目级自定义规则、活体规格关联提示、跨归档作用域死路预警、跨仓引用索引与生命周期钩子
  const livingSpecsList = listLivingSpecs(projectRoot).map((s) => s.file);
  const activeScopes = activeTaskItem ? activeTaskItem.writeScope : [];
  const activeScopeWarnings =
    activeScopes.length > 0
      ? recallScopeMatchedDeadEnds(projectRoot, state.changeId, activeScopes)
      : [];
  const relatedSpecs = findRelatedLivingSpecs(projectRoot, livingSpecsList, {
    title: state.title,
    scopes: activeScopes,
  });

  let projectRulesBlock = '';
  let referencedRepos: ActionPacket['referencedRepos'];
  let lifecycleActions: ActionPacket['lifecycleActions'];
  if (existsSync(getConfigPath(projectRoot)) && state.stage !== 'archived') {
    const cfg = readProjectConfig(projectRoot);
    const stageRules = cfg.rules?.[state.stage];
    if (Array.isArray(stageRules) && stageRules.length > 0) {
      projectRulesBlock = `\n\n<project-rules stage="${state.stage}">\n${stageRules.map((r) => `- ${r}`).join('\n')}\n</project-rules>`;
    }
    const refs = resolveCrossRepoReferences(projectRoot, cfg.references);
    if (refs.length > 0) {
      referencedRepos = refs.map((r) => ({
        id: r.id,
        path: r.path,
        available: r.available,
        specs: r.specs,
        fetchExample: r.fetchExample,
      }));
    }
    const lc = resolveLifecycleHookActions(
      cfg.lifecycle,
      getLifecycleHooksForStage(state.stage)
    );
    if (lc.actions.length > 0) {
      lifecycleActions = lc.actions;
    }
    if (lc.errors.length > 0) {
      projectRulesBlock += `\n\n<lifecycle-config-errors>\n${lc.errors.map((e) => `- [ERROR] ${e}`).join('\n')}\n</lifecycle-config-errors>`;
    }
  }

  const conflictWarnings =
    state.stage !== 'archived'
      ? detectParallelChangeConflicts(projectRoot, state.changeId).map((c) => c.detail)
      : [];
  const deadEndCallout =
    activeScopeWarnings.length > 0
      ? `\n\n<active-scope-warnings>\n⚠️ 历史/当前作用域死路预警（严禁重走以下死路）：\n${activeScopeWarnings.map((w) => `- ${w}`).join('\n')}\n</active-scope-warnings>`
      : '';

  const artifactGuidance =
    artifactLanguage === 'zh-CN'
      ? '本项目产物采用简体中文。模板与示例发生冲突时，按现有模板的编号、中文标题与正文风格写作；保留文件名、需求编号、任务编号、Frontmatter 键和命令原样。'
      : 'Write project artifacts in English. Match template section numbering; preserve filenames, requirement/task IDs, frontmatter keys, and commands.';

  return {
    ok: true,
    changeId: state.changeId,
    track: state.track,
    stage: state.stage,
    approvalStatus: state.approvalStatus,
    activePhase: state.activePhase,
    artifactLanguage,
    taskProgress: getTaskProgress(state),
    activeTask: activeTaskItem
      ? {
          id: activeTaskItem.id,
          title: activeTaskItem.title,
          currentSubStep: getActiveSubStep(activeTaskItem),
          writeScope: activeTaskItem.writeScope,
          verifyCmd: activeTaskItem.verifyCmd,
          ...(activeTaskItem.verifiedAt ? { verifiedAt: activeTaskItem.verifiedAt } : {}),
        }
      : null,
    activeSkillPaths,
    activeSkillProtocol: protocol
      ? `${artifactGuidance}${projectRulesBlock}${deadEndCallout}\n\n${protocol}`
      : undefined,
    requiredContextFiles,
    ...(livingSpecsList.length > 0 ? { livingSpecs: livingSpecsList } : {}),
    ...(relatedSpecs.length > 0 ? { relatedSpecs } : {}),
    ...(activeScopeWarnings.length > 0 ? { activeScopeWarnings } : {}),
    ...(referencedRepos && referencedRepos.length > 0 ? { referencedRepos } : {}),
    ...(conflictWarnings.length > 0 ? { conflictWarnings } : {}),
    ...(lifecycleActions && lifecycleActions.length > 0 ? { lifecycleActions } : {}),
    ...(contextSelectors ? { contextSelectors } : {}),
    ...(designSlice ? { designSlice } : {}),
    instruction,
    humanCheckpointPrompt,
  };
}

export interface AdvanceOptions {
  changeId?: string;
  approve?: boolean;
  runVerify?: boolean;
  force?: boolean;
  nextPhase?: boolean;
  skipTo?: StageName;
  backTo?: StageName;
  reason?: string;
  nowIso?: string;
}

export interface AdvanceResult {
  ok: boolean;
  exitCode: 0 | 1 | 2;
  fromStage: StageName;
  toStage: StageName;
  approvalStatus: ChangeState['approvalStatus'];
  activeTaskId: string | null;
  message: string;
  packet: ActionPacket;
}

/**
 * 推进或回退 SDD 工作流状态机（`sdd advance`）。
 */
export function advanceWorkflow(
  projectRoot: string,
  options: AdvanceOptions = {}
): AdvanceResult {
  const state = readChangeState(projectRoot, options.changeId);
  const fromStage = state.stage;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const language = getArtifactLanguage(projectRoot);

  const attention = (message: string): AdvanceResult => ({
    ok: false,
    exitCode: 2,
    fromStage,
    toStage: fromStage,
    approvalStatus: state.approvalStatus,
    activeTaskId: state.activeTaskId,
    message,
    packet: computeActionPacket(projectRoot, state),
  });

  // 使用 `--force` 绕过门禁时必须附带 `--reason` 留下可审计记录
  if (options.force && !options.reason?.trim()) {
    return attention(
      '使用 `--force` 强制放行门禁时，必须同时提供 `--reason "<放行原因>"` 以便在 context-digest.md 留痕。'
    );
  }

  // 0. 处理 Epic 分期滚动推进（`--next-phase`）
  if (options.nextPhase) {
    if (
      state.stage !== 'archived' ||
      state.stages.verify.status !== 'done' ||
      !state.tasks.some((task) => task.phase === state.activePhase && task.status === 'done') ||
      state.tasks.some((task) => isPendingInPhase(task, state.activePhase))
    ) {
      return attention('请先完成本期任务与人工验收并归档，再使用 `sdd advance --next-phase`。');
    }
    const prevPhase = state.activePhase;
    state.activePhase = prevPhase + 1;
    state.track = 'epic';
    state.stage = 'decompose';
    state.approvalStatus = 'working';
    state.activeTaskId = null;
    state.stages.decompose = { ...state.stages.decompose, status: 'doing', approvedAt: undefined };
    state.stages.implement = { status: 'todo' };
    state.stages.verify = { ...state.stages.verify, status: 'todo', approvedAt: undefined };
    state.stages.archive = { ...state.stages.archive, status: 'todo', approvedAt: undefined };
    ensureStageArtifactExists(changeDir, state.title, 'decompose', language);
    const reasonText =
      options.reason?.trim() ||
      `Completed Phase ${prevPhase}, rolling into Phase ${state.activePhase} decomposition`;
    writeChangeState(
      projectRoot,
      state,
      { handoff: `[Epic Phase Roll ${prevPhase} -> ${state.activePhase}] ${reasonText}` },
      nowIso
    );
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: state.stage,
      approvalStatus: state.approvalStatus,
      activeTaskId: null,
      message: `已完成 Phase ${prevPhase}，滚动进入 Phase ${state.activePhase} 的 [decompose (分期任务拆解)] 阶段。`,
      packet,
    };
  }

  // 1. 处理显式逆向回退重规划（`--back-to`）
  if (options.backTo) {
    if (!VALID_STAGES.includes(options.backTo)) {
      throw new Error(`INVALID_STAGE: Unknown stage "${options.backTo}".`);
    }
    const allowedTargets: readonly StageName[] = [
      'explore_clarify',
      'design',
      'decompose',
      'implement',
    ];
    if (
      !allowedTargets.includes(options.backTo) ||
      STAGE_ORDER.indexOf(options.backTo) > STAGE_ORDER.indexOf(fromStage)
    ) {
      return attention(
        `非法回退目标 "${options.backTo}"：--back-to 只能回退至当前或更早的规划/实现阶段（如需向后跳步请用 --skip-to）。`
      );
    }

    const reasonText = options.reason?.trim() || `Re-opened stage ${options.backTo}`;
    state.stage = options.backTo;
    state.approvalStatus = options.backTo === 'implement' ? 'approved' : 'working';
    state.stages[options.backTo].status = 'doing';
    ensureStageArtifactExists(changeDir, state.title, options.backTo, language);
    if (options.backTo === 'implement') {
      activateTasksForImplement(projectRoot, changeDir, state, language);
    }
    writeChangeState(
      projectRoot,
      state,
      { handoff: `[Rollback ${fromStage} -> ${options.backTo}] ${reasonText}` },
      nowIso
    );
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: state.stage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: `已回退至阶段 [${state.stage}] 进行重规划（原因：${reasonText}）。`,
      packet,
    };
  }

  // 2. 处理显式弹性跳步（`--skip-to`）
  if (options.skipTo) {
    if (!VALID_STAGES.includes(options.skipTo)) {
      throw new Error(`INVALID_STAGE: Unknown stage "${options.skipTo}".`);
    }
    const reasonText = options.reason?.trim() || `User skipped to ${options.skipTo}`;
    if (fromStage !== 'archived' && state.stages[fromStage].status !== 'done') {
      state.stages[fromStage].status = 'skipped';
    }
    state.stage = options.skipTo;
    state.approvalStatus =
      options.skipTo === 'implement' ||
      options.skipTo === 'archive' ||
      options.skipTo === 'archived'
        ? 'approved'
        : 'working';
    if (options.skipTo !== 'archived') {
      state.stages[options.skipTo].status = 'doing';
    }
    ensureStageArtifactExists(changeDir, state.title, options.skipTo, language);
    if (options.skipTo === 'implement') {
      activateTasksForImplement(projectRoot, changeDir, state, language);
    }
    writeChangeState(
      projectRoot,
      state,
      { decision: `[Skip ${fromStage} -> ${options.skipTo}] ${reasonText}` },
      nowIso
    );
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: state.stage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: `已弹性跳转至阶段 [${state.stage}]（原因：${reasonText}）。`,
      packet,
    };
  }

  // 3. 四大带人工确认门的宏观阶段流转（explore_clarify / design / decompose / verify）
  if (
    state.stage === 'explore_clarify' ||
    state.stage === 'design' ||
    state.stage === 'decompose' ||
    state.stage === 'verify'
  ) {
    if (options.approve && state.approvalStatus !== 'waiting_human_approval') {
      return attention('当前阶段尚未开启确认门。请先运行 `sdd advance`，向用户展示确认卡。');
    }

    // 在 decompose 阶段同步任务卡并校验 DAG 与真实需求覆盖率（孤儿需求拦截）
    if (state.stage === 'decompose') {
      const synced = scanAndSyncTaskCards(changeDir, state.tasks);
      if (synced.errors.length > 0) {
        const errMsg = synced.errors.map((e) => `${e.file}: ${e.message}`).join('; ');
        return attention(`任务卡 Frontmatter 或依赖校验未通过：${errMsg}`);
      }
      state.tasks = synced.tasks;
      if (!state.tasks.some((task) => isPendingInPhase(task, state.activePhase))) {
        return attention(`第 ${state.activePhase} 期没有待执行任务卡，请先补齐或显式跳步。`);
      }
      if (state.track === 'standard' && state.tasks.some((task) => task.phase > 1)) {
        state.track = 'epic';
      }

      const rtmIssues: CheckIssue[] = [];
      checkRtmCoverage(changeDir, state, rtmIssues, true);
      if (rtmIssues.length > 0 && !options.force) {
        return attention(
          `${rtmIssues[0].message}（请补齐卡片需求映射，或使用 \`--force --reason "..."\` 显式放行）。`
        );
      }
    }

    const forceNote =
      options.force && options.reason
        ? { handoff: `[Force Override @ ${state.stage}] ${options.reason.trim()}` }
        : undefined;

    if (!options.approve) {
      state.approvalStatus = 'waiting_human_approval';
      writeChangeState(projectRoot, state, forceNote, nowIso);
      const packet = computeActionPacket(projectRoot, state);
      return {
        ok: true,
        exitCode: 2, // EXIT_ATTENTION: 等待人工审批
        fromStage,
        toStage: state.stage,
        approvalStatus: state.approvalStatus,
        activeTaskId: state.activeTaskId,
        message: `阶段 [${state.stage}] 已进入 waiting_human_approval。请展示确认卡和检查结果，用户确认后运行 \`sdd advance --approve\`。`,
        packet,
      };
    }

    // 用户已确认通过（`--approve`）
    state.stages[state.stage].status = 'done';
    state.stages[state.stage].approvedAt = nowIso;

    if (state.stage === 'explore_clarify') {
      if (state.track === 'fast') {
        // Rule 6.1：Fast 快车道跳过设计与拆解，自动合成单卡进入 implement
        state.stages.design.status = 'skipped';
        state.stages.decompose.status = 'skipped';
        state.stage = 'implement';
        state.approvalStatus = 'approved';
        state.stages.implement.status = 'doing';
        activateTasksForImplement(projectRoot, changeDir, state, language);
      } else {
        state.stage = 'design';
        state.approvalStatus = 'working';
        state.stages.design.status = 'doing';
        ensureStageArtifactExists(changeDir, state.title, 'design', language);
      }
    } else if (state.stage === 'design') {
      state.stage = 'decompose';
      state.approvalStatus = 'working';
      state.stages.decompose.status = 'doing';
      ensureStageArtifactExists(changeDir, state.title, 'decompose', language);
    } else if (state.stage === 'decompose') {
      activateTasksForImplement(projectRoot, changeDir, state, language);
      state.stage = 'implement';
      state.approvalStatus = 'approved';
      state.stages.implement.status = 'doing';
    } else if (state.stage === 'verify') {
      state.stage = 'archive';
      state.approvalStatus = 'working';
      state.stages.archive.status = 'doing';
      ensureStageArtifactExists(changeDir, state.title, 'archive', language);
    }

    writeChangeState(projectRoot, state, forceNote, nowIso);
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: state.stage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: `阶段 [${fromStage}] 已确认通过，流转至 [${state.stage}]。`,
      packet,
    };
  }

  // 4. Stage 4（implement）内部单卡受控三步微循环（code -> test -> review -> 锁定快照切换下卡）
  if (state.stage === 'implement') {
    const synced = scanAndSyncTaskCards(changeDir, state.tasks);
    if (synced.errors.length > 0) {
      return attention(
        `任务卡未通过同步：${synced.errors.map((error) => `${error.file}: ${error.message}`).join('; ')}`
      );
    }
    if (synced.tasks.length > 0) {
      state.tasks = synced.tasks;
    }

    const activeTask =
      state.tasks.find((t) => t.id === state.activeTaskId && isPendingInPhase(t, state.activePhase)) ??
      state.tasks.find((t) => isPendingInPhase(t, state.activePhase)) ??
      null;

    if (!activeTask) {
      state.stages.implement.status = 'done';
      state.stage = 'verify';
      state.approvalStatus = 'working';
      state.activeTaskId = null;
      state.stages.verify.status = 'doing';
      ensureStageArtifactExists(changeDir, state.title, 'verify', language);
      writeChangeState(projectRoot, state, undefined, nowIso);
      const packet = computeActionPacket(projectRoot, state);
      return {
        ok: true,
        exitCode: 0,
        fromStage,
        toStage: state.stage,
        approvalStatus: state.approvalStatus,
        activeTaskId: null,
        message: `第 ${state.activePhase} 期没有待执行任务卡，进入本期本地验收。`,
        packet,
      };
    }

    activeTask.status = 'doing';
    state.activeTaskId = activeTask.id;
    const currentSub = getActiveSubStep(activeTask);
    let stepMsg = '';
    let forceNote: { handoff: string } | undefined;

    if (currentSub === 'code') {
      activeTask.subSteps.code = 'done';
      activeTask.subSteps.test = 'doing';
      stepMsg = `任务卡 [${activeTask.id}] 编码步 (code) 完成，进入测试步 (test)。`;
    } else if (currentSub === 'test') {
      // 若传入 `--run-verify`，自动运行本卡验证命令与反作弊检查，通过后才允许进入 review
      if (options.runVerify) {
        const verifyCheck = runSoftCheck(projectRoot, {
          changeId: state.changeId,
          runVerify: true,
        });
        const blocking = verifyCheck.report.issues.filter(
          (i) =>
            i.code === 'VERIFY_CMD_FAILED' ||
            i.code === 'TAUTOLOGICAL_ASSERTION' ||
            i.code === 'TRIVIAL_VERIFY_CMD' ||
            (i.code === 'FAKE_OR_SKIPPED_TEST' && i.level === 'error')
        );
        if (blocking.length > 0 && !options.force) {
          return attention(
            `任务卡 [${activeTask.id}] 测试验证未通过，禁止进入 review：\n${blocking.map((b) => `- [${b.code}] ${b.message}`).join('\n')}`
          );
        }
        const refreshed = readChangeState(projectRoot, state.changeId).tasks.find(
          (t) => t.id === activeTask.id
        );
        activeTask.verifiedAt = nowIso;
        if (refreshed?.verifyReceipt) activeTask.verifyReceipt = refreshed.verifyReceipt;
      }
      if (options.force && options.reason) {
        forceNote = {
          handoff: `[Force Override @ ${activeTask.id}/test] ${options.reason.trim()}`,
        };
      }
      activeTask.subSteps.test = 'done';
      activeTask.subSteps.review = 'doing';
      stepMsg = `任务卡 [${activeTask.id}] 测试步 (test) 完成，进入审查步 (review)。`;
    } else {
      // 守卫门禁：`review -> done` 完成打卡前自动检查文件越界、篡改前序锁定卡片及假测试错误
      const reviewCheck = runSoftCheck(projectRoot, {
        changeId: state.changeId,
        runVerify: options.runVerify,
      });
      const blockingReviewIssues = reviewCheck.report.issues.filter(
        (i) =>
          i.code === 'OUT_OF_SCOPE_EDIT' ||
          i.code === 'INVALID_FRONTMATTER' ||
          i.code === 'VERIFY_CMD_FAILED' ||
          i.code === 'TAUTOLOGICAL_ASSERTION' ||
          i.code === 'TRIVIAL_VERIFY_CMD' ||
          (i.code === 'FAKE_OR_SKIPPED_TEST' && i.level === 'error')
      );
      if (blockingReviewIssues.length > 0 && !options.force) {
        return attention(
          `任务卡 [${activeTask.id}] 审查门禁拦截（存在越界或测试红线问题）：\n${blockingReviewIssues.map((b) => `- [${b.code}] ${b.message}`).join('\n')}\n请先处理上述问题，或使用 \`sdd advance --force --reason "..."\` 显式留痕放行。`
        );
      }

      if (options.force && options.reason) {
        forceNote = {
          handoff: `[Force Override @ ${activeTask.id}/review] ${options.reason.trim()}`,
        };
      }

      // 锁定当前完成卡片涉及文件的 sha256 快照，防止后续卡片越界偷改
      const gitState = inspectGitModifiedFiles(projectRoot);
      lockCompletedTaskSnapshot(
        projectRoot,
        state.changeId,
        activeTask,
        reviewCheck.report.modifiedFiles,
        gitState.available
      );

      activeTask.subSteps.review = 'done';
      activeTask.status = 'done';
      const tasksIdxPath = join(changeDir, '03-tasks.md');
      if (existsSync(tasksIdxPath)) {
        const idxRaw = readFileSync(tasksIdxPath, 'utf8');
        const idEsc = activeTask.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const boxRe = new RegExp(`^(\\s*-\\s*)\\[ \\]([^\\n]*\\b${idEsc}\\b)`, 'gm');
        const idxUpdated = idxRaw.replace(boxRe, '$1[x]$2');
        if (idxUpdated !== idxRaw) writeFileSync(tasksIdxPath, idxUpdated, 'utf8');
      }
      const nextTask =
        state.tasks.find((t) => isPendingInPhase(t, state.activePhase)) ?? null;

      if (nextTask) {
        nextTask.status = 'doing';
        nextTask.subSteps.code = 'doing';
        state.activeTaskId = nextTask.id;
        const curDirty = gitState.available
          ? gitState.files
          : detectNonGitModifiedFiles(projectRoot, state.changeId).files;
        captureTaskBaseline(projectRoot, state.changeId, nextTask, curDirty, gitState.available, {
          overwrite: true,
        });
        stepMsg = `任务卡 [${activeTask.id}] 全部完成并锁定文件快照！已自动激活下一张任务卡 [${nextTask.id}: ${nextTask.title}]。`;
      } else {
        state.stages.implement.status = 'done';
        state.stage = 'verify';
        state.approvalStatus = 'working';
        state.activeTaskId = null;
        state.stages.verify.status = 'doing';
        ensureStageArtifactExists(changeDir, state.title, 'verify', language);
        stepMsg = `任务卡 [${activeTask.id}] 完成。第 ${state.activePhase} 期已无待执行卡，进入本期本地验收。`;
      }
    }

    writeChangeState(projectRoot, state, forceNote, nowIso);
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: state.stage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: stepMsg,
      packet,
    };
  }

  // 5. Stage 6（archive） -> 完成归档进入 archived
  if (state.stage === 'archive') {
    state.stages.archive.status = 'done';
    state.stages.archive.approvedAt = nowIso;
    state.stage = 'archived';
    state.approvalStatus = 'approved';
    state.activeTaskId = null;
    writeChangeState(projectRoot, state, undefined, nowIso);
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: 'archived',
      approvalStatus: state.approvalStatus,
      activeTaskId: null,
      message: `变更 [${state.changeId}] 第 ${state.activePhase} 期已归档。`,
      packet,
    };
  }

  const packet = computeActionPacket(projectRoot, state);
  return {
    ok: true,
    exitCode: 0,
    fromStage,
    toStage: state.stage,
    approvalStatus: state.approvalStatus,
    activeTaskId: null,
    message: `变更 [${state.changeId}] 已处于 archived 状态。`,
    packet,
  };
}

/** 确保进入新宏观阶段时磁盘上存在对应的初始模板文件 */
function ensureStageArtifactExists(
  changeDir: string,
  title: string,
  stage: StageName,
  language: ArtifactLanguage
): void {
  if (stage === 'design') {
    const p = join(changeDir, '02-design.md');
    if (!existsSync(p)) writeFileSync(p, renderDesignTemplate(title, language), 'utf8');
  } else if (stage === 'decompose') {
    const p = join(changeDir, '03-tasks.md');
    if (!existsSync(p)) writeFileSync(p, renderTasksIndexTemplate(title, language), 'utf8');
  } else if (stage === 'verify') {
    const p = join(changeDir, '04-verify-report.md');
    if (!existsSync(p)) writeFileSync(p, renderVerifyReportTemplate(title, language), 'utf8');
  } else if (stage === 'archive') {
    const p = join(changeDir, '05-summary.md');
    if (!existsSync(p)) writeFileSync(p, renderSummaryTemplate(title, language), 'utf8');
  }
}

/**
 * 同步任务卡并激活当前分期的第一张待办卡；若在无 Git 环境首次进入实现期，自动捕获工作区初始快照基线。
 */
function activateTasksForImplement(
  projectRoot: string,
  changeDir: string,
  state: ChangeState,
  language: ArtifactLanguage
): void {
  let synced = scanAndSyncTaskCards(changeDir, state.tasks);
  if (synced.tasks.length === 0 && state.track === 'fast') {
    const fastCardPath = join(changeDir, 'tasks', 'T01-fast-track.md');
    if (!existsSync(fastCardPath)) {
      writeFileSync(
        fastCardPath,
        renderTaskCardTemplate('T01', state.title, ['src/', 'tests/'], 'npm test', language),
        'utf8'
      );
    }
    synced = scanAndSyncTaskCards(changeDir, state.tasks);
  }
  state.tasks = synced.tasks;

  const gitState = inspectGitModifiedFiles(projectRoot);
  if (!gitState.available) {
    ensureNonGitBaseline(projectRoot, state.changeId);
  }

  const firstPending =
    state.tasks.find((t) => t.id === state.activeTaskId && isPendingInPhase(t, state.activePhase)) ??
    state.tasks.find((t) => isPendingInPhase(t, state.activePhase)) ??
    null;

  state.activeTaskId = null;
  if (firstPending) {
    firstPending.status = 'doing';
    if (
      firstPending.subSteps.code === 'todo' &&
      firstPending.subSteps.test === 'todo' &&
      firstPending.subSteps.review === 'todo'
    ) {
      firstPending.subSteps.code = 'doing';
    }
    state.activeTaskId = firstPending.id;
    const curDirty = gitState.available
      ? gitState.files
      : detectNonGitModifiedFiles(projectRoot, state.changeId).files;
    captureTaskBaseline(projectRoot, state.changeId, firstPending, curDirty, gitState.available);
  }
}

/**
 * 对标 OpenSpec `/opsx:propose` 的一键提案流：
 * - 初始化模式（`finish !== true`）：一步创建变更目录及 `01`、`02`、`03`、`specs/<domain>/spec.md` 四件套骨架，
 *   允许 AI 在单轮内一气呵成起草完整规划，免去编码前繁琐的 3 次阶段停顿。
 * - 收口提审模式（`finish === true`）：自动扫描同步 `tasks/T*.md`、校验 DAG 与 `REQ-*` 覆盖率，
 *   将规划阶段推进至 `decompose (waiting_human_approval)`（Exit 2），供用户做编码前唯一一次蓝图总审！
 */
export function proposeWorkflow(
  projectRoot: string,
  options: {
    title?: string;
    changeId?: string;
    track?: ChangeState['track'];
    specDomain?: string;
    finish?: boolean;
    force?: boolean;
    reason?: string;
    nowIso?: string;
  }
): AdvanceResult {
  const nowIso = options.nowIso ?? new Date().toISOString();

  if (!options.finish) {
    const state = startOrSwitchChange(projectRoot, {
      title: options.title,
      changeId: options.changeId,
      track: options.track,
      nowIso,
    });
    const language = getArtifactLanguage(projectRoot);
    const changeDir = getChangeDir(projectRoot, state.changeId);

    if (state.track !== 'fast') {
      ensureStageArtifactExists(changeDir, state.title, 'design', language);
    }
    ensureStageArtifactExists(changeDir, state.title, 'decompose', language);

    const domain =
      (options.specDomain?.trim() || state.changeId)
        .replace(/[^a-zA-Z0-9/_-]+/g, '-')
        .split('/')
        .map((seg) => seg.replace(/^-+|-+$/g, ''))
        .filter(Boolean)
        .join('/') || 'core';
    const deltaSpecPath = join(changeDir, 'specs', domain, 'spec.md');
    if (!existsSync(deltaSpecPath)) {
      mkdirSync(dirname(deltaSpecPath), { recursive: true });
      writeFileSync(deltaSpecPath, renderDeltaSpecTemplate(domain, language), 'utf8');
    }

    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage: state.stage,
      toStage: state.stage,
      approvalStatus: state.approvalStatus,
      activeTaskId: null,
      message: `已创建一键提案工作区 [.sdd/changes/${state.changeId}/]，请起草完整规划蓝图后运行 \`sdd propose --finish\`。`,
      packet,
    };
  }

  // finish 模式：校验任务卡与需求覆盖率，一步推进到编码前唯一一次确认门
  const state = readChangeState(projectRoot, options.changeId);
  const fromStage = state.stage;
  const changeDir = getChangeDir(projectRoot, state.changeId);

  if (options.force && !options.reason?.trim()) {
    return {
      ok: false,
      exitCode: 2,
      fromStage,
      toStage: fromStage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: '使用 `--force` 时必须提供 `--reason "..."`。',
      packet: computeActionPacket(projectRoot, state),
    };
  }

  let synced = scanAndSyncTaskCards(changeDir, state.tasks);
  if (synced.tasks.length === 0 && synced.errors.length === 0 && state.track === 'fast') {
    const fastCardPath = join(changeDir, 'tasks', 'T01-fast-track.md');
    if (!existsSync(fastCardPath)) {
      writeFileSync(
        fastCardPath,
        renderTaskCardTemplate('T01', state.title, ['src/', 'tests/'], 'npm test', getArtifactLanguage(projectRoot)),
        'utf8'
      );
    }
    synced = scanAndSyncTaskCards(changeDir, state.tasks);
  }
  if (synced.errors.length > 0) {
    const errMsg = synced.errors.map((e) => `${e.file}: ${e.message}`).join('; ');
    return {
      ok: false,
      exitCode: 2,
      fromStage,
      toStage: fromStage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: `提案任务卡校验未通过：${errMsg}`,
      packet: computeActionPacket(projectRoot, state),
    };
  }

  state.tasks = synced.tasks;
  if (!state.tasks.some((t) => isPendingInPhase(t, state.activePhase))) {
    return {
      ok: false,
      exitCode: 2,
      fromStage,
      toStage: fromStage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: `尚未在 .sdd/changes/${state.changeId}/tasks/ 下检测到第 ${state.activePhase} 期可执行任务卡 (T*.md)。`,
      packet: computeActionPacket(projectRoot, state),
    };
  }

  if (state.track === 'standard' && state.tasks.some((t) => t.phase > 1)) {
    state.track = 'epic';
  }

  const rtmIssues: CheckIssue[] = [];
  checkRtmCoverage(changeDir, state, rtmIssues, true);
  if (rtmIssues.length > 0 && !options.force) {
    return {
      ok: false,
      exitCode: 2,
      fromStage,
      toStage: fromStage,
      approvalStatus: state.approvalStatus,
      activeTaskId: state.activeTaskId,
      message: `${rtmIssues[0].message}（请补齐卡片需求覆盖后再运行 \`sdd propose --finish\`）。`,
      packet: computeActionPacket(projectRoot, state),
    };
  }

  state.stages.explore_clarify.status = 'done';
  state.stages.explore_clarify.approvedAt = state.stages.explore_clarify.approvedAt ?? nowIso;
  if (state.track !== 'fast') {
    state.stages.design.status = 'done';
    state.stages.design.approvedAt = state.stages.design.approvedAt ?? nowIso;
    state.stages.decompose.status = 'doing';
    state.stage = 'decompose';
  }
  state.approvalStatus = 'waiting_human_approval';

  const forceNote =
    options.force && options.reason
      ? { handoff: `[Force Override @ propose] ${options.reason.trim()}` }
      : undefined;
  writeChangeState(projectRoot, state, forceNote, nowIso);
  const packet = computeActionPacket(projectRoot, state);

  return {
    ok: true,
    exitCode: 2,
    fromStage,
    toStage: state.stage,
    approvalStatus: state.approvalStatus,
    activeTaskId: null,
    message: `提案 [${state.changeId}] 完整蓝图已就绪并进入编码前审核门（共 ${state.tasks.length} 张任务卡）。请向用户展示方案摘要，用户确认后运行 \`sdd advance --approve\`（或 \`/sdd-apply\`）开始受控编码！`,
    packet,
  };
}

/**
 * 对标 OpenSpec `/opsx:apply` 的单卡一键打卡推进器（`sdd done [taskId] [--run-verify]`）：
 * 将单张任务卡原本繁琐的 3 次 `sdd advance` 浓缩为 1 条命令，同时完整执行：
 * 1. 可选运行 `verifyCmd` 并记录 `verifiedAt`；
 * 2. 扫描测试真实性（拦截 `.only` 与空壳测试）及文件 `sha256` 越界/防篡改快照；
 * 3. 自动将 `03-tasks.md` 中对应任务行的 `- [ ]` 勾选为 `- [x]`；
 * 4. 锁定本卡文件哈希快照并自动激活下一张任务卡（全部完成则进入 `verify`）。
 */
export function completeTaskCardOneStep(
  projectRoot: string,
  options: {
    changeId?: string;
    taskId?: string;
    runVerify?: boolean;
    force?: boolean;
    reason?: string;
    nowIso?: string;
  } = {}
): AdvanceResult {
  const state = readChangeState(projectRoot, options.changeId);
  const fromStage = state.stage;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const language = getArtifactLanguage(projectRoot);

  const attention = (message: string): AdvanceResult => ({
    ok: false,
    exitCode: 2,
    fromStage,
    toStage: fromStage,
    approvalStatus: state.approvalStatus,
    activeTaskId: state.activeTaskId,
    message,
    packet: computeActionPacket(projectRoot, state),
  });

  if (options.force && !options.reason?.trim()) {
    return attention('使用 `--force` 强制完成任务卡时，必须提供 `--reason "<放行原因>"`。');
  }

  if (state.stage !== 'implement') {
    return attention(
      `当前阶段为 [${state.stage}]，不处于 implement 编码阶段。若蓝图已获用户确认，请先运行 \`sdd advance --approve\`。`
    );
  }

  const synced = scanAndSyncTaskCards(changeDir, state.tasks);
  if (synced.errors.length > 0) {
    return attention(
      `任务卡 Frontmatter 同步报错：${synced.errors.map((e) => `${e.file}: ${e.message}`).join('; ')}`
    );
  }
  if (synced.tasks.length > 0) {
    state.tasks = synced.tasks;
  }

  const targetTask = options.taskId
    ? state.tasks.find((t) => t.id === options.taskId && isPendingInPhase(t, state.activePhase))
    : (state.tasks.find((t) => t.id === state.activeTaskId && isPendingInPhase(t, state.activePhase)) ??
      state.tasks.find((t) => isPendingInPhase(t, state.activePhase)));

  if (!targetTask) {
    return attention(
      options.taskId
        ? `未找到第 ${state.activePhase} 期中待执行的任务卡 "${options.taskId}"。`
        : `第 ${state.activePhase} 期已无待执行任务卡，请运行 \`sdd advance\` 进入验收。`
    );
  }

  // 先切至 review 待检态以触发 checker 的测试真实性扫描与越界雷达
  state.activeTaskId = targetTask.id;
  targetTask.status = 'doing';
  targetTask.subSteps.code = 'done';
  targetTask.subSteps.test = 'done';
  targetTask.subSteps.review = 'doing';
  writeChangeState(projectRoot, state, undefined, nowIso);

  const checkRes = runSoftCheck(projectRoot, {
    changeId: state.changeId,
    runVerify: options.runVerify,
  });
  const blocking = checkRes.report.issues.filter(
    (i) =>
      i.code === 'OUT_OF_SCOPE_EDIT' ||
      i.code === 'INVALID_FRONTMATTER' ||
      i.code === 'VERIFY_CMD_FAILED' ||
      i.code === 'TAUTOLOGICAL_ASSERTION' ||
      i.code === 'TRIVIAL_VERIFY_CMD' ||
      (i.code === 'FAKE_OR_SKIPPED_TEST' && i.level === 'error')
  );

  if (blocking.length > 0 && !options.force) {
    return attention(
      `任务卡 [${targetTask.id}] 未通过一键打卡门禁：\n${blocking.map((b) => `- [${b.code}] ${b.message}`).join('\n')}`
    );
  }

  if (options.runVerify) {
    const refreshed = readChangeState(projectRoot, state.changeId).tasks.find(
      (t) => t.id === targetTask.id
    );
    targetTask.verifiedAt = nowIso;
    if (refreshed?.verifyReceipt) {
      targetTask.verifyReceipt = refreshed.verifyReceipt;
    }
  }
  targetTask.subSteps.review = 'done';
  targetTask.status = 'done';

  // 自动勾选 03-tasks.md 中的复选框 `- [ ] ... T01` -> `- [x] ... T01`
  const tasksIdxPath = join(changeDir, '03-tasks.md');
  if (existsSync(tasksIdxPath)) {
    const idxRaw = readFileSync(tasksIdxPath, 'utf8');
    const idEsc = targetTask.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const boxRe = new RegExp(`^(\\s*-\\s*)\\[ \\]([^\\n]*\\b${idEsc}\\b)`, 'gm');
    const idxUpdated = idxRaw.replace(boxRe, '$1[x]$2');
    if (idxUpdated !== idxRaw) {
      writeFileSync(tasksIdxPath, idxUpdated, 'utf8');
    }
  }

  const gitState = inspectGitModifiedFiles(projectRoot);
  lockCompletedTaskSnapshot(
    projectRoot,
    state.changeId,
    targetTask,
    checkRes.report.modifiedFiles,
    gitState.available
  );

  const nextTask = state.tasks.find((t) => isPendingInPhase(t, state.activePhase)) ?? null;
  let doneMsg = '';
  if (nextTask) {
    nextTask.status = 'doing';
    nextTask.subSteps.code = 'doing';
    state.activeTaskId = nextTask.id;
    const curDirty = gitState.available
      ? gitState.files
      : detectNonGitModifiedFiles(projectRoot, state.changeId).files;
    captureTaskBaseline(projectRoot, state.changeId, nextTask, curDirty, gitState.available, {
      overwrite: true,
    });
    doneMsg = `✓ 任务卡 [${targetTask.id}] 已一键通过验证并锁定快照！自动进入下一张卡 [${nextTask.id}: ${nextTask.title}]。`;
  } else {
    state.stages.implement.status = 'done';
    state.stage = 'verify';
    state.approvalStatus = 'working';
    state.activeTaskId = null;
    state.stages.verify.status = 'doing';
    ensureStageArtifactExists(changeDir, state.title, 'verify', language);
    doneMsg = `✓ 任务卡 [${targetTask.id}] 完成！第 ${state.activePhase} 期全部任务已收官，进入本地沙箱验收阶段 [verify]。`;
  }

  const forceNote =
    options.force && options.reason
      ? { handoff: `[Force Override @ ${targetTask.id}/done] ${options.reason.trim()}` }
      : undefined;
  writeChangeState(projectRoot, state, forceNote, nowIso);
  const packet = computeActionPacket(projectRoot, state);

  return {
    ok: true,
    exitCode: 0,
    fromStage,
    toStage: state.stage,
    approvalStatus: state.approvalStatus,
    activeTaskId: state.activeTaskId,
    message: doneMsg,
    packet,
  };
}

/**
 * 执行单卡无损手术回滚（`sdd revert-card [--note "..."]`）：
 * 1. 基于 `sandbox.ts` 将当前激活任务卡开工以来的净增量改动字节级无损还原（严保卡前用户脏文件与前序已完成卡代码）；
 * 2. 重置当前任务卡子步回 `code: doing` 并重新捕获干净基线；
 * 3. 自动将本次探索失败原因带文件作用域标签追加写入 `context-digest.md` 第 2 节（Dead-ends），防止压缩后重走死路！
 */
export function revertCardWorkflow(
  projectRoot: string,
  options: {
    changeId?: string;
    deadEndNote?: string;
    explicitScope?: string;
    nowIso?: string;
  } = {}
): {
  ok: true;
  changeId: string;
  revert: RevertCardResult;
  recordedDeadEnd: string;
  packet: ActionPacket;
} {
  const state = readChangeState(projectRoot, options.changeId);
  const nowIso = options.nowIso ?? new Date().toISOString();

  if (state.stage !== 'implement') {
    throw new SddCliError(
      'REVERT_NOT_IN_IMPLEMENT',
      `当前处于阶段 [${state.stage}]，仅在 implement 阶段支持执行单卡回滚 (sdd revert-card)。`,
      { exitCode: 2, target: state.stage }
    );
  }

  const activeTask =
    state.tasks.find((t) => t.id === state.activeTaskId && isPendingInPhase(t, state.activePhase)) ??
    state.tasks.find((t) => isPendingInPhase(t, state.activePhase)) ??
    null;

  if (!activeTask) {
    throw new SddCliError(
      'NO_ACTIVE_TASK_TO_REVERT',
      `当前变更 [${state.changeId}] 没有待执行的活动任务卡可供回滚。`,
      { exitCode: 2 }
    );
  }

  const gitState = inspectGitModifiedFiles(projectRoot);
  const currentDirty = gitState.available
    ? gitState.files
    : detectNonGitModifiedFiles(projectRoot, state.changeId).files;

  const rawReason =
    options.deadEndNote?.trim() ||
    '探索方案未达预期，执行单卡回滚重置（请补充具体踩坑原因）';
  const recordedDeadEnd = formatAutoScopedDeadEnd(
    rawReason,
    state,
    currentDirty,
    options.explicitScope
  );

  const revert = revertTaskCardDelta(
    projectRoot,
    state.changeId,
    activeTask,
    currentDirty,
    gitState.available
  );

  activeTask.status = 'doing';
  activeTask.subSteps = { code: 'doing', test: 'todo', review: 'todo' };
  delete activeTask.verifiedAt;
  delete activeTask.verifyReceipt;

  const afterGit = inspectGitModifiedFiles(projectRoot);
  const afterDirty = afterGit.available
    ? afterGit.files
    : detectNonGitModifiedFiles(projectRoot, state.changeId).files;
  captureTaskBaseline(projectRoot, state.changeId, activeTask, afterDirty, afterGit.available, {
    overwrite: true,
  });

  writeChangeState(projectRoot, state, { deadEnd: recordedDeadEnd }, nowIso);
  const packet = computeActionPacket(projectRoot, state);

  return {
    ok: true,
    changeId: state.changeId,
    revert,
    recordedDeadEnd,
    packet,
  };
}
