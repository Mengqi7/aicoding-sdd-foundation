/**
 * @file src/core/digest.ts
 * @description Two-zone Context Digest engine (`context-digest.md`).
 *              Zone 1 (GENERATED): automatically refreshed from ChangeState on every mutation.
 *              Zone 2 (MANUAL/AI NOTES): preserves Key Decisions, Dead-ends, and Handoff notes across compactions.
 */

import type { ArtifactLanguage, ChangeState } from './schema.ts';

export const GENERATED_START = '<!-- GENERATED START -->';
export const GENERATED_END = '<!-- GENERATED END -->';

const DIGEST_COPY = {
  en: {
    title: 'Context Digest', change: 'Change', track: 'Track', phase: 'Phase',
    stage: 'Current Stage', approved: 'Approved Specs', progress: 'Completed Tasks',
    scope: 'Active Write Scope', task: 'Task', none: '(none)', pending: '(none yet)',
    sections: ['## 1. Key Decisions', '## 2. Dead-ends', '## 3. Open Notes / Next Handoff'],
  },
  'zh-CN': {
    title: '上下文摘要', change: '变更', track: '轨道', phase: '分期',
    stage: '当前阶段', approved: '已批准产物', progress: '已完成任务',
    scope: '当前写入范围', task: '任务', none: '（无）', pending: '（暂无记录）',
    sections: ['## 1. 关键决策', '## 2. 已排除的死路', '## 3. 交接备注'],
  },
};

export function getTaskProgress(state: ChangeState) {
  const phaseTasks = state.tasks.filter((task) => task.phase === state.activePhase);
  return {
    currentPhase: { done: phaseTasks.filter((task) => task.status === 'done').length, registered: phaseTasks.length },
    allRegistered: { done: state.tasks.filter((task) => task.status === 'done').length, registered: state.tasks.length },
  };
}

export interface NoteAppendInput {
  decision?: string;
  deadEnd?: string;
  handoff?: string;
}

/**
 * Generates the top GENERATED block from the current ChangeState.
 */
export function renderGeneratedBlock(state: ChangeState, language: ArtifactLanguage = 'en'): string {
  const copy = DIGEST_COPY[language];
  const activeTask = state.stage === 'implement'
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
 * Creates a fresh `context-digest.md` document for a newly created change.
 */
export function createInitialDigest(state: ChangeState, language: ArtifactLanguage = 'en'): string {
  const copy = DIGEST_COPY[language];
  return [
    `# ${copy.title}: ${state.changeId}`,
    renderGeneratedBlock(state, language),
    '',
    ...copy.sections.flatMap((section) => [section, `- ${copy.pending}`, '']),
  ].join('\n');
}

/**
 * Refreshes the GENERATED block of an existing `context-digest.md` while preserving all notes,
 * and optionally appends new decision / dead-end / handoff bullets.
 */
export function updateDigestContent(
  existingContent: string,
  state: ChangeState,
  notes?: NoteAppendInput,
  language: ArtifactLanguage = 'en'
): string {
  const existingLanguage = /^# 上下文摘要:/m.test(existingContent) ? 'zh-CN'
    : /^# Context Digest:/m.test(existingContent) ? 'en' : language;
  const copy = DIGEST_COPY[existingLanguage];
  let content = existingContent ? existingContent.replace(/\r\n/g, '\n') : createInitialDigest(state, existingLanguage);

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
    content = appendBulletToSection(
      content,
      copy.sections[0],
      notes.decision.trim()
    );
  }
  if (notes?.deadEnd?.trim()) {
    content = appendBulletToSection(
      content,
      copy.sections[1],
      notes.deadEnd.trim()
    );
  }
  if (notes?.handoff?.trim()) {
    content = appendBulletToSection(
      content,
      copy.sections[2],
      notes.handoff.trim()
    );
  }

  return content.endsWith('\n') ? content : `${content}\n`;
}

function appendBulletToSection(
  content: string,
  sectionPrefix: string,
  bulletText: string
): string {
  const lines = content.split('\n');
  const headerIdx = lines.findIndex((l) => l.trim().startsWith(sectionPrefix));
  const formattedBullet = bulletText.startsWith('- ') ? bulletText : `- ${bulletText}`;

  if (headerIdx === -1) {
    return `${content.trimEnd()}\n\n${sectionPrefix}\n${formattedBullet}\n`;
  }

  // Find the end of this section (next `## ` header or EOF)
  let nextHeaderIdx = lines.length;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) {
      nextHeaderIdx = i;
      break;
    }
  }

  const placeholders = ['- (暂无记录)', ...Object.values(DIGEST_COPY).map((copy) => `- ${copy.pending}`)];
  for (let i = headerIdx + 1; i < nextHeaderIdx; i++) {
    if (placeholders.includes(lines[i].trim())) {
      lines.splice(i, 1);
      nextHeaderIdx--;
      break;
    }
  }

  // Insert before blank lines preceding nextHeaderIdx
  let insertIdx = nextHeaderIdx;
  while (insertIdx > headerIdx + 1 && lines[insertIdx - 1].trim() === '') {
    insertIdx--;
  }

  lines.splice(insertIdx, 0, formattedBullet);
  return lines.join('\n');
}
