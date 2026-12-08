/**
 * @file src/core/digest.ts
 * @description Two-zone Context Digest engine (`context-digest.md`).
 *              Zone 1 (GENERATED): automatically refreshed from ChangeState on every mutation.
 *              Zone 2 (MANUAL/AI NOTES): preserves Key Decisions, Dead-ends, and Handoff notes across compactions.
 */

import type { ChangeState } from './schema.ts';

export const GENERATED_START = '<!-- GENERATED START: 由 sdd CLI 自动刷新，请勿手改此区块 -->';
export const GENERATED_END = '<!-- GENERATED END -->';

export interface NoteAppendInput {
  decision?: string;
  deadEnd?: string;
  handoff?: string;
}

/**
 * Generates the top GENERATED block from the current ChangeState.
 */
export function renderGeneratedBlock(state: ChangeState): string {
  const activeTask = state.tasks.find((t) => t.id === state.activeTaskId) ?? null;
  const totalTasks = state.tasks.length;
  const activeIndex = activeTask ? state.tasks.findIndex((t) => t.id === activeTask.id) + 1 : 0;

  let stageDesc: string = state.stage;
  if (state.stage === 'implement' && activeTask) {
    const activeSubStep =
      activeTask.subSteps.code !== 'done'
        ? 'code'
        : activeTask.subSteps.test !== 'done'
          ? 'test'
          : 'review';
    stageDesc = `implement (Task ${activeTask.id}/${totalTasks || '?'}: ${activeTask.title} [${activeSubStep}])`;
  } else if (state.approvalStatus === 'waiting_human_approval') {
    stageDesc = `${state.stage} [WAITING_HUMAN_APPROVAL]`;
  }

  const approvedSpecs: string[] = [];
  for (const [, entry] of Object.entries(state.stages)) {
    if (entry.status === 'done' && entry.artifact) {
      approvedSpecs.push(`\`${entry.artifact}\``);
    }
  }

  const completedTasks = state.tasks
    .filter((t) => t.status === 'done')
    .map((t) => `${t.id} (${t.title})`);

  const activeScope = activeTask
    ? activeTask.writeScope.map((p) => `\`${p}\``).join(', ')
    : '(none)';

  return [
    GENERATED_START,
    `- **Change**: \`${state.changeId}\` (${state.title})`,
    `- **Track**: ${state.track} | **Phase**: ${state.activePhase} | **Current Stage**: ${stageDesc}`,
    `- **Approved Specs**: ${approvedSpecs.length > 0 ? approvedSpecs.join(', ') : '(none yet)'}`,
    `- **Completed Tasks (${completedTasks.length}/${totalTasks})**: ${completedTasks.length > 0 ? completedTasks.join(', ') : '(none yet)'}`,
    `- **Active Task Index**: ${activeIndex > 0 ? `${activeIndex}/${totalTasks}` : 'N/A'} | **Active Write Scope**: ${activeScope}`,
    GENERATED_END,
  ].join('\n');
}

/**
 * Creates a fresh `context-digest.md` document for a newly created change.
 */
export function createInitialDigest(state: ChangeState): string {
  return [
    `# Context Digest: ${state.changeId}`,
    renderGeneratedBlock(state),
    '',
    '## 1. Key Decisions（已拍板的核心决策，后续任务必须遵守）',
    '- (暂无记录)',
    '',
    '## 2. Dead-ends（已排除的死路 —— 严禁重走！）',
    '- (暂无记录)',
    '',
    '## 3. Open Notes / Next Handoff（当前交接备注）',
    '- (暂无记录)',
    '',
  ].join('\n');
}

/**
 * Refreshes the GENERATED block of an existing `context-digest.md` while preserving all notes,
 * and optionally appends new decision / dead-end / handoff bullets.
 */
export function updateDigestContent(
  existingContent: string,
  state: ChangeState,
  notes?: NoteAppendInput
): string {
  let content = existingContent ? existingContent.replace(/\r\n/g, '\n') : createInitialDigest(state);

  const newGenerated = renderGeneratedBlock(state);
  const startIdx = content.indexOf(GENERATED_START);
  const endIdx = content.indexOf(GENERATED_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    content =
      content.slice(0, startIdx) +
      newGenerated +
      content.slice(endIdx + GENERATED_END.length);
  } else {
    content = `# Context Digest: ${state.changeId}\n${newGenerated}\n\n` + content;
  }

  if (notes?.decision?.trim()) {
    content = appendBulletToSection(
      content,
      '## 1. Key Decisions',
      notes.decision.trim()
    );
  }
  if (notes?.deadEnd?.trim()) {
    content = appendBulletToSection(
      content,
      '## 2. Dead-ends',
      notes.deadEnd.trim()
    );
  }
  if (notes?.handoff?.trim()) {
    content = appendBulletToSection(
      content,
      '## 3. Open Notes / Next Handoff',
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

  // Remove placeholder `- (暂无记录)` if present in this section
  for (let i = headerIdx + 1; i < nextHeaderIdx; i++) {
    if (lines[i].trim() === '- (暂无记录)') {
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
