/**
 * @file src/core/navigator.ts
 * @description Stage and single-card micro-loop navigation engine (`sdd next` & `sdd advance`).
 *              Implements progressive context loading, dual-mode Skill path resolution,
 *              Fast Track auto-card synthesis, human approval checkpoints, and `--back-to` / `--skip-to`.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeRelPath,
  VALID_STAGES,
  type ActionPacket,
  type ChangeState,
  type StageName,
  type SubStepName,
  type TaskStateItem,
} from './schema.ts';
import { scanAndSyncTaskCards } from './frontmatter.ts';
import {
  getChangeDir,
  readChangeState,
  renderDesignTemplate,
  renderSummaryTemplate,
  renderTaskCardTemplate,
  renderTasksIndexTemplate,
  renderVerifyReportTemplate,
  writeChangeState,
} from './workspace.ts';
const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(CURRENT_DIR, '..', '..');

/**
 * Resolves a Skill's relative path using dual-mode resolution (Rule 6.4):
 * 1. Consumer project local override (if explicitly installed): `.agents/skills/<skillName>/SKILL.md`
 * 2. Internal bundled plugin skill path: `skills/<skillName>/SKILL.md`
 */
export function resolveSkillRelPath(projectRoot: string, skillName: string): string {
  const consumerPath = `.agents/skills/${skillName}/SKILL.md`;
  if (existsSync(join(projectRoot, consumerPath))) {
    return consumerPath;
  }
  return `skills/${skillName}/SKILL.md`;
}

/**
 * Reads the internal stage skill protocol content directly from the bundled plugin package
 * so the host AI receives the exact stage instructions inline without exposing 10 sub-skills
 * in the user's global skill menu.
 */
export function loadBundledSkillProtocols(
  projectRoot: string,
  skillNames: string[]
): string {
  const blocks: string[] = [];
  for (const name of skillNames) {
    const consumerFile = join(projectRoot, '.agents', 'skills', name, 'SKILL.md');
    const bundledFile = join(PLUGIN_ROOT, 'skills', name, 'SKILL.md');
    const targetFile = existsSync(consumerFile) ? consumerFile : bundledFile;
    if (existsSync(targetFile)) {
      const raw = readFileSync(targetFile, 'utf8');
      // Strip YAML frontmatter to keep inline protocol compact and clean
      const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
      blocks.push(`<!-- INTERNAL-STAGE-PROTOCOL: ${name} -->\n${body}`);
    }
  }
  return blocks.join('\n\n---\n\n');
}

/**
 * Determines the current micro-step (`code` | `test` | `review`) of an active task card.
 */
export function getActiveSubStep(task: TaskStateItem): SubStepName {
  if (task.subSteps.code !== 'done') return 'code';
  if (task.subSteps.test !== 'done') return 'test';
  return 'review';
}

/**
 * Computes the progressive `ActionPacket` for `sdd next` without mutating files.
 */
export function computeActionPacket(
  projectRoot: string,
  state: ChangeState
): ActionPacket {
  const changePrefix = normalizeRelPath(`.sdd/changes/${state.changeId}`);
  const digestRel = `${changePrefix}/context-digest.md`;
  const projectContextRel = '.sdd/project-context.md';

  const activeTaskItem =
    state.stage === 'implement'
      ? (state.tasks.find((t) => t.id === state.activeTaskId) ??
        state.tasks.find((t) => t.status !== 'done' && t.status !== 'skipped') ??
        null)
      : null;

  let activeSkillNames: string[] = [];
  let requiredContextFiles: string[] = [];
  let instruction = '';
  let humanCheckpointPrompt: string | null = null;

  switch (state.stage) {
    case 'explore_clarify': {
      activeSkillNames = ['sdd-explore', 'sdd-clarify'];
      requiredContextFiles = [
        projectContextRel,
        digestRel,
        `${changePrefix}/01-explore-and-req.md`,
      ];
      if (state.approvalStatus === 'waiting_human_approval') {
        humanCheckpointPrompt =
          '请向用户展示《阶段决策确认卡 1：存量影响面、需求澄清决策与推荐轨道》，待用户确认后运行 `npx sdd advance --approve`。';
        instruction = `当前处于 [explore_clarify] 人工确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请按需读取 `sdd-explore` 与 `sdd-clarify` Skill，扫描存量调用链并向用户澄清关键模糊点（最多3~5问），将结果写入 `01-explore-and-req.md`，完成后运行 `npx sdd advance` 进入人工确认。';
      }
      break;
    }

    case 'design': {
      activeSkillNames = ['sdd-design-arch', 'sdd-design-ui'];
      requiredContextFiles = [
        projectContextRel,
        digestRel,
        `${changePrefix}/01-explore-and-req.md`,
        `${changePrefix}/02-design.md`,
      ];
      if (state.approvalStatus === 'waiting_human_approval') {
        humanCheckpointPrompt =
          '请向用户展示《阶段决策确认卡 2：架构选型、模块变更表、API/数据契约与UI状态矩阵摘要》，待用户确认后运行 `npx sdd advance --approve`。';
        instruction = `当前处于 [design] 人工确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请读取 `sdd-design-arch`（若涉及前端则同时读取 `sdd-design-ui`），基于已批准的 `01-explore-and-req.md` 编写 `02-design.md`，完成后运行 `npx sdd advance` 请求人工审核。';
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
          '请向用户展示《阶段决策确认卡 3：分期计划、原子任务卡列表（含各自修改文件范围与验证命令）》，待用户确认后运行 `npx sdd advance --approve` 进入单卡微循环编码。';
        instruction = `当前处于 [decompose] 人工确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请读取 `sdd-task-decompose` Skill，将设计拆解为单次上下文可完成（1~4个文件）的独立任务卡 `.sdd/changes/<id>/tasks/T*.md`（含 YAML Frontmatter）并更新 `03-tasks.md`，完成后运行 `npx sdd check` 和 `npx sdd advance`。';
      }
      break;
    }

    case 'implement': {
      if (!activeTaskItem) {
        activeSkillNames = ['sdd-sandbox-verify'];
        requiredContextFiles = [digestRel];
        instruction = '所有任务卡均已完成，请运行 `npx sdd advance` 进入 `verify` 阶段。';
        break;
      }

      const subStep = getActiveSubStep(activeTaskItem);
      const taskCardRel = `${changePrefix}/${normalizeRelPath(activeTaskItem.file)}`;

      const referenceSpecRel =
        state.stages.design.status === 'skipped'
          ? `${changePrefix}/01-explore-and-req.md`
          : `${changePrefix}/02-design.md`;

      if (subStep === 'code') {
        activeSkillNames = ['sdd-implement'];
        requiredContextFiles = [
          digestRel,
          taskCardRel,
          referenceSpecRel,
        ];
        instruction = `正在执行任务卡 [${activeTaskItem.id}: ${activeTaskItem.title}] 的 [code (受控编码)] 步。请仅读取上述上下文切片，在允许范围 (${activeTaskItem.writeScope.join(', ')}) 内编写代码；若遇死路立即用 \`npx sdd note --dead-end "..."\` 记录。写完代码后运行 \`npx sdd advance\` 进入单测步。`;
      } else if (subStep === 'test') {
        activeSkillNames = ['sdd-test'];
        requiredContextFiles = [digestRel, taskCardRel];
        instruction = `正在执行任务卡 [${activeTaskItem.id}: ${activeTaskItem.title}] 的 [test (契约真测试)] 步。请读取 \`sdd-test\` Skill，针对契约编写并运行验证命令 \`${activeTaskItem.verifyCmd}\`（严禁空断言与假 Mock），通过后运行 \`npx sdd advance\` 进入审查步。`;
      } else {
        activeSkillNames = ['sdd-code-review'];
        requiredContextFiles = [
          digestRel,
          taskCardRel,
          referenceSpecRel,
        ];
        instruction = `正在执行任务卡 [${activeTaskItem.id}: ${activeTaskItem.title}] 的 [review (契约与越界审查)] 步。请先运行 \`npx sdd check\` 检查是否越界，并对照 \`sdd-code-review\` 进行四维审查；确认无误后运行 \`npx sdd advance\` 完成本卡并切换下一张卡。`;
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
        humanCheckpointPrompt =
          '请向用户展示《阶段决策确认卡 4：全量测试与本地沙箱真实环境探测报告》，待用户最终验收确认后运行 `npx sdd advance --approve` 进入归档。';
        instruction = `当前处于 [verify] 最终验收确认门。${humanCheckpointPrompt}`;
      } else {
        instruction =
          '请读取 `sdd-sandbox-verify` Skill，执行全量测试并在本地真实沙箱环境中拉起验证，将实测输出写入 `04-verify-report.md`，完成后运行 `npx sdd advance` 请求人工最终验收。';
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
      instruction =
        '请读取 `sdd-archive` Skill，汇总本次变更成果写入 `05-summary.md`，将通用决策与避坑经验沉淀至 `.sdd/project-context.md`，最后运行 `npx sdd advance` 完成归档。';
      break;
    }

    case 'archived': {
      activeSkillNames = [];
      requiredContextFiles = [`${changePrefix}/05-summary.md`];
      instruction = `变更 [${state.changeId}] 已圆满归档完成。如需开启新需求，请运行 \`npx sdd start "<新需求标题>"\`。`;
      break;
    }
  }

  const activeSkillPaths = activeSkillNames.map((name) =>
    resolveSkillRelPath(projectRoot, name)
  );
  const activeSkillProtocol =
    state.approvalStatus === 'waiting_human_approval'
      ? undefined
      : loadBundledSkillProtocols(projectRoot, activeSkillNames) || undefined;

  return {
    ok: true,
    changeId: state.changeId,
    track: state.track,
    stage: state.stage,
    approvalStatus: state.approvalStatus,
    activePhase: state.activePhase,
    activeTask: activeTaskItem
      ? {
          id: activeTaskItem.id,
          title: activeTaskItem.title,
          currentSubStep: getActiveSubStep(activeTaskItem),
          writeScope: activeTaskItem.writeScope,
          verifyCmd: activeTaskItem.verifyCmd,
        }
      : null,
    activeSkillPaths,
    activeSkillProtocol,
    requiredContextFiles,
    instruction,
    humanCheckpointPrompt,
  };
}

export interface AdvanceOptions {
  changeId?: string;
  approve?: boolean;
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
 * Advances or rewinds the workflow state machine (`sdd advance`).
 */
export function advanceWorkflow(
  projectRoot: string,
  options: AdvanceOptions = {}
): AdvanceResult {
  const state = readChangeState(projectRoot, options.changeId);
  const fromStage = state.stage;
  const nowIso = options.nowIso ?? new Date().toISOString();
  const changeDir = getChangeDir(projectRoot, state.changeId);

  // 0. Handle Epic Track rolling phase progression (`--next-phase`)
  if (options.nextPhase) {
    const prevPhase = state.activePhase;
    state.activePhase = prevPhase + 1;
    state.stage = 'decompose';
    state.approvalStatus = 'working';
    state.activeTaskId = null;
    state.stages.decompose.status = 'doing';
    ensureStageArtifactExists(changeDir, state.title, 'decompose');
    const reasonText =
      options.reason?.trim() ||
      `Completed Phase ${prevPhase}, rolling into Phase ${state.activePhase} decomposition`;
    writeChangeState(projectRoot, state, {
      handoff: `[Epic Phase Roll ${prevPhase} -> ${state.activePhase}] ${reasonText}`,
    });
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

  // 1. Handle explicit rollback / re-plan (`--back-to`)
  if (options.backTo) {
    if (!VALID_STAGES.includes(options.backTo)) {
      throw new Error(`INVALID_STAGE: Unknown stage "${options.backTo}".`);
    }
    const reasonText = options.reason?.trim() || `Re-opened stage ${options.backTo}`;
    state.stage = options.backTo;
    state.approvalStatus = 'working';
    if (options.backTo !== 'archived') {
      state.stages[options.backTo].status = 'doing';
    }
    ensureStageArtifactExists(changeDir, state.title, options.backTo);
    writeChangeState(projectRoot, state, {
      handoff: `[Rollback ${fromStage} -> ${options.backTo}] ${reasonText}`,
    });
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

  // 2. Handle explicit skip (`--skip-to`)
  if (options.skipTo) {
    if (!VALID_STAGES.includes(options.skipTo)) {
      throw new Error(`INVALID_STAGE: Unknown stage "${options.skipTo}".`);
    }
    const reasonText = options.reason?.trim() || `User skipped to ${options.skipTo}`;
    if (fromStage !== 'archived' && state.stages[fromStage].status !== 'done') {
      state.stages[fromStage].status = 'skipped';
    }
    state.stage = options.skipTo;
    state.approvalStatus = options.skipTo === 'implement' || options.skipTo === 'archive' ? 'approved' : 'working';
    if (options.skipTo !== 'archived') {
      state.stages[options.skipTo].status = 'doing';
    }
    ensureStageArtifactExists(changeDir, state.title, options.skipTo);
    if (options.skipTo === 'implement') {
      activateTasksForImplement(changeDir, state);
    }
    writeChangeState(projectRoot, state, {
      decision: `[Skip ${fromStage} -> ${options.skipTo}] ${reasonText}`,
    });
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

  // 3. Standard stage / micro-loop progression
  if (
    state.stage === 'explore_clarify' ||
    state.stage === 'design' ||
    state.stage === 'decompose' ||
    state.stage === 'verify'
  ) {
    // If in decompose, always sync task cards from tasks/*.md first
    if (state.stage === 'decompose') {
      const synced = scanAndSyncTaskCards(changeDir, state.tasks);
      if (synced.errors.length > 0) {
        const errMsg = synced.errors.map((e) => `${e.file}: ${e.message}`).join('; ');
        throw new Error(`INVALID_TASK_CARDS: ${errMsg}`);
      }
      state.tasks = synced.tasks;
    }

    if (!options.approve) {
      state.approvalStatus = 'waiting_human_approval';
      writeChangeState(projectRoot, state);
      const packet = computeActionPacket(projectRoot, state);
      return {
        ok: true,
        exitCode: 2, // EXIT_ATTENTION: waiting for human confirmation
        fromStage,
        toStage: state.stage,
        approvalStatus: state.approvalStatus,
        activeTaskId: state.activeTaskId,
        message: `阶段 [${state.stage}] 产物已就绪，已进入 waiting_human_approval。请向用户展示确认卡，用户确认后运行 \`sdd advance --approve\`。`,
        packet,
      };
    }

    // Human approved (`--approve`)
    state.stages[state.stage].status = 'done';
    state.stages[state.stage].approvedAt = nowIso;

    if (state.stage === 'explore_clarify') {
      if (state.track === 'fast') {
        // Rule 6.1: Fast Track auto-synthesizes T01 if no task card exists and enters implement directly
        state.stages.design.status = 'skipped';
        state.stages.decompose.status = 'skipped';
        state.stage = 'implement';
        state.approvalStatus = 'approved';
        state.stages.implement.status = 'doing';
        activateTasksForImplement(changeDir, state);
      } else {
        state.stage = 'design';
        state.approvalStatus = 'working';
        state.stages.design.status = 'doing';
        ensureStageArtifactExists(changeDir, state.title, 'design');
      }
    } else if (state.stage === 'design') {
      state.stage = 'decompose';
      state.approvalStatus = 'working';
      state.stages.decompose.status = 'doing';
      ensureStageArtifactExists(changeDir, state.title, 'decompose');
    } else if (state.stage === 'decompose') {
      activateTasksForImplement(changeDir, state);
      if (state.tasks.length === 0) {
        throw new Error(
          'EMPTY_TASKS: Cannot enter implement stage with 0 task cards in tasks/*.md.'
        );
      }
      state.stage = 'implement';
      state.approvalStatus = 'approved';
      state.stages.implement.status = 'doing';
    } else if (state.stage === 'verify') {
      state.stage = 'archive';
      state.approvalStatus = 'working';
      state.stages.archive.status = 'doing';
      ensureStageArtifactExists(changeDir, state.title, 'archive');
    }

    writeChangeState(projectRoot, state);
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

  // 4. Inside `implement` stage: advance single-card micro-loop (`code -> test -> review -> next card`)
  if (state.stage === 'implement') {
    // Re-sync in case task card frontmatter writeScope was updated
    const synced = scanAndSyncTaskCards(changeDir, state.tasks);
    if (synced.tasks.length > 0) {
      state.tasks = synced.tasks;
    }

    const activeTask =
      state.tasks.find((t) => t.id === state.activeTaskId) ??
      state.tasks.find((t) => t.status !== 'done' && t.status !== 'skipped') ??
      null;

    if (!activeTask) {
      state.stages.implement.status = 'done';
      state.stage = 'verify';
      state.approvalStatus = 'working';
      state.activeTaskId = null;
      state.stages.verify.status = 'doing';
      ensureStageArtifactExists(changeDir, state.title, 'verify');
      writeChangeState(projectRoot, state);
      const packet = computeActionPacket(projectRoot, state);
      return {
        ok: true,
        exitCode: 0,
        fromStage,
        toStage: state.stage,
        approvalStatus: state.approvalStatus,
        activeTaskId: null,
        message: '所有任务卡已完成，进入 [verify (本地沙箱验证)] 阶段。',
        packet,
      };
    }

    activeTask.status = 'doing';
    state.activeTaskId = activeTask.id;
    const currentSub = getActiveSubStep(activeTask);
    let stepMsg = '';

    if (currentSub === 'code') {
      activeTask.subSteps.code = 'done';
      activeTask.subSteps.test = 'doing';
      stepMsg = `任务卡 [${activeTask.id}] 编码步 (code) 完成，进入测试步 (test)。`;
    } else if (currentSub === 'test') {
      activeTask.subSteps.test = 'done';
      activeTask.subSteps.review = 'doing';
      stepMsg = `任务卡 [${activeTask.id}] 测试步 (test) 完成，进入审查步 (review)。`;
    } else {
      // review finished -> mark task done and advance to next task or verify stage
      activeTask.subSteps.review = 'done';
      activeTask.status = 'done';
      const nextTask =
        state.tasks.find((t) => t.status !== 'done' && t.status !== 'skipped') ?? null;

      if (nextTask) {
        nextTask.status = 'doing';
        nextTask.subSteps.code = 'doing';
        state.activeTaskId = nextTask.id;
        state.activePhase = nextTask.phase;
        stepMsg = `任务卡 [${activeTask.id}] 全部完成！已自动激活下一张任务卡 [${nextTask.id}: ${nextTask.title}]。`;
      } else {
        state.stages.implement.status = 'done';
        state.stage = 'verify';
        state.approvalStatus = 'working';
        state.activeTaskId = null;
        state.stages.verify.status = 'doing';
        ensureStageArtifactExists(changeDir, state.title, 'verify');
        stepMsg = `任务卡 [${activeTask.id}] 完成！全部 ${state.tasks.length} 张任务卡均已清零，进入 [verify (本地沙箱验证)] 阶段。`;
      }
    }

    writeChangeState(projectRoot, state);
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

  // 5. Inside `archive` stage -> finalize to `archived`
  if (state.stage === 'archive') {
    state.stages.archive.status = 'done';
    state.stages.archive.approvedAt = nowIso;
    state.stage = 'archived';
    state.approvalStatus = 'approved';
    state.activeTaskId = null;
    writeChangeState(projectRoot, state);
    const packet = computeActionPacket(projectRoot, state);
    return {
      ok: true,
      exitCode: 0,
      fromStage,
      toStage: 'archived',
      approvalStatus: state.approvalStatus,
      activeTaskId: null,
      message: `变更 [${state.changeId}] 已完成归档！`,
      packet,
    };
  }

  // Already archived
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

/**
 * Ensures the target stage's markdown template file exists on disk when entering that stage.
 */
function ensureStageArtifactExists(
  changeDir: string,
  title: string,
  stage: StageName
): void {
  if (stage === 'design') {
    const p = join(changeDir, '02-design.md');
    if (!existsSync(p)) writeFileSync(p, renderDesignTemplate(title), 'utf8');
  } else if (stage === 'decompose') {
    const p = join(changeDir, '03-tasks.md');
    if (!existsSync(p)) writeFileSync(p, renderTasksIndexTemplate(title), 'utf8');
  } else if (stage === 'verify') {
    const p = join(changeDir, '04-verify-report.md');
    if (!existsSync(p)) writeFileSync(p, renderVerifyReportTemplate(title), 'utf8');
  } else if (stage === 'archive') {
    const p = join(changeDir, '05-summary.md');
    if (!existsSync(p)) writeFileSync(p, renderSummaryTemplate(title), 'utf8');
  }
}

/**
 * Syncs tasks from `tasks/*.md`; if in Fast Track and no task card exists yet,
 * auto-synthesizes `tasks/T01-fast-track.md` (Rule 6.1).
 */
function activateTasksForImplement(changeDir: string, state: ChangeState): void {
  let synced = scanAndSyncTaskCards(changeDir, state.tasks);
  if (synced.tasks.length === 0 && state.track === 'fast') {
    const fastCardPath = join(changeDir, 'tasks', 'T01-fast-track.md');
    if (!existsSync(fastCardPath)) {
      writeFileSync(
        fastCardPath,
        renderTaskCardTemplate('T01', state.title, ['src/', 'tests/'], 'npm test'),
        'utf8'
      );
    }
    synced = scanAndSyncTaskCards(changeDir, state.tasks);
  }
  state.tasks = synced.tasks;
  const firstPending =
    state.tasks.find((t) => t.id === state.activeTaskId && t.status !== 'done') ??
    state.tasks.find((t) => t.status !== 'done' && t.status !== 'skipped') ??
    null;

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
    state.activePhase = firstPending.phase;
  }
}
