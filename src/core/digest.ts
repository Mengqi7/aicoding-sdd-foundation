/**
 * @file src/core/digest.ts
 * @description 双区抗压缩记忆胶囊引擎（`context-digest.md`）与无状态跨会话交接包生成器（`sdd handoff`）。
 *
 * 设计要点：
 * 1. 自动刷新区（Zone 1 - GENERATED）：每次状态变更时从 `state.json` 实时生成，展示简洁的本期与全量进度计数。
 * 2. 持久记忆区（Zone 2 - NOTES）：
 *    - `Key Decisions` 与 `Dead-ends` 属于跨会话核心资产，**永不自动截断丢弃**；
 *    - `Open Notes / Next Handoff` 属于短期交接流水，采用**有界滚动窗口（默认保留最近 5 条）**，
 *      防止早期已过期的临时交接备注（如“T03 暂未接通登录”）误导后续卡片。
 * 3. 软水位监测：同时监控行数（>80 行）与字符数（>3000 字符，兼容中文密度），超限时给出非阻断瘦身提醒。
 * 4. 无状态 `renderHandoffCapsule`：不落盘新状态文件，整合实时脏文件边界状态与最小读取指针，供跨窗口一键接力。
 */

import type { ActionPacket, ArtifactLanguage, ChangeState } from './schema.ts';

export const GENERATED_START = '<!-- GENERATED START -->';
export const GENERATED_END = '<!-- GENERATED END -->';

/** 交接备注滚动窗口保留上限（保留最新 5 条，淘汰过期单卡流水） */
const MAX_ROLLING_HANDOFF_NOTES = 5;
/** 软水位线阈值：超过 80 行或 3,000 个 Unicode 字符时发出软提醒 */
export const DIGEST_MAX_LINES = 80;
export const DIGEST_MAX_CHARS = 3000;

const DIGEST_COPY = {
  en: {
    title: 'Context Digest',
    change: 'Change',
    track: 'Track',
    phase: 'Phase',
    stage: 'Current Stage',
    approved: 'Approved Specs',
    progress: 'Completed Tasks',
    scope: 'Active Write Scope',
    task: 'Task',
    none: '(none)',
    pending: '(none yet)',
    sections: ['## 1. Key Decisions', '## 2. Dead-ends', '## 3. Open Notes / Next Handoff'],
  },
  'zh-CN': {
    title: '上下文摘要',
    change: '变更',
    track: '轨道',
    phase: '分期',
    stage: '当前阶段',
    approved: '已批准产物',
    progress: '已完成任务',
    scope: '当前写入范围',
    task: '任务',
    none: '（无）',
    pending: '（暂无记录）',
    sections: ['## 1. 关键决策', '## 2. 已排除的死路', '## 3. 交接备注'],
  },
};

/** 统计当前分期与全量已登记任务卡的完成进度 */
export function getTaskProgress(state: ChangeState): {
  currentPhase: { done: number; registered: number };
  allRegistered: { done: number; registered: number };
} {
  const phaseTasks = state.tasks.filter((task) => task.phase === state.activePhase);
  return {
    currentPhase: {
      done: phaseTasks.filter((task) => task.status === 'done').length,
      registered: phaseTasks.length,
    },
    allRegistered: {
      done: state.tasks.filter((task) => task.status === 'done').length,
      registered: state.tasks.length,
    },
  };
}

/** `sdd note` 追加笔记入参 */
export interface NoteAppendInput {
  decision?: string;
  deadEnd?: string;
  handoff?: string;
}

/** 摘要体积水位检测结果 */
export interface DigestWaterlineStatus {
  exceeded: boolean;
  lineCount: number;
  charCount: number;
}

/**
 * 检测 `context-digest.md` 是否超过推荐的上下文预算水位线。
 */
export function inspectDigestWaterline(content: string): DigestWaterlineStatus {
  const normalized = content.replace(/\r\n/g, '\n');
  const lineCount = normalized ? normalized.split('\n').length : 0;
  const charCount = Array.from(normalized).length;
  return {
    exceeded: lineCount > DIGEST_MAX_LINES || charCount > DIGEST_MAX_CHARS,
    lineCount,
    charCount,
  };
}

/**
 * 根据最新 `ChangeState` 渲染顶部自动刷新区块（GENERATED block）。
 */
export function renderGeneratedBlock(
  state: ChangeState,
  language: ArtifactLanguage = 'en'
): string {
  const copy = DIGEST_COPY[language];
  const activeTask =
    state.stage === 'implement'
      ? state.tasks.find((t) => t.id === state.activeTaskId)
      : undefined;
  const totalTasks = state.tasks.length;

  let stageDesc: string = state.stage;
  if (state.stage === 'implement' && activeTask) {
    const activeSubStep =
      activeTask.subSteps.code !== 'done'
        ? 'code'
        : activeTask.subSteps.test !== 'done'
          ? 'test'
          : 'review';
    stageDesc = `implement (${copy.task} ${activeTask.id}/${totalTasks || '?'}: ${activeTask.title} [${activeSubStep}])`;
  } else if (state.approvalStatus === 'waiting_human_approval') {
    stageDesc = `${state.stage} [WAITING_HUMAN_APPROVAL]`;
  }

  const approvedSpecs: string[] = [];
  for (const [, entry] of Object.entries(state.stages)) {
    if (entry.status === 'done' && entry.artifact) {
      approvedSpecs.push(`\`${entry.artifact}\``);
    }
  }

  const { currentPhase, allRegistered } = getTaskProgress(state);
  const activeScope = activeTask
    ? activeTask.writeScope.map((p) => `\`${p}\``).join(', ')
    : copy.none;

  return [
    GENERATED_START,
    `- **${copy.change}**: \`${state.changeId}\` (${state.title})`,
    `- **${copy.track}**: ${state.track} | **${copy.phase}**: ${state.activePhase} | **${copy.stage}**: ${stageDesc}`,
    `- **${copy.approved}**: ${approvedSpecs.length > 0 ? approvedSpecs.join(', ') : copy.pending}`,
    `- **${copy.progress}**: ${language === 'zh-CN' ? '本期' : 'Current phase'} ${currentPhase.done}/${currentPhase.registered} | ${language === 'zh-CN' ? '全部已登记' : 'All registered'} ${allRegistered.done}/${allRegistered.registered}`,
    `- **${copy.scope}**: ${activeScope}`,
    GENERATED_END,
  ].join('\n');
}

/**
 * 为新建变更生成初始 `context-digest.md` 全文。
 */
export function createInitialDigest(
  state: ChangeState,
  language: ArtifactLanguage = 'en'
): string {
  const copy = DIGEST_COPY[language];
  return [
    `# ${copy.title}: ${state.changeId}`,
    renderGeneratedBlock(state, language),
    '',
    ...copy.sections.flatMap((section) => [section, `- ${copy.pending}`, '']),
  ].join('\n');
}

/**
 * 刷新现有 `context-digest.md` 的 GENERATED 头部，同时保留人工/AI 决策与死路记录，
 * 并对第 3 节（交接备注）应用有界滚动窗口淘汰过期的旧流水。
 */
export function updateDigestContent(
  existingContent: string,
  state: ChangeState,
  notes?: NoteAppendInput,
  language: ArtifactLanguage = 'en'
): string {
  // 尊重既有文件已使用的标题语言，避免切换全局配置时将半中文半英文拼进同一份摘要
  const existingLanguage: ArtifactLanguage = /^# 上下文摘要:/m.test(existingContent)
    ? 'zh-CN'
    : /^# Context Digest:/m.test(existingContent)
      ? 'en'
      : language;
  const copy = DIGEST_COPY[existingLanguage];
  let content = existingContent
    ? existingContent.replace(/\r\n/g, '\n')
    : createInitialDigest(state, existingLanguage);

  const newGenerated = renderGeneratedBlock(state, existingLanguage);
  const startIdx = content.search(/^<!-- GENERATED START(?::[^\n]*)? -->$/m);
  const endIdx = content.indexOf(GENERATED_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    content =
      content.slice(0, startIdx) +
      newGenerated +
      content.slice(endIdx + GENERATED_END.length);
  } else {
    content = `# ${copy.title}: ${state.changeId}\n${newGenerated}\n\n` + content;
  }

  if (notes?.decision?.trim()) {
    content = appendBulletToSection(content, copy.sections[0], notes.decision.trim());
  }
  if (notes?.deadEnd?.trim()) {
    content = appendBulletToSection(content, copy.sections[1], notes.deadEnd.trim());
  }
  if (notes?.handoff?.trim()) {
    content = appendBulletToSection(
      content,
      copy.sections[2],
      notes.handoff.trim(),
      MAX_ROLLING_HANDOFF_NOTES
    );
  }

  return content.endsWith('\n') ? content : `${content}\n`;
}

/**
 * 向指定二级标题章节末尾追加列表项；若设置了 `maxBullets`（用于交接备注区），则自动滚动保留最新 N 条。
 */
function appendBulletToSection(
  content: string,
  sectionPrefix: string,
  bulletText: string,
  maxBullets?: number
): string {
  const lines = content.split('\n');
  const headerIdx = lines.findIndex((l) => l.trim().startsWith(sectionPrefix));
  const formattedBullet = bulletText.startsWith('- ') ? bulletText : `- ${bulletText}`;

  if (headerIdx === -1) {
    return `${content.trimEnd()}\n\n${sectionPrefix}\n${formattedBullet}\n`;
  }

  // 定位当前章节的结束边界（下一个 `## ` 标题或文件末尾）
  let nextHeaderIdx = lines.length;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) {
      nextHeaderIdx = i;
      break;
    }
  }

  // 移除初始占位符（如 `- （暂无记录）` / `- (none yet)`）
  const placeholders = [
    '- (暂无记录)',
    ...Object.values(DIGEST_COPY).map((copy) => `- ${copy.pending}`),
  ];
  for (let i = headerIdx + 1; i < nextHeaderIdx; i++) {
    if (placeholders.includes(lines[i].trim())) {
      lines.splice(i, 1);
      nextHeaderIdx--;
      break;
    }
  }

  // 找到章节末尾最后一个非空行位置插入新条目
  let insertIdx = nextHeaderIdx;
  while (insertIdx > headerIdx + 1 && lines[insertIdx - 1].trim() === '') {
    insertIdx--;
  }
  lines.splice(insertIdx, 0, formattedBullet);
  nextHeaderIdx++;

  // 若启用了有界滚动窗口（仅针对 Section 3 交接备注），裁剪最早的旧条目
  if (maxBullets !== undefined && maxBullets > 0) {
    const bulletIndices: number[] = [];
    for (let i = headerIdx + 1; i < nextHeaderIdx; i++) {
      if (lines[i].trim().startsWith('- ')) {
        bulletIndices.push(i);
      }
    }
    const excess = bulletIndices.length - maxBullets;
    if (excess > 0) {
      for (let k = excess - 1; k >= 0; k--) {
        lines.splice(bulletIndices[k], 1);
      }
    }
  }

  return lines.join('\n');
}

/** `sdd handoff` 实时工作区文件归属分类 */
export interface HandoffDirtySummary {
  gitAvailable: boolean;
  inActiveScope: string[];
  inCompletedScope: string[];
  outOfScope: string[];
}

/**
 * 生成无状态的跨窗口/跨 Agent 会话交接恢复胶囊（`sdd handoff`）。
 * 设计铁律：只输出“状态坐标 + 未提交工作区现场 + 记忆胶囊 + 精确读取指针”，
 * 绝不内联粘贴整份 `02-design.md` 或 `SKILL.md`，防止新会话执行 `sdd next` 时双倍灌入上下文。
 */
export function renderHandoffCapsule(
  state: ChangeState,
  packet: ActionPacket,
  digestContent: string,
  dirty: HandoffDirtySummary
): string {
  const lines: string[] = [
    `# SDD Session Handoff Capsule (${state.changeId})`,
    '',
    '## 1. 当前精确坐标',
    `- **变更**: \`${state.changeId}\` — ${state.title}`,
    `- **轨道 / 分期 / 阶段**: \`${state.track}\` | Phase \`${state.activePhase}\` | Stage \`${state.stage}\` (\`${state.approvalStatus}\`)`,
    `- **任务进度**: 本期 ${packet.taskProgress.currentPhase.done}/${packet.taskProgress.currentPhase.registered} | 全部已登记 ${packet.taskProgress.allRegistered.done}/${packet.taskProgress.allRegistered.registered}`,
  ];

  if (packet.activeTask) {
    lines.push(
      `- **当前激活任务卡**: \`${packet.activeTask.id}\` (${packet.activeTask.title}) — 子步 \`[${packet.activeTask.currentSubStep}]\``,
      `- **本卡允许写入范围**: ${packet.activeTask.writeScope.map((s) => `\`${s}\``).join(', ')}`,
      `- **本卡验证命令**: \`${packet.activeTask.verifyCmd}\`${packet.activeTask.verifiedAt ? ` (上次实测通过: ${packet.activeTask.verifiedAt})` : ' (尚未登记实测凭证)'}`
    );
  }

  lines.push('', '## 2. 工作区未提交改动现场');
  if (!dirty.gitAvailable && dirty.inActiveScope.length === 0 && dirty.outOfScope.length === 0) {
    lines.push('- 当前目录未启用 Git（无未提交快照差异，接手后请优先核对文件范围）。');
  } else {
    lines.push(
      `- **本卡范围内改动 (${dirty.inActiveScope.length})**: ${dirty.inActiveScope.length > 0 ? dirty.inActiveScope.map((f) => `\`${f}\``).join(', ') : '无'}`,
      `- **前序已完成卡保留改动 (${dirty.inCompletedScope.length})**: ${dirty.inCompletedScope.length > 0 ? dirty.inCompletedScope.map((f) => `\`${f}\``).join(', ') : '无'}`,
      `- **越界或未认领改动 (${dirty.outOfScope.length})**: ${dirty.outOfScope.length > 0 ? dirty.outOfScope.map((f) => `\`${f}\``).join(', ') : '无'}`
    );
  }

  const readTargets =
    packet.contextSelectors && packet.contextSelectors.length > 0
      ? [
          ...packet.requiredContextFiles.filter((f) => !f.endsWith('/02-design.md')),
          ...packet.contextSelectors,
        ]
      : packet.requiredContextFiles;

  lines.push(
    '',
    '## 3. 新窗口一键恢复指令（直接复制发给新 Agent）',
    '> 请接手当前 SDD 变更：先在终端运行 `sdd next` 获取当前阶段内置执行规程，仅按需读取以下最小上下文切片，严禁重走下方已排除的死路：',
    ...readTargets.map((t) => `- \`${t}\``),
    '',
    '## 4. 跨会话核心记忆（Decisions & Dead-ends）',
    digestContent.trim()
  );

  return lines.join('\n') + '\n';
}
