/**
 * @file src/core/frontmatter.ts
 * @description Lightweight YAML Frontmatter parser and synchronizer for task cards (`tasks/T*.md`).
 *              Ensures AI only edits Markdown while the CLI automatically syncs `state.json`.
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeRelPath, type TaskStateItem } from './schema.ts';

export interface ParsedTaskFrontmatter {
  id: string;
  phase: number;
  title: string;
  dependsOn: string[];
  writeScope: string[];
  verifyCmd: string;
}

export interface FrontmatterParseResult {
  ok: boolean;
  data?: ParsedTaskFrontmatter;
  error?: string;
}

/**
 * Parses the YAML frontmatter block (`--- ... ---`) at the top of a task card Markdown file.
 * Supports single-line scalar values, inline arrays `[a, b]`, and multi-line `- item` lists.
 */
export function parseTaskFrontmatter(markdownContent: string): FrontmatterParseResult {
  const normalized = markdownContent.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) {
    return { ok: false, error: 'Missing YAML frontmatter block (--- ... ---) at top of file' };
  }

  const yamlBody = match[1];
  const lines = yamlBody.split('\n');
  const rawMap: Record<string, string | string[]> = {};
  let currentListKey: string | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    // Check if it is a list item under currentListKey
    if (trimmed.startsWith('- ') && currentListKey) {
      const itemVal = stripQuotes(trimmed.slice(2).trim());
      const existing = rawMap[currentListKey];
      if (Array.isArray(existing) && itemVal) {
        existing.push(itemVal);
      }
      continue;
    }

    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) {
      return { ok: false, error: `Invalid YAML line in frontmatter: "${trimmed}"` };
    }

    const key = trimmed.slice(0, colonIdx).trim();
    const valPart = trimmed.slice(colonIdx + 1).trim();

    if (valPart === '') {
      // Multi-line list follows
      rawMap[key] = [];
      currentListKey = key;
    } else if (valPart.startsWith('[') && valPart.endsWith(']')) {
      currentListKey = null;
      const inner = valPart.slice(1, -1).trim();
      rawMap[key] = inner
        ? inner
            .split(',')
            .map((s) => stripQuotes(s.trim()))
            .filter(Boolean)
        : [];
    } else {
      currentListKey = null;
      rawMap[key] = stripQuotes(valPart);
    }
  }

  const id = typeof rawMap.id === 'string' ? rawMap.id.trim() : '';
  const title = typeof rawMap.title === 'string' ? rawMap.title.trim() : '';
  const phaseRaw = typeof rawMap.phase === 'string' ? Number.parseInt(rawMap.phase, 10) : 1;
  const phase = Number.isFinite(phaseRaw) && phaseRaw > 0 ? phaseRaw : 1;
  const verifyCmd = typeof rawMap.verifyCmd === 'string' ? rawMap.verifyCmd.trim() : '';

  const dependsOnRaw = rawMap.dependsOn;
  const dependsOn = Array.isArray(dependsOnRaw)
    ? dependsOnRaw
    : typeof dependsOnRaw === 'string' && dependsOnRaw
      ? [dependsOnRaw]
      : [];

  const writeScopeRaw = rawMap.writeScope;
  const writeScope = (
    Array.isArray(writeScopeRaw)
      ? writeScopeRaw
      : typeof writeScopeRaw === 'string' && writeScopeRaw
        ? [writeScopeRaw]
        : []
  ).map(normalizeRelPath);

  if (!id) {
    return { ok: false, error: 'Frontmatter missing required field: "id"' };
  }
  if (!title) {
    return { ok: false, error: `Task ${id} frontmatter missing required field: "title"` };
  }
  if (writeScope.length === 0) {
    return { ok: false, error: `Task ${id} frontmatter missing non-empty "writeScope"` };
  }
  if (!verifyCmd) {
    return { ok: false, error: `Task ${id} frontmatter missing required field: "verifyCmd"` };
  }

  return {
    ok: true,
    data: {
      id,
      phase,
      title,
      dependsOn,
      writeScope,
      verifyCmd,
    },
  };
}

function stripQuotes(val: string): string {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

export interface SyncTasksResult {
  tasks: TaskStateItem[];
  errors: Array<{ file: string; message: string }>;
}

/**
 * Scans `.sdd/changes/<changeId>/tasks/*.md`, parses their YAML frontmatter,
 * and merges with existing task progress in `state.tasks` (preserving completed status/subSteps).
 */
export function scanAndSyncTaskCards(
  changeDir: string,
  existingTasks: TaskStateItem[]
): SyncTasksResult {
  const tasksDir = join(changeDir, 'tasks');
  if (!existsSync(tasksDir)) {
    return { tasks: existingTasks, errors: [] };
  }

  const files = readdirSync(tasksDir)
    .filter((f) => f.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));

  const existingById = new Map<string, TaskStateItem>();
  for (const t of existingTasks) {
    existingById.set(t.id, t);
  }

  const syncedTasks: TaskStateItem[] = [];
  const errors: Array<{ file: string; message: string }> = [];
  const seenIds = new Map<string, string>();

  for (const fileName of files) {
    const relFile = normalizeRelPath(`tasks/${fileName}`);
    const fullPath = join(tasksDir, fileName);
    const content = readFileSync(fullPath, 'utf8');
    const parsed = parseTaskFrontmatter(content);

    if (!parsed.ok || !parsed.data) {
      errors.push({
        file: relFile,
        message: parsed.error ?? 'Invalid frontmatter',
      });
      continue;
    }

    const fm = parsed.data;
    const firstFile = seenIds.get(fm.id);
    if (firstFile) {
      errors.push({
        file: relFile,
        message: `Duplicate task id "${fm.id}" (already defined in ${firstFile})`,
      });
      continue;
    }
    seenIds.set(fm.id, relFile);
    const prev = existingById.get(fm.id);
    syncedTasks.push({
      id: fm.id,
      phase: fm.phase,
      title: fm.title,
      file: relFile,
      dependsOn: fm.dependsOn,
      writeScope: fm.writeScope,
      verifyCmd: fm.verifyCmd,
      status: prev ? prev.status : 'todo',
      subSteps: prev
        ? { ...prev.subSteps }
        : {
            code: 'todo',
            test: 'todo',
            review: 'todo',
          },
    });
  }

  // Validate DAG dependencies: every dependsOn target must exist, no self-dependency, and no forward/circular reference
  for (let i = 0; i < syncedTasks.length; i++) {
    const task = syncedTasks[i];
    for (const depId of task.dependsOn) {
      if (depId === task.id) {
        errors.push({
          file: task.file,
          message: `Task "${task.id}" cannot depend on itself in dependsOn`,
        });
        continue;
      }
      const depIdx = syncedTasks.findIndex((t) => t.id === depId);
      if (depIdx === -1) {
        errors.push({
          file: task.file,
          message: `Task "${task.id}" dependsOn non-existent task "${depId}"`,
        });
      } else if (depIdx > i) {
        errors.push({
          file: task.file,
          message: `Task "${task.id}" has forward/cyclic dependency on later task "${depId}" (DAG order violation)`,
        });
      }
    }
  }

  return { tasks: syncedTasks, errors };
}
