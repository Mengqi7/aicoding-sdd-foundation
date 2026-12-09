/**
 * @file src/core/memory.ts
 * @description 零参数自动作用域死路打标（Auto-Scoped Dead-Ends）、跨归档历史记忆精准召回与关联活体规格极速反向查找引擎。
 *
 * 落实 AI Harness 专家评审修正项（`CAP-011` + 吸纳原 `CAP-012` 唯一高信噪比部分）：
 * 1. 零参数自动打标（解决手动传 `--scope` 遵从率不足 15% 的问题）：
 *    当执行 `sdd note --dead-end "..."` 或 `sdd revert-card` 时，CLI 自动读取当前激活任务卡 `writeScope`
 *    并与实时脏文件求交集，自动格式化为 `- [T02][scope: src/auth/login.ts] ...` 写入 `context-digest.md`！
 * 2. 跨归档精准召回且不撑爆上下文：
 *    在 `sdd status` / `sdd next` / `sdd instructions apply` 时，自动扫描当前变更与最近 20 个已归档变更的 `Dead-ends`，
 *    通过零依赖 `scopesOverlap` 匹配当前卡片 `writeScope`，置顶最多 **5 条（总长 <=600 字符）** 高危预警！
 * 3. 极速关联规格反向提示（`<5ms`）：
 *    根据当前任务路径与变更标题关键字，反向匹配 `.sdd/specs/<domain>/spec.md`，提示必读活体领域规格，
 *    绝不伪造容易漏报误导大模型的零 AST 代码调用链图。
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  matchesWriteScope,
  normalizeRelPath,
  scopesOverlap,
                   
} from './schema.js';

/** 最大置顶死路预警条数与总字符预算（严守渐进式上下文红线） */
const MAX_ACTIVE_DEADEND_WARNINGS = 5;
const MAX_DEADEND_BUDGET_CHARS = 600;
const MAX_ARCHIVED_DIGESTS_SCAN = 20;

/**
 * 为死路记录自动推断并注入任务号与文件作用域前缀（若用户已手写 `[scope: ...]` 或传了 `explicitScope` 则优先采用）。
 */
export function formatAutoScopedDeadEnd(
  rawDeadEnd        ,
  state             ,
  dirtyFiles          ,
  explicitScope         
)         {
  const trimmed = rawDeadEnd.trim();
  if (!trimmed) return trimmed;
  if (/\[scope:\s*[^\]]+\]/i.test(trimmed)) {
    return trimmed;
  }

  const activeTask =
    state.tasks.find(
      (t) => t.id === state.activeTaskId && t.status !== 'done' && t.status !== 'skipped'
    ) ??
    state.tasks.find(
      (t) => t.phase === state.activePhase && t.status !== 'done' && t.status !== 'skipped'
    ) ??
    null;
  let inferredScopes           = [];
  if (explicitScope?.trim()) {
    inferredScopes = explicitScope
      .split(',')
      .map((s) => normalizeRelPath(s))
      .filter(Boolean);
  } else if (activeTask) {
    const matchedDirty = dirtyFiles
      .map(normalizeRelPath)
      .filter((f) => f && activeTask.writeScope.some((s) => matchesWriteScope(f, s)));
    inferredScopes =
      matchedDirty.length > 0
        ? matchedDirty.slice(0, 3)
        : activeTask.writeScope.map(normalizeRelPath).filter(Boolean).slice(0, 3);
  } else if (dirtyFiles.length > 0) {
    inferredScopes = dirtyFiles.map(normalizeRelPath).filter(Boolean).slice(0, 2);
  }

  const hasTaskPrefix = /^\[T\d+\]/i.test(trimmed);
  const taskTag = !hasTaskPrefix && activeTask ? `[${activeTask.id}]` : '';
  const scopeTag = inferredScopes.length > 0 ? `[scope: ${inferredScopes.join(', ')}]` : '';
  const prefix = `${taskTag}${scopeTag}`;

  return prefix ? `${prefix} ${trimmed}` : trimmed;
}

/** 从 `context-digest.md` 提取第 2 节（已排除死路 / Dead-ends）中的所有有效列表项 */
export function extractDeadEndBulletsFromDigest(digestMarkdown        )           {
  const norm = digestMarkdown.replace(/\r\n/g, '\n');
  const sec2Match = norm.match(/^##\s*2\.[^\n]*\n([\s\S]*?)(?=^##\s+|$)/m);
  if (!sec2Match) return [];

  const bullets           = [];
  for (const rawLine of sec2Match[1].split('\n')) {
    const m = rawLine.match(/^\s*[-*]\s+(.+)$/);
    if (!m) continue;
    const text = m[1].trim();
    if (!text || text.startsWith('_(') || text.startsWith('_（')) continue;
    bullets.push(text);
  }
  return bullets;
}

/** 从单条死路文本中提取显式 `[scope: a, b]` 或内联源码路径 Token */
function extractScopesFromBullet(bullet        )           {
  const scopes           = [];
  const tagMatch = bullet.match(/\[scope:\s*([^\]]+)\]/i);
  if (tagMatch) {
    for (const part of tagMatch[1].split(',')) {
      const norm = normalizeRelPath(part);
      if (norm) scopes.push(norm);
    }
    return Array.from(new Set(scopes));
  }
  // 兼容旧版未带 `[scope:]` 的记录：剥离 URL，仅提取带文件后缀、通配符或标准源码根目录的路径（排除 Given/When/Then、CI/CD、UI/UX）
  const strippedUrls = bullet.replace(/https?:\/\/\S+/gi, ' ');
  const pathRe = /(?:^|[\s`'"(])([A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.*-]+)+)(?=$|[\s`'")\],.;:!?])/g;
  let m                        ;
  while ((m = pathRe.exec(strippedUrls)) !== null) {
    const candidate = normalizeRelPath(m[1]);
    if (!candidate) continue;
    const hasExtOrGlob = /\.[a-z0-9]{1,8}$/i.test(candidate) || candidate.includes('*');
    const startsWithRepoDir =
      /^(?:src|lib|app|pkg|packages|apps|cmd|internal|scripts|tests?|specs?|templates|skills|bin|config|docs)\//i.test(
        candidate
      );
    if (hasExtOrGlob || startsWithRepoDir) {
      scopes.push(candidate);
    }
  }
  return Array.from(new Set(scopes));
}

/**
 * 扫描当前变更及最近归档变更的 `context-digest.md`，召回与 `targetScopes` 存在路径交集的高危死路预警。
 */
export function recallScopeMatchedDeadEnds(
  projectRoot        ,
  currentChangeId        ,
  targetScopes          
)           {
  const normTargets = targetScopes.map(normalizeRelPath).filter(Boolean);
  if (normTargets.length === 0) return [];

  const candidateDigests                                                   = [];
  const curDigest = join(projectRoot, '.sdd', 'changes', currentChangeId, 'context-digest.md');
  if (existsSync(curDigest)) {
    candidateDigests.push({ sourceLabel: 'current', filePath: curDigest });
  }

  const archiveRoot = join(projectRoot, '.sdd', 'changes', 'archive');
  if (existsSync(archiveRoot)) {
    const archivedDirs = readdirSync(archiveRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, MAX_ARCHIVED_DIGESTS_SCAN);

    for (const dirName of archivedDirs) {
      const p = join(archiveRoot, dirName, 'context-digest.md');
      if (existsSync(p)) {
        candidateDigests.push({ sourceLabel: dirName, filePath: p });
      }
    }
  }

  const matched           = [];
  const seenNormalized = new Set        ();
  let usedChars = 0;

  for (const item of candidateDigests) {
    let content = '';
    try {
      content = readFileSync(item.filePath, 'utf8');
    } catch {
      continue;
    }

    const bullets = extractDeadEndBulletsFromDigest(content).reverse();
    for (const bullet of bullets) {
      const bulletScopes = extractScopesFromBullet(bullet);
      const hitsScope =
        bulletScopes.length > 0
          ? bulletScopes.some((bs) => normTargets.some((ts) => scopesOverlap(bs, ts)))
          : item.sourceLabel === 'current';

      if (!hitsScope) continue;

      const dedupeKey = bullet.toLowerCase().replace(/\s+/g, ' ');
      if (seenNormalized.has(dedupeKey)) continue;
      seenNormalized.add(dedupeKey);

      const formatted =
        item.sourceLabel === 'current' ? bullet : `[archived:${item.sourceLabel}] ${bullet}`;
      if (usedChars + formatted.length > MAX_DEADEND_BUDGET_CHARS && matched.length > 0) {
        return matched;
      }
      matched.push(formatted);
      usedChars += formatted.length;
      if (matched.length >= MAX_ACTIVE_DEADEND_WARNINGS) {
        return matched;
      }
    }
  }

  return matched;
}

/**
 * 极速（`<5ms`）反向查找与当前变更标题或任务路径相关的 `.sdd/specs/<domain>/spec.md` 领域规格文件。
 */
export function findRelatedLivingSpecs(
  projectRoot        ,
  allSpecRelFiles          ,
  hints                                       
)           {
  if (allSpecRelFiles.length === 0) return [];
  const tokens = new Set        ();

  for (const s of hints.scopes ?? []) {
    for (const seg of normalizeRelPath(s).split(/[/.\\_-]+/)) {
      const low = seg.toLowerCase();
      if (low.length >= 3 && low !== 'src' && low !== 'core' && low !== 'tests' && low !== 'test') {
        tokens.add(low);
      }
    }
  }
  for (const word of (hints.title ?? '').split(/[\s,.:;()/\\_-]+/)) {
    const low = word.toLowerCase();
    if (low.length >= 2) tokens.add(low);
  }

  if (tokens.size === 0) return [];

  const matched           = [];
  for (const specRel of allSpecRelFiles) {
    const lowPath = specRel.toLowerCase();
    let hit = false;
    for (const tok of tokens) {
      if (lowPath.includes(tok)) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      const abs = join(projectRoot, specRel);
      if (existsSync(abs)) {
        try {
          const headSample = readFileSync(abs, 'utf8').slice(0, 1500).toLowerCase();
          for (const tok of tokens) {
            if (tok.length >= 3 && headSample.includes(tok)) {
              hit = true;
              break;
            }
          }
        } catch {
          // ignore
        }
      }
    }
    if (hit) matched.push(specRel);
  }

  return matched;
}
