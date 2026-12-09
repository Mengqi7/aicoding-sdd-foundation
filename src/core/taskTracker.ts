/**
 * @file src/core/taskTracker.ts
 * @description 吸收自 OpenSpec `validation/{task-checkboxes,task-numbering}.ts` 的行级精确复选框解析、
 *              编号唯一性校验与 Markdown ⇄ `state.json` 双向状态对齐引擎。
 *
 * 解决什么核心问题？
 * 在玩具级实现中，进度只存在 `state.json` 里——如果人类开发者直接打开 `03-tasks.md` 手动把 `- [ ] T01` 改成 `- [x] T01`，
 * 状态机完全感知不到；或者 AI 写出了畸形复选框 `- []`、`- [~]`、重复编号 `1.1 / 1.1`，系统也毫无察觉。
 * 本模块：
 * 1. 围栏代码块感知（忽略 ``` 内部的示例复选框）；
 * 2. 精确记录每个复选框的 1-based 行号（`line`）、任务卡号（`T01`）或层级序号（`1.1`）与勾选状态；
 * 3. 检测畸形复选框语法与重复任务编号；
 * 4. 支持将人类在 `03-tasks.md` 手动勾选的 `[x]` 同步映射回任务状态，真正做到“Markdown 即契约事实源”。
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { TaskStateItem } from './schema.ts';

/** 单条被追踪的任务复选框定位记录（含 1-based 精确行号，供 AI 定点更新） */
export interface TrackedCheckboxItem {
  /** 相对项目根目录的文件路径，如 `.sdd/changes/add-auth/03-tasks.md` */
  sourcePath: string;
  /** 1-based 精确行号 */
  line: number;
  /** 是否已完成（仅 `[x]` 或 `[X]` 计为 true） */
  done: boolean;
  /** 识别出的原子卡 ID（如 `"T01"`，未关联时为 undefined） */
  cardId?: string;
  /** 识别出的层级序号（如 `"1.1"`，未编号时为 undefined） */
  stepNumber?: string;
  /** 任务描述文本 */
  description: string;
}

/** 复选框与任务编号格式校验告警 */
export interface TaskTrackingIssue {
  level: 'warn' | 'error';
  line: number;
  message: string;
}

/** 构建围栏代码块掩码数组：位于 ``` 或 ~~~ 代码块内的行标记为 true，解析器自动跳过 */
export function buildCodeFenceMask(lines: readonly string[]): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(`{3,}|~{3,})/);
    if (m) {
      const marker = m[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        mask[i] = true;
        continue;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        mask[i] = true;
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }
    mask[i] = inFence;
  }
  return mask;
}

/**
 * 解析 `03-tasks.md` 中的全部复选框条目，同时捕获畸形复选框（如 `- []`、`- [~]`、`- [-]`）与重复编号。
 * 注意：参照 OpenSpec 规范，`## Workflow follow-up` / `## 后续跟进` 章节下的普通列表不计入追踪范围。
 */
export function parseTrackedTasksFromMarkdown(
  markdown: string,
  sourcePath: string
): {
  items: TrackedCheckboxItem[];
  issues: TaskTrackingIssue[];
} {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const fenceMask = buildCodeFenceMask(lines);

  const items: TrackedCheckboxItem[] = [];
  const issues: TaskTrackingIssue[] = [];
  const seenStepNumbers = new Map<string, number>();
  const seenCardIds = new Map<string, number>();

  let inFollowUpSection = false;

  for (let idx = 0; idx < lines.length; idx++) {
    if (fenceMask[idx]) continue;
    const rawLine = lines[idx];
    const lineNo = idx + 1;

    if (/^##\s+(?:Workflow follow-up|后续跟进)\b/i.test(rawLine.trim())) {
      inFollowUpSection = true;
      continue;
    }
    if (/^##\s+/.test(rawLine.trim())) {
      inFollowUpSection = false;
    }
    if (inFollowUpSection) continue;

    // 1. 检测畸形复选框：如 `- [] task`、`- [~] task`、`- [-] task`
    const malformedMatch = rawLine.match(/^\s*[-*]\s*\[([^\]]*)\]\s*(.*)$/);
    if (malformedMatch) {
      const boxInner = malformedMatch[1];
      const bodyText = malformedMatch[2].trim();
      const isCleanEmpty = boxInner === ' ';
      const isCleanDone = /^\s*[xX]\s*$/.test(boxInner);

      if (!isCleanEmpty && !isCleanDone) {
        issues.push({
          level: 'warn',
          line: lineNo,
          message: `第 ${lineNo} 行存在非标准复选框标记 "[${boxInner}]"（仅支持 "- [ ]" 未完成或 "- [x]" 已完成）。`,
        });
      }

      if (!bodyText) {
        issues.push({
          level: 'warn',
          line: lineNo,
          message: `第 ${lineNo} 行复选框缺少任务描述文本。`,
        });
        continue;
      }

      const cardMatch = bodyText.match(/\b(T\d+)\b/);
      const numMatch = bodyText.match(/^(\d+\.\d+(?:\.\d+)*)\b/);
      const cardId = cardMatch ? cardMatch[1] : undefined;
      const stepNumber = numMatch ? numMatch[1] : undefined;

      if (stepNumber) {
        const prevLine = seenStepNumbers.get(stepNumber);
        if (prevLine !== undefined) {
          issues.push({
            level: 'warn',
            line: lineNo,
            message: `任务步骤编号 "${stepNumber}" 在第 ${lineNo} 行重复出现（首次出现于第 ${prevLine} 行）。`,
          });
        } else {
          seenStepNumbers.set(stepNumber, lineNo);
        }
      }

      if (cardId) {
        const prevLine = seenCardIds.get(cardId);
        if (prevLine !== undefined) {
          issues.push({
            level: 'warn',
            line: lineNo,
            message: `任务卡编号 "${cardId}" 在第 ${lineNo} 行重复出现复选框（首次出现于第 ${prevLine} 行）。`,
          });
        } else {
          seenCardIds.set(cardId, lineNo);
        }
      }

      items.push({
        sourcePath,
        line: lineNo,
        done: isCleanDone,
        ...(cardId ? { cardId } : {}),
        ...(stepNumber ? { stepNumber } : {}),
        description: bodyText,
      });
    }
  }

  return { items, issues };
}

/**
 * 对齐 `03-tasks.md` 复选框与 `state.tasks`（安全加固版 — 堵住 `CAP-000` 手改 `[x]` 绕过验证漏洞）：
 * - 若 `state.tasks` 中某张卡已通过 `sdd done` / `sdd advance` 完成验证并置为 `done`，自动将 `03-tasks.md` 对应复选框补勾为 `[x]`；
 * - 若 `03-tasks.md` 中某行被手工改成了 `[x]`，但该任务卡尚未通过验证锁卡（`task.status !== 'done'`），
 *   **绝不静默将其标为 `done`**（否则将绕过 `verifyCmd`、反假测扫描与文件 `sha256` 快照锁定），而是返回 `unverifiedTickedTaskIds` 供 `sdd check` 发出明确提醒！
 */
export function syncTasksMarkdownAndState(
  tasksMarkdownPath: string,
  tasksRelPath: string,
  tasks: TaskStateItem[]
): {
  changedState: boolean;
  trackedItems: TrackedCheckboxItem[];
  unverifiedTickedTaskIds: string[];
  issues: TaskTrackingIssue[];
} {
  if (!existsSync(tasksMarkdownPath)) {
    return {
      changedState: false,
      trackedItems: [],
      unverifiedTickedTaskIds: [],
      issues: [],
    };
  }

  const raw = readFileSync(tasksMarkdownPath, 'utf8');
  const parsed = parseTrackedTasksFromMarkdown(raw, tasksRelPath);
  if (parsed.items.length === 0) {
    return {
      changedState: false,
      trackedItems: [],
      unverifiedTickedTaskIds: [],
      issues: parsed.issues,
    };
  }

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  let mdMutated = false;
  const unverifiedTickedTaskIds: string[] = [];

  for (const item of parsed.items) {
    if (!item.cardId) continue;
    const task = tasks.find((t) => t.id === item.cardId);
    if (!task) continue;

    if (task.status === 'done' && !item.done) {
      const idx = item.line - 1;
      if (idx >= 0 && idx < lines.length) {
        lines[idx] = lines[idx].replace(/^(\s*[-*]\s*)\[[^\]]*\]/, '$1[x]');
        item.done = true;
        mdMutated = true;
      }
    } else if (item.done && task.status !== 'done' && task.status !== 'skipped') {
      unverifiedTickedTaskIds.push(task.id);
    }
  }

  if (mdMutated) {
    writeFileSync(tasksMarkdownPath, lines.join('\n'), 'utf8');
  }

  return {
    changedState: false,
    trackedItems: parsed.items,
    unverifiedTickedTaskIds: Array.from(new Set(unverifiedTickedTaskIds)),
    issues: parsed.issues,
  };
}
