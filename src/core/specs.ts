/**
 * @file src/core/specs.ts
 * @description 工业级“活体系统规格库（Living Specs）”解析、四向增量合并（ADDED / MODIFIED / REMOVED / RENAMED）
 *              与语义校验引擎（直接吸收自 OpenSpec `parsers/requirement-blocks.ts`、`validation/validator.ts` 与 `specs-apply.ts`）。
 *
 * 相比玩具级字符串拼接，本模块落地的 6 项工业级工程机制：
 * 1. 围栏代码块掩码与 BOM 清洗（`buildCodeFenceMask`）：忽略 ``` 代码块内的示例标题，剥离 Windows UTF-8 BOM。
 * 2. 完整四类增量操作（`ADDED / MODIFIED / REMOVED / RENAMED`）：
 *    - 支持 `RENAMED`（`- FROM: ### Requirement: Old` -> `- TO: ### Requirement: New`），并捕获未配对的孤立 `FROM/TO`（`unpairedRenames`，含精确行号）拒绝脏改写！
 * 3. 孤儿需求与错位文件拦截（`orphanedRequirements` & Root `specs/spec.md` 检测）：
 *    - 写在 `## ADDED/MODIFIED/REMOVED` 之外或拼错章节名下的 `### Requirement:` 会被精准定位行号告警，绝不静默丢弃；
 *    - 误放在 `specs/spec.md` 根目录（缺少 `<domain>/` 子目录）的文件会被直接报错拦截。
 * 4. 跨章节冲突与大小写折叠查重（`foldRequirementName`）：拦截同一需求在同节重复定义或同时出现在 `ADDED` 与 `REMOVED` 等矛盾操作。
 * 5. `MODIFIED` 场景丢失保护（`diffScenarioNames`）：对比主规格 `.sdd/specs/<domain>/spec.md`，若修改需求时漏掉了原有 `#### Scenario` 立即告警！
 * 6. 独立语义校验器（`validateSpecsAndChanges`，驱动 `sdd validate [--strict] [--all]`）：
 *    校验规范词（`SHALL/MUST` 或 `应当/必须`）、四级井号 `#### Scenario:` 及 `WHEN/THEN`（`当/则`）步骤完整性与合并预演合法性。
 */

import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  assertValidChangeId,
  normalizeRelPath,
  scopesOverlap,
  SddCliError,
  type ArtifactLanguage,
  type CrossRepoReference,
} from './schema.ts';
import { writeTextFileAtomic } from './fileView.ts';
import { getSddLocalDir, writeLocalSessionActiveChange } from './rootResolver.ts';
import {
  buildCodeFenceMask,
  parseTrackedTasksFromMarkdown,
} from './taskTracker.ts';
import {
  getArtifactLanguage,
  getChangeDir,
  getSddRoot,
  listWorkspaceChanges,
  readChangeState,
  readProjectConfig,
  writeChangeState,
  writeProjectConfig,
} from './workspace.ts';

/** 增量规格四种标准操作类型 */
export type SpecDeltaOp = 'ADDED' | 'MODIFIED' | 'REMOVED' | 'RENAMED';

/** 单个结构化需求块（对应 `### Requirement: <name>` 或 `### 需求：<name>`） */
export interface SpecRequirementBlock {
  /** 归一化需求名（保留大小写，剥离行尾闭合 `#` 串） */
  name: string;
  /** 1-based 起始行号 */
  line: number;
  /** 原始三级标题行 */
  rawHeader: string;
  /** 标题与第一个四级场景之间的需求正文描述 */
  statementText: string;
  /** 完整 Markdown 块（含标题、描述与全部场景） */
  fullBlock: string;
  /** 解析出的四级场景列表 */
  scenarios: Array<{
    name: string;
    line: number;
    hasWhenOrGiven: boolean;
    hasThen: boolean;
  }>;
}

/** 未成对的 RENAMED 条目（防止错位重命名静默破坏主规格） */
export interface UnpairedRenameEntry {
  side: 'FROM' | 'TO';
  name: string;
  line: number;
}

/** 写在增量操作章节之外的孤儿需求块（防止归档时被静默丢弃） */
export interface OrphanedRequirementEntry {
  name: string;
  section: string | null;
  line: number;
}

/** 增量规格完整解析计划（对齐 OpenSpec `DeltaPlan`） */
export interface ParsedDeltaSpec {
  domain: string;
  purposeText?: string;
  added: SpecRequirementBlock[];
  modified: SpecRequirementBlock[];
  removed: string[];
  renamed: Array<{ from: string; to: string; line: number }>;
  unpairedRenames: UnpairedRenameEntry[];
  orphanedRequirements: OrphanedRequirementEntry[];
}

export interface LivingSpecSummary {
  id: string;
  file: string;
  title: string;
  requirementCount: number;
  requirements: Array<{ name: string; scenarios: string[] }>;
}

export interface SpecSyncResult {
  specsUpdated: boolean;
  domains: Array<{
    domain: string;
    targetFile: string;
    added: number;
    modified: number;
    removed: number;
    renamed: number;
  }>;
  totals: { added: number; modified: number; removed: number; renamed: number };
  warnings: string[];
}

export interface ArchiveChangeResult {
  changeId: string;
  archivedAs: string;
  archiveRelPath: string;
  specSync: SpecSyncResult;
  warnings: string[];
}

/** `sdd validate` 单条校验问题 */
export interface SpecValidationIssue {
  level: 'ERROR' | 'WARNING' | 'INFO';
  path: string;
  line?: number;
  message: string;
}

/** `sdd validate` 校验报告 */
export interface SpecValidationReport {
  ok: boolean;
  strict: boolean;
  items: Array<{
    id: string;
    type: 'change' | 'spec';
    valid: boolean;
    issues: SpecValidationIssue[];
  }>;
  summary: { total: number; passed: number; failed: number };
}

export function getSpecsRoot(projectRoot: string): string {
  return join(getSddRoot(projectRoot), 'specs');
}

export function getArchiveRoot(projectRoot: string): string {
  return join(getSddRoot(projectRoot), 'changes', 'archive');
}

/**
 * 校验目标路径在词法与物理符号链接解析后均严格位于允许根目录内部（拦截 Windows 跨盘符与软链逃逸）。
 */
function assertPathWithinRoot(allowedRoot: string, targetPath: string): void {
  const rootResolved = resolve(allowedRoot);
  const targetResolved = resolve(targetPath);
  const rel = relative(rootResolved, targetResolved);
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('..\\') || rel.startsWith('../') || isAbsolute(rel)) {
    throw new SddCliError(
      'SPEC_PATH_ESCAPE',
      `Path escapes allowed spec directory: ${targetPath}`,
      { target: targetPath }
    );
  }
  if (existsSync(rootResolved) && existsSync(targetResolved)) {
    const realRoot = realpathSync(rootResolved);
    const realTarget = realpathSync(targetResolved);
    const realRel = relative(realRoot, realTarget);
    if (
      !realRel ||
      realRel === '.' ||
      realRel === '..' ||
      realRel.startsWith('..\\') ||
      realRel.startsWith('../') ||
      isAbsolute(realRel)
    ) {
      throw new SddCliError(
        'SPEC_SYMLINK_ESCAPE',
        `Symlink escapes allowed spec directory: ${targetPath}`,
        { target: targetPath }
      );
    }
  }
}

/** 判断增量规格文件是否为 `sdd propose` 自动生成但尚未填写实质需求的初始占位模板 */
function isUntouchedDeltaSpecTemplate(rawMarkdown: string): boolean {
  return /<简明需求名称>|<Requirement Name>/.test(rawMarkdown);
}

/** 剥离 Markdown ATX 标题末尾由空格/Tab 前导的闭合 `#`（保留 `C#` 中的 `#` 不误删！） */
export function stripClosingHashes(title: string): string {
  return title.replace(/[ \t]+#+[ \t]*$/, '').trim();
}

/** 大小写与多余空白不敏感的需求名折叠函数，专用于重名冲突与拼写近似检测 */
export function foldRequirementName(name: string): string {
  return stripClosingHashes(name).toLowerCase().replace(/\s+/g, ' ');
}

/** 递归发现根目录下所有带领域目录的 `<domain>/spec.md` */
function findSpecFiles(specRoot: string): Array<{ domain: string; fullPath: string }> {
  if (!existsSync(specRoot)) return [];
  const found: Array<{ domain: string; fullPath: string }> = [];

  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile() && entry.name.toLowerCase() === 'spec.md') {
        const relDir = normalizeRelPath(relative(specRoot, dirname(abs)));
        if (!relDir || relDir === '.') continue; // 根目录裸 spec.md 由校验器单独报错拦截
        found.push({ domain: relDir, fullPath: abs });
      }
    }
  };

  walk(specRoot);
  return found;
}

function parseRequirementHeaderName(line: string): string | null {
  const m = line.match(/^###\s+(?:Requirement\s*[:：]\s*|需求\s*[:：]\s*)(.+)$/i);
  if (!m) return null;
  return stripClosingHashes(m[1]);
}

/** 解析单个需求块内的正数四级场景及其 WHEN/THEN（当/则）完备度 */
function parseScenariosInBlock(
  blockLines: readonly string[],
  blockStartLine: number,
  blockFenceMask: readonly boolean[]
): {
  statementText: string;
  scenarios: SpecRequirementBlock['scenarios'];
} {
  const scenarios: SpecRequirementBlock['scenarios'] = [];
  let firstScenarioIdx = blockLines.length;

  let curName: string | null = null;
  let curLine = 0;
  let curBody: string[] = [];

  const flushScenario = (): void => {
    if (curName === null) return;
    const bodyJoined = curBody.join('\n');
    const hasWhenOrGiven =
      /(?:^|\n)\s*[-*]?\s*(?:\*\*)?(?:WHEN|GIVEN|当|给定)(?:\*\*)?(?:[:：\s]|（)/i.test(bodyJoined);
    const hasThen =
      /(?:^|\n)\s*[-*]?\s*(?:\*\*)?(?:THEN|则)(?:\*\*)?(?:[:：\s]|（)/i.test(bodyJoined);
    scenarios.push({
      name: curName,
      line: curLine,
      hasWhenOrGiven,
      hasThen,
    });
  };

  for (let i = 1; i < blockLines.length; i++) {
    if (blockFenceMask[i]) continue;
    const line = blockLines[i];
    const sm = line.match(/^####\s+(?:Scenario\s*[:：]\s*|场景\s*[:：]\s*)?(.+)$/i);
    if (sm) {
      if (firstScenarioIdx === blockLines.length) firstScenarioIdx = i;
      flushScenario();
      curName = stripClosingHashes(sm[1]);
      curLine = blockStartLine + i;
      curBody = [];
    } else if (curName !== null) {
      curBody.push(line);
    }
  }
  flushScenario();

  const statementText = blockLines.slice(1, firstScenarioIdx).join('\n').trim();
  return { statementText, scenarios };
}

/**
 * 在指定行区间内按围栏掩码安全切分所有三级需求块（`### Requirement:` / `### 需求：`）。
 */
export function parseRequirementBlocksRange(
  lines: readonly string[],
  fenceMask: readonly boolean[],
  startIdx: number,
  endIdx: number
): SpecRequirementBlock[] {
  const blocks: SpecRequirementBlock[] = [];
  let cursor = startIdx;

  while (cursor < endIdx) {
    if (fenceMask[cursor]) {
      cursor++;
      continue;
    }
    const reqName = parseRequirementHeaderName(lines[cursor]);
    if (reqName === null) {
      cursor++;
      continue;
    }

    const blockStart = cursor;
    cursor++;
    while (cursor < endIdx) {
      if (
        !fenceMask[cursor] &&
        (parseRequirementHeaderName(lines[cursor]) !== null || /^##\s+/.test(lines[cursor]))
      ) {
        break;
      }
      cursor++;
    }

    const sliceLines = lines.slice(blockStart, cursor);
    const sliceMask = fenceMask.slice(blockStart, cursor);
    const { statementText, scenarios } = parseScenariosInBlock(
      sliceLines,
      blockStart + 1,
      sliceMask
    );

    blocks.push({
      name: reqName,
      line: blockStart + 1,
      rawHeader: lines[blockStart].trimEnd(),
      statementText,
      fullBlock: sliceLines.join('\n').trimEnd(),
      scenarios,
    });
  }

  return blocks;
}

function classifyTopSection(line: string): SpecDeltaOp | 'PURPOSE' | 'OTHER' | null {
  if (!/^##\s+/.test(line)) return null;
  const title = stripClosingHashes(line.replace(/^##\s+/, ''));
  if (/^(?:Purpose|目标|用途|领域定位)(?:\s*[(（][^)）]*[)）])?\b/i.test(title)) return 'PURPOSE';
  if (/^(?:ADDED(?:\s+Requirements)?|新增需求|新增规格)(?:\s*[(（][^)）]*[)）])?$/i.test(title)) return 'ADDED';
  if (/^(?:MODIFIED(?:\s+Requirements)?|修改需求|变更需求|修改规格)(?:\s*[(（][^)）]*[)）])?$/i.test(title)) return 'MODIFIED';
  if (/^(?:REMOVED(?:\s+Requirements)?|移除需求|删除需求|废弃需求)(?:\s*[(（][^)）]*[)）])?$/i.test(title)) return 'REMOVED';
  if (/^(?:RENAMED(?:\s+Requirements)?|重命名需求)(?:\s*[(（][^)）]*[)）])?$/i.test(title)) return 'RENAMED';
  return 'OTHER';
}

/**
 * 解析 `## RENAMED Requirements` 中的 `FROM:` / `TO:` 配对，精确捕获任何未成对行。
 */
function parseRenamedPairs(
  lines: readonly string[],
  fenceMask: readonly boolean[],
  startIdx: number,
  endIdx: number
): {
  renamed: Array<{ from: string; to: string; line: number }>;
  unpaired: UnpairedRenameEntry[];
} {
  const renamed: Array<{ from: string; to: string; line: number }> = [];
  const unpaired: UnpairedRenameEntry[] = [];
  let pendingFrom: { name: string; line: number } | null = null;

  const extractRenameTarget = (raw: string): string => {
    const cleaned = raw
      .trim()
      .replace(/^`+|`+$/g, '')
      .replace(/^###\s*(?:Requirement\s*[:：]\s*|需求\s*[:：]\s*)/i, '');
    return stripClosingHashes(cleaned);
  };

  for (let i = startIdx; i < endIdx; i++) {
    if (fenceMask[i]) continue;
    const trimmed = lines[i].trim();
    const fromMatch = trimmed.match(/^(?:[-*]\s*)?FROM\s*[:：]\s*(.+)$/i);
    if (fromMatch) {
      const name = extractRenameTarget(fromMatch[1]);
      if (pendingFrom) {
        unpaired.push({ side: 'FROM', name: pendingFrom.name, line: pendingFrom.line });
      }
      pendingFrom = { name, line: i + 1 };
      continue;
    }

    const toMatch = trimmed.match(/^(?:[-*]\s*)?TO\s*[:：]\s*(.+)$/i);
    if (toMatch) {
      const toName = extractRenameTarget(toMatch[1]);
      if (!pendingFrom) {
        unpaired.push({ side: 'TO', name: toName, line: i + 1 });
      } else {
        renamed.push({ from: pendingFrom.name, to: toName, line: pendingFrom.line });
        pendingFrom = null;
      }
    }
  }

  if (pendingFrom) {
    unpaired.push({ side: 'FROM', name: pendingFrom.name, line: pendingFrom.line });
  }

  return { renamed, unpaired };
}

/**
 * 工业级增量规格解析器：解析 `ADDED / MODIFIED / REMOVED / RENAMED`、用途说明、未配对重命名及孤儿需求。
 */
export function parseDeltaSpecContent(domain: string, markdown: string): ParsedDeltaSpec {
  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const fenceMask = buildCodeFenceMask(lines);

  const sections: Array<{
    kind: SpecDeltaOp | 'PURPOSE' | 'OTHER' | 'PREAMBLE';
    headerTitle: string | null;
    startIdx: number;
    endIdx: number;
  }> = [];

  let currentKind: SpecDeltaOp | 'PURPOSE' | 'OTHER' | 'PREAMBLE' = 'PREAMBLE';
  let currentTitle: string | null = null;
  let sectionStart = 0;

  for (let i = 0; i < lines.length; i++) {
    if (fenceMask[i]) continue;
    const kind = classifyTopSection(lines[i]);
    if (kind !== null) {
      sections.push({
        kind: currentKind,
        headerTitle: currentTitle,
        startIdx: sectionStart,
        endIdx: i,
      });
      currentKind = kind;
      currentTitle = stripClosingHashes(lines[i].replace(/^##\s+/, ''));
      sectionStart = i + 1;
    }
  }
  sections.push({
    kind: currentKind,
    headerTitle: currentTitle,
    startIdx: sectionStart,
    endIdx: lines.length,
  });

  const added: SpecRequirementBlock[] = [];
  const modified: SpecRequirementBlock[] = [];
  const removed: string[] = [];
  const renamed: Array<{ from: string; to: string; line: number }> = [];
  const unpairedRenames: UnpairedRenameEntry[] = [];
  const orphanedRequirements: OrphanedRequirementEntry[] = [];
  let purposeText: string | undefined;

  const hasAnyExplicitDeltaSection = sections.some(
    (s) =>
      s.kind === 'ADDED' ||
      s.kind === 'MODIFIED' ||
      s.kind === 'REMOVED' ||
      s.kind === 'RENAMED'
  );

  for (const sec of sections) {
    if (sec.kind === 'PURPOSE') {
      const body = lines.slice(sec.startIdx, sec.endIdx).join('\n').trim();
      if (body) purposeText = body;
      continue;
    }

    if (sec.kind === 'ADDED' || (!hasAnyExplicitDeltaSection && sec.kind === 'PREAMBLE')) {
      added.push(...parseRequirementBlocksRange(lines, fenceMask, sec.startIdx, sec.endIdx));
    } else if (sec.kind === 'MODIFIED') {
      modified.push(...parseRequirementBlocksRange(lines, fenceMask, sec.startIdx, sec.endIdx));
    } else if (sec.kind === 'REMOVED') {
      const blocks = parseRequirementBlocksRange(lines, fenceMask, sec.startIdx, sec.endIdx);
      for (const b of blocks) removed.push(b.name);
      for (let i = sec.startIdx; i < sec.endIdx; i++) {
        if (fenceMask[i]) continue;
        const bullet = lines[i].match(
          /^-\s*(?:Requirement\s*[:：]\s*|需求\s*[:：]\s*)`?([^`\n]+?)`?\s*$/i
        );
        if (bullet) {
          const cleanName = stripClosingHashes(bullet[1]);
          if (!removed.includes(cleanName)) removed.push(cleanName);
        }
      }
    } else if (sec.kind === 'RENAMED') {
      const pairRes = parseRenamedPairs(lines, fenceMask, sec.startIdx, sec.endIdx);
      renamed.push(...pairRes.renamed);
      unpairedRenames.push(...pairRes.unpaired);
    } else {
      // 在非增量章节（例如拼错的 `## Add Requirement` 或 `## Notes`）中检测被遗落的孤儿需求块！
      const strayBlocks = parseRequirementBlocksRange(lines, fenceMask, sec.startIdx, sec.endIdx);
      for (const sb of strayBlocks) {
        orphanedRequirements.push({
          name: sb.name,
          section: sec.headerTitle,
          line: sb.line,
        });
      }
    }
  }

  return {
    domain,
    ...(purposeText ? { purposeText } : {}),
    added,
    modified,
    removed,
    renamed,
    unpairedRenames,
    orphanedRequirements,
  };
}

function parseMainSpecDocument(
  markdown: string,
  domain: string,
  language: ArtifactLanguage,
  purposeFromDelta?: string
): { preamble: string; blocks: SpecRequirementBlock[] } {
  const purposeBody =
    purposeFromDelta ||
    (language === 'zh-CN'
      ? `记录 \`${domain}\` 模块当前已交付生效的外部可观测行为契约。`
      : `Living specification describing externally observable behavior of \`${domain}\`.`);

  const defaultPreamble =
    language === 'zh-CN'
      ? `# 领域规格：${domain}\n\n## 领域定位（Purpose）\n\n${purposeBody}\n\n## 系统需求（Requirements）`
      : `# Specification: ${domain}\n\n## Purpose\n\n${purposeBody}\n\n## Requirements`;

  if (!markdown.trim()) {
    return { preamble: defaultPreamble, blocks: [] };
  }

  const normalized = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const fenceMask = buildCodeFenceMask(lines);
  let firstReqLineIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!fenceMask[i] && parseRequirementHeaderName(lines[i]) !== null) {
      firstReqLineIdx = i;
      break;
    }
  }

  if (firstReqLineIdx === -1) {
    return { preamble: normalized.trimEnd(), blocks: [] };
  }

  const preamble = lines.slice(0, firstReqLineIdx).join('\n').trimEnd() || defaultPreamble;
  const blocks = parseRequirementBlocksRange(lines, fenceMask, firstReqLineIdx, lines.length);
  return { preamble, blocks };
}

/**
 * 执行单个增量规格到主规格的内存预演合并（包含未配对重命名拦截与 `MODIFIED` 场景丢失告警）。
 */
function buildMergedMainSpec(
  delta: ParsedDeltaSpec,
  existingMainContent: string,
  language: ArtifactLanguage
): {
  nextContent: string;
  counts: { added: number; modified: number; removed: number; renamed: number };
  warnings: string[];
} {
  if (delta.unpairedRenames.length > 0) {
    const first = delta.unpairedRenames[0];
    throw new Error(
      `SPEC_UNPAIRED_RENAME: [${delta.domain}] 第 ${first.line} 行存在未配对的 ${first.side}: "${first.name}"，拒绝执行有损合并。`
    );
  }

  const warnings: string[] = [];
  for (const orphan of delta.orphanedRequirements) {
    warnings.push(
      `[${delta.domain}] 第 ${orphan.line} 行需求 "${orphan.name}" 位于非增量章节 (${orphan.section ?? '顶部导言'})，合并时已忽略，请核对章节标题拼写。`
    );
  }

  const parsedMain = parseMainSpecDocument(
    existingMainContent,
    delta.domain,
    language,
    delta.purposeText
  );
  const blocks = [...parsedMain.blocks];

  const findIdx = (name: string): number => {
    const folded = foldRequirementName(name);
    return blocks.findIndex((b) => foldRequirementName(b.name) === folded);
  };

  let added = 0;
  let modified = 0;
  let removed = 0;
  let renamed = 0;

  // 1. 执行 RENAMED（保留原需求正文与场景，仅更新三级标题名称）
  for (const pair of delta.renamed) {
    const idx = findIdx(pair.from);
    if (idx === -1) {
      warnings.push(
        `[${delta.domain}] 待重命名的原需求 "${pair.from}" 在主规格中不存在，已跳过。`
      );
      continue;
    }
    const oldBlock = blocks[idx];
    const isZhHeader = /^###\s*需求\s*[:：]/.test(oldBlock.rawHeader);
    const newHeader = isZhHeader ? `### 需求：${pair.to}` : `### Requirement: ${pair.to}`;
    const bodyRest = oldBlock.fullBlock.split('\n').slice(1).join('\n');
    blocks[idx] = {
      ...oldBlock,
      name: pair.to,
      rawHeader: newHeader,
      fullBlock: bodyRest ? `${newHeader}\n${bodyRest}` : newHeader,
    };
    renamed++;
  }

  // 2. 执行 REMOVED
  for (const remName of delta.removed) {
    const idx = findIdx(remName);
    if (idx !== -1) {
      blocks.splice(idx, 1);
      removed++;
    } else {
      warnings.push(`[${delta.domain}] 待移除的需求 "${remName}" 在主规格中不存在，已跳过。`);
    }
  }

  // 3. 执行 MODIFIED（带场景丢失比对保护！）
  for (const modBlock of delta.modified) {
    const idx = findIdx(modBlock.name);
    if (idx !== -1) {
      const oldScenarios = blocks[idx].scenarios.map((s) => s.name);
      const newScenarioSet = new Set(modBlock.scenarios.map((s) => s.name.toLowerCase()));
      const droppedScenarios = oldScenarios.filter((s) => !newScenarioSet.has(s.toLowerCase()));
      if (droppedScenarios.length > 0) {
        warnings.push(
          `[${delta.domain}] 修改需求 "${modBlock.name}" 时移除了原有场景 (${droppedScenarios.join(', ')})——请确认是有意裁剪而非漏贴全文。`
        );
      }
      blocks[idx] = modBlock;
      modified++;
    } else {
      blocks.push(modBlock);
      added++;
      warnings.push(
        `[${delta.domain}] 修改项 "${modBlock.name}" 在主规格中尚无基线，已作为新增需求写入。`
      );
    }
  }

  // 4. 执行 ADDED
  for (const addBlock of delta.added) {
    const idx = findIdx(addBlock.name);
    if (idx !== -1) {
      blocks[idx] = addBlock;
      modified++;
    } else {
      blocks.push(addBlock);
      added++;
    }
  }

  const renderedBody =
    blocks.length > 0
      ? blocks.map((b) => b.fullBlock).join('\n\n')
      : language === 'zh-CN'
        ? '<!-- 当前领域需求已全部移除（Retired） -->'
        : '<!-- All requirements in this capability have been retired -->';

  if (blocks.length === 0 && removed > 0) {
    warnings.push(
      `[${delta.domain}] 该领域所有需求均已被移除，规格文件保留退役标记：.sdd/specs/${delta.domain}/spec.md`
    );
  }

  return {
    nextContent: `${parsedMain.preamble}\n\n${renderedBody}\n`,
    counts: { added, modified, removed, renamed },
    warnings,
  };
}

/**
 * 将变更 `.sdd/changes/<changeId>/specs/<domain>/spec.md` 合并至 `.sdd/specs/<domain>/spec.md`（`sdd sync`）。
 */
export function syncDeltaSpecsToMain(
  projectRoot: string,
  changeId?: string
): SpecSyncResult {
  const state = readChangeState(projectRoot, changeId);
  const changeDir = getChangeDir(projectRoot, state.changeId);
  const deltaSpecsRoot = join(changeDir, 'specs');
  const mainSpecsRoot = getSpecsRoot(projectRoot);
  const language = getArtifactLanguage(projectRoot);

  // 拦截直接放在 specs/spec.md 根目录的错位规格文件（对齐 OpenSpec #1385 防丢保护）
  const strayRootSpec = join(deltaSpecsRoot, 'spec.md');
  if (existsSync(strayRootSpec) && statSync(strayRootSpec).isFile()) {
    throw new Error(
      'ROOT_DELTA_SPEC_FORBIDDEN: 检测到 specs/spec.md 直接位于 specs/ 根目录。请将其移入领域子目录（如 specs/auth/spec.md），否则无法归属领域合并。'
    );
  }

  const deltaFiles = findSpecFiles(deltaSpecsRoot);
  const result: SpecSyncResult = {
    specsUpdated: false,
    domains: [],
    totals: { added: 0, modified: 0, removed: 0, renamed: 0 },
    warnings: [],
  };

  for (const { domain, fullPath } of deltaFiles) {
    assertPathWithinRoot(deltaSpecsRoot, fullPath);
    const rawDelta = readFileSync(fullPath, 'utf8');
    if (isUntouchedDeltaSpecTemplate(rawDelta)) {
      continue;
    }
    const delta = parseDeltaSpecContent(domain, rawDelta);
    if (
      delta.added.length === 0 &&
      delta.modified.length === 0 &&
      delta.removed.length === 0 &&
      delta.renamed.length === 0 &&
      delta.unpairedRenames.length === 0
    ) {
      result.warnings.push(
        ...delta.orphanedRequirements.map(
          (o) => `[${domain}] 第 ${o.line} 行孤儿需求 "${o.name}" 未位于 ADDED/MODIFIED/REMOVED 章节内。`
        )
      );
      continue;
    }

    const mainFilePath = join(mainSpecsRoot, domain, 'spec.md');
    assertPathWithinRoot(mainSpecsRoot, mainFilePath);
    const existingMain = existsSync(mainFilePath) ? readFileSync(mainFilePath, 'utf8') : '';

    const merged = buildMergedMainSpec(delta, existingMain, language);
    result.warnings.push(...merged.warnings);

    if (merged.nextContent !== existingMain) {
      writeTextFileAtomic(mainFilePath, merged.nextContent);
      result.specsUpdated = true;
    }
    result.domains.push({
      domain,
      targetFile: normalizeRelPath(`.sdd/specs/${domain}/spec.md`),
      ...merged.counts,
    });
    result.totals.added += merged.counts.added;
    result.totals.modified += merged.counts.modified;
    result.totals.removed += merged.counts.removed;
    result.totals.renamed += merged.counts.renamed;
  }

  return result;
}

/** 扫描并返回 `.sdd/specs/` 下所有活体规格域摘要 */
export function listLivingSpecs(projectRoot: string): LivingSpecSummary[] {
  const mainSpecsRoot = getSpecsRoot(projectRoot);
  const files = findSpecFiles(mainSpecsRoot);
  const summaries: LivingSpecSummary[] = [];

  for (const { domain, fullPath } of files) {
    const content = readFileSync(fullPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = content.split('\n');
    const fenceMask = buildCodeFenceMask(lines);
    const titleMatch = content.match(/^#\s+(.+)$/m);
    const blocks = parseRequirementBlocksRange(lines, fenceMask, 0, lines.length);
    summaries.push({
      id: domain,
      file: normalizeRelPath(relative(projectRoot, fullPath)),
      title: titleMatch ? stripClosingHashes(titleMatch[1]) : domain,
      requirementCount: blocks.length,
      requirements: blocks.map((b) => ({
        name: b.name,
        scenarios: b.scenarios.map((s) => s.name),
      })),
    });
  }

  return summaries;
}

/**
 * 工业级规格与变更语义校验引擎（驱动 `sdd validate [target] [--strict] [--all]`，直接对标 OpenSpec `Validator`）：
 * 检查项：
 * 1. 根目录错位 `specs/spec.md`、未成对 `RENAMED`、孤儿需求、同节重名与跨节冲突；
 * 2. 每个 `ADDED / MODIFIED`（及主规格）需求必须至少包含 1 个四级标题 `#### Scenario:` / `#### 场景：`；
 * 3. 每个场景是否包含触发条件（`WHEN/GIVEN` 或 `当/给定`）与预期结果（`THEN` 或 `则`）（普通模式为 WARNING，`--strict` 升级为 ERROR）；
 * 4. 规范性动词（`SHALL/MUST` 或 `应当/必须`）与需求描述长度（`>500` 字提醒拆分为场景）；
 * 5. `03-tasks.md` 复选框语法与编号唯一性。
 */
export function validateSpecsAndChanges(
  projectRoot: string,
  options: { target?: string; strict?: boolean; all?: boolean } = {}
): SpecValidationReport {
  const strict = Boolean(options.strict);
  const items: SpecValidationReport['items'] = [];

  const checkBlockQuality = (
    block: SpecRequirementBlock,
    relFile: string,
    issues: SpecValidationIssue[]
  ): void => {
    if (block.scenarios.length === 0) {
      issues.push({
        level: 'ERROR',
        path: relFile,
        line: block.line,
        message: `需求 "${block.name}" 缺少四级验收场景（必须使用四个井号 "#### Scenario: <名称>" 或 "#### 场景：<名称>"）。`,
      });
    } else {
      for (const sc of block.scenarios) {
        if (!sc.hasWhenOrGiven || !sc.hasThen) {
          issues.push({
            level: strict ? 'ERROR' : 'WARNING',
            path: relFile,
            line: sc.line,
            message: `场景 "${sc.name}" 缺少明确的 WHEN/GIVEN（当/给定）或 THEN（则）步骤。`,
          });
        }
      }
    }

    const hasNormativeVerb = /\b(?:SHALL|MUST)\b|应当|必须|不得|严禁/.test(block.statementText);
    if (!hasNormativeVerb) {
      issues.push({
        level: strict ? 'ERROR' : 'WARNING',
        path: relFile,
        line: block.line,
        message: `需求 "${block.name}" 正文建议使用明确规范性词汇（SHALL / MUST / 应当 / 必须 / 严禁）。`,
      });
    }

    if (Array.from(block.statementText).length > 500) {
      issues.push({
        level: strict ? 'ERROR' : 'WARNING',
        path: relFile,
        line: block.line,
        message: `需求 "${block.name}" 描述超过 500 字符，建议将具体示例与边界条件拆入独立的 #### Scenario 中。`,
      });
    }
  };

  const validateSingleChange = (changeId: string): void => {
    const changeDir = getChangeDir(projectRoot, changeId);
    const issues: SpecValidationIssue[] = [];
    const deltaRoot = join(changeDir, 'specs');

    const rootSpec = join(deltaRoot, 'spec.md');
    if (existsSync(rootSpec) && statSync(rootSpec).isFile()) {
      issues.push({
        level: 'ERROR',
        path: `.sdd/changes/${changeId}/specs/spec.md`,
        message: '增量规格不得直接放在 specs/spec.md 根目录，请放入领域子目录 specs/<domain>/spec.md。',
      });
    }

    for (const { domain, fullPath } of findSpecFiles(deltaRoot)) {
      const relFile = normalizeRelPath(relative(projectRoot, fullPath));
      const raw = readFileSync(fullPath, 'utf8');
      if (isUntouchedDeltaSpecTemplate(raw)) {
        issues.push({
          level: strict ? 'ERROR' : 'WARNING',
          path: relFile,
          message: '增量规格仍为未填写的初始占位模板（纯内部重构无需改外部行为时可删除该文件或跳过）。',
        });
        continue;
      }

      const delta = parseDeltaSpecContent(domain, raw);

      for (const unp of delta.unpairedRenames) {
        issues.push({
          level: 'ERROR',
          path: relFile,
          line: unp.line,
          message: `RENAMED 章节存在未成对的 ${unp.side}: "${unp.name}"（每个 FROM 必须紧跟对应的 TO）。`,
        });
      }
      for (const orp of delta.orphanedRequirements) {
        issues.push({
          level: 'ERROR',
          path: relFile,
          line: orp.line,
          message: `需求 "${orp.name}" 未位于合法的 ADDED / MODIFIED / REMOVED 增量章节内（当前位于: ${orp.section ?? '顶部'}）。`,
        });
      }

      // 检查同节重名与跨节冲突
      const checkDups = (list: SpecRequirementBlock[], label: string): Set<string> => {
        const seen = new Set<string>();
        for (const b of list) {
          const folded = foldRequirementName(b.name);
          if (seen.has(folded)) {
            issues.push({
              level: 'ERROR',
              path: relFile,
              line: b.line,
              message: `${label} 章节内存在重复的需求名称 "${b.name}"。`,
            });
          }
          seen.add(folded);
          checkBlockQuality(b, relFile, issues);
        }
        return seen;
      };

      const addedSet = checkDups(delta.added, 'ADDED');
      const modSet = checkDups(delta.modified, 'MODIFIED');
      const remSet = new Set(delta.removed.map(foldRequirementName));

      for (const f of addedSet) {
        if (modSet.has(f) || remSet.has(f)) {
          issues.push({
            level: 'ERROR',
            path: relFile,
            message: `需求 "${f}" 同时出现在多个互斥的增量操作章节（ADDED / MODIFIED / REMOVED）中。`,
          });
        }
      }
      for (const m of modSet) {
        if (remSet.has(m)) {
          issues.push({
            level: 'ERROR',
            path: relFile,
            message: `需求 "${m}" 同时出现在互斥的 MODIFIED 与 REMOVED 章节中。`,
          });
        }
      }
      for (const r of delta.renamed) {
        const fromF = foldRequirementName(r.from);
        const toF = foldRequirementName(r.to);
        if (addedSet.has(fromF) || remSet.has(fromF) || addedSet.has(toF) || remSet.has(toF)) {
          issues.push({
            level: 'ERROR',
            path: relFile,
            line: r.line,
            message: `RENAMED ("${r.from}" -> "${r.to}") 与 ADDED/REMOVED 章节存在冲突操作。`,
          });
        }
      }
    }

    // 校验 03-tasks.md 复选框与编号
    const tasksMd = join(changeDir, '03-tasks.md');
    if (existsSync(tasksMd)) {
      const tasksRel = normalizeRelPath(relative(projectRoot, tasksMd));
      const tracked = parseTrackedTasksFromMarkdown(readFileSync(tasksMd, 'utf8'), tasksRel);
      for (const ti of tracked.issues) {
        issues.push({
          level: strict ? 'ERROR' : 'WARNING',
          path: tasksRel,
          line: ti.line,
          message: ti.message,
        });
      }
    }

    const valid = !issues.some((i) => i.level === 'ERROR');
    items.push({ id: changeId, type: 'change', valid, issues });
  };

  const validateSingleMainSpec = (domain: string, fullPath: string): void => {
    const relFile = normalizeRelPath(relative(projectRoot, fullPath));
    const issues: SpecValidationIssue[] = [];
    const normalized = readFileSync(fullPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    const fenceMask = buildCodeFenceMask(lines);
    const blocks = parseRequirementBlocksRange(lines, fenceMask, 0, lines.length);

    const seen = new Set<string>();
    for (const b of blocks) {
      const folded = foldRequirementName(b.name);
      if (seen.has(folded)) {
        issues.push({
          level: 'ERROR',
          path: relFile,
          line: b.line,
          message: `主规格中存在重复需求 "${b.name}"。`,
        });
      }
      seen.add(folded);
      checkBlockQuality(b, relFile, issues);
    }

    items.push({
      id: domain,
      type: 'spec',
      valid: !issues.some((i) => i.level === 'ERROR'),
      issues,
    });
  };

  const mainSpecs = findSpecFiles(getSpecsRoot(projectRoot));
  const activeChanges = listWorkspaceChanges(projectRoot, false);

  if (options.target) {
    const hitSpec = mainSpecs.find((s) => s.domain === options.target);
    if (hitSpec) {
      validateSingleMainSpec(hitSpec.domain, hitSpec.fullPath);
    } else {
      validateSingleChange(options.target);
    }
  } else {
    for (const ch of activeChanges) validateSingleChange(ch.id);
    if (options.all || activeChanges.length === 0) {
      for (const sp of mainSpecs) validateSingleMainSpec(sp.domain, sp.fullPath);
    }
  }

  const passed = items.filter((i) => i.valid).length;
  const failed = items.length - passed;
  return {
    ok: failed === 0,
    strict,
    items,
    summary: { total: items.length, passed, failed },
  };
}

/** 生成增量规格初始模板 */
export function renderDeltaSpecTemplate(
  domain: string,
  language: ArtifactLanguage = 'zh-CN'
): string {
  if (language === 'zh-CN') {
    return `# 增量规格（Delta Spec）：${domain}

## 领域定位（Purpose）

简要说明 \`${domain}\` 领域对用户或下游调用方提供的核心业务能力。

## 新增需求（ADDED Requirements）

### 需求：<简明需求名称>
系统应当（SHALL）...

#### 场景：<正常或边界交互场景>
- **给定（GIVEN）** ...
- **当（WHEN）** ...
- **则（THEN）** ...
`;
  }
  return `# Delta Specification: ${domain}

## Purpose

Describe the externally observable capability owned by \`${domain}\`.

## ADDED Requirements

### Requirement: <Requirement Name>
The system SHALL ...

#### Scenario: <Scenario Name>
- **WHEN** ...
- **THEN** ...
`;
}

/**
 * 归档已完成变更（`sdd archive`）：合并四向增量规格至 `.sdd/specs/`，并将变更目录移入 `.sdd/changes/archive/YYYY-MM-DD-<id>/`。
 */
export function archiveCompletedChange(
  projectRoot: string,
  options: {
    changeId?: string;
    force?: boolean;
    nowIso?: string;
  } = {}
): ArchiveChangeResult {
  const state = readChangeState(projectRoot, options.changeId);
  const nowIso = options.nowIso ?? new Date().toISOString();
  const warnings: string[] = [];

  const pendingTasks = state.tasks.filter(
    (t) => t.status !== 'done' && t.status !== 'skipped'
  );
  if (pendingTasks.length > 0 && !options.force) {
    throw new Error(
      `ARCHIVE_TASKS_INCOMPLETE: 尚有 ${pendingTasks.length} 张任务卡未完成 (${pendingTasks.map((t) => t.id).join(', ')})。请先完成任务卡，或传入 --force 强制归档。`
    );
  }
  if (pendingTasks.length > 0) {
    warnings.push(
      `强制归档提示：仍有 ${pendingTasks.length} 张任务卡未标记完成 (${pendingTasks.map((t) => t.id).join(', ')})。`
    );
  }

  const specSync = syncDeltaSpecsToMain(projectRoot, state.changeId);
  warnings.push(...specSync.warnings);

  state.stages.archive.status = 'done';
  state.stages.archive.approvedAt = nowIso;
  state.stage = 'archived';
  state.approvalStatus = 'approved';
  state.activeTaskId = null;
  writeChangeState(projectRoot, state, undefined, nowIso);

  const datePrefix = nowIso.slice(0, 10);
  const validId = assertValidChangeId(state.changeId);
  const archivedAs = /^\d{4}-\d{2}-\d{2}-/.test(validId)
    ? validId
    : `${datePrefix}-${validId}`;

  const srcDir = getChangeDir(projectRoot, validId);
  const archiveRoot = getArchiveRoot(projectRoot);
  mkdirSync(archiveRoot, { recursive: true });
  const destDir = join(archiveRoot, archivedAs);

  if (existsSync(destDir)) {
    throw new Error(
      `ARCHIVE_TARGET_EXISTS: 归档目标目录已存在 (.sdd/changes/archive/${archivedAs})。`
    );
  }

  if (statSync(srcDir).isDirectory()) {
    try {
      renameSync(srcDir, destDir);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EXDEV' || code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
        cpSync(srcDir, destDir, { recursive: true });
        rmSync(srcDir, { recursive: true, force: true });
      } else {
        throw err;
      }
    }
  }

  const snapFile = join(destDir, '.snapshots.json');
  if (existsSync(snapFile)) {
    rmSync(snapFile, { force: true });
  }
  writeLocalSessionActiveChange(projectRoot, null);
  const config = readProjectConfig(projectRoot);
  if (config.activeChangeId === validId) {
    config.activeChangeId = null;
    writeProjectConfig(projectRoot, config);
  }

  return {
    changeId: validId,
    archivedAs,
    archiveRelPath: normalizeRelPath(`.sdd/changes/archive/${archivedAs}`),
    specSync,
    warnings,
  };
}

/** 并行活跃变更冲突条目（覆盖 writeScope 代码范围碰撞与同领域规格需求碰撞） */
export interface ParallelChangeConflict {
  kind: 'write_scope' | 'spec_requirement';
  changeA: string;
  changeB: string;
  detail: string;
}

/**
 * 扫描当前工作区所有未归档活跃变更，精准检测并行开发冲突（`CAP-006`）：
 * 1. 两变更中未跳过任务卡的 `writeScope` 发生双向路径重叠；
 * 2. 两变更同时修改了同一 `<domain>` 下的同一个需求项（按 `foldRequirementName` 匹配）。
 */
export function detectParallelChangeConflicts(
  projectRoot: string,
  focusChangeId?: string
): ParallelChangeConflict[] {
  const activeSummaries = listWorkspaceChanges(projectRoot, false);
  if (activeSummaries.length < 2) return [];

  const loaded = activeSummaries
    .map((s) => {
      try {
        const st = readChangeState(projectRoot, s.id);
        const deltaRoot = join(getChangeDir(projectRoot, s.id), 'specs');
        const specReqs = new Map<string, string[]>();
        for (const df of findSpecFiles(deltaRoot)) {
          const raw = readFileSync(df.fullPath, 'utf8');
          if (isUntouchedDeltaSpecTemplate(raw)) continue;
          const parsed = parseDeltaSpecContent(df.domain, raw);
          const reqNames = [
            ...parsed.added.map((b) => b.name),
            ...parsed.modified.map((b) => b.name),
            ...parsed.removed,
            ...parsed.renamed.flatMap((r) => [r.from, r.to]),
          ];
          specReqs.set(df.domain, reqNames);
        }
        const scopes = Array.from(
          new Set(
            st.tasks
              .filter((t) => t.status !== 'skipped')
              .flatMap((t) => t.writeScope.map(normalizeRelPath))
              .filter(Boolean)
          )
        );
        return { id: s.id, scopes, specReqs };
      } catch {
        return null;
      }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const conflicts: ParallelChangeConflict[] = [];

  for (let i = 0; i < loaded.length; i++) {
    for (let j = i + 1; j < loaded.length; j++) {
      const a = loaded[i];
      const b = loaded[j];
      if (focusChangeId && a.id !== focusChangeId && b.id !== focusChangeId) continue;

      // 1. writeScope 交集检测
      const hitScopes: string[] = [];
      for (const sa of a.scopes) {
        for (const sb of b.scopes) {
          if (scopesOverlap(sa, sb)) {
            hitScopes.push(sa === sb ? sa : `${sa} ∩ ${sb}`);
          }
        }
      }
      if (hitScopes.length > 0) {
        conflicts.push({
          kind: 'write_scope',
          changeA: a.id,
          changeB: b.id,
          detail: `变更 [${a.id}] 与 [${b.id}] 的任务 writeScope 存在重叠 (${Array.from(new Set(hitScopes)).slice(0, 3).join(', ')})`,
        });
      }

      // 2. 同领域同需求 Delta Spec 冲突检测
      for (const [domain, reqsA] of a.specReqs.entries()) {
        const reqsB = b.specReqs.get(domain);
        if (!reqsB) continue;
        const foldedB = new Set(reqsB.map(foldRequirementName));
        const collidedReqs = reqsA.filter((r) => foldedB.has(foldRequirementName(r)));
        if (collidedReqs.length > 0) {
          conflicts.push({
            kind: 'spec_requirement',
            changeA: a.id,
            changeB: b.id,
            detail: `变更 [${a.id}] 与 [${b.id}] 同时修改了规格领域 "${domain}" 中的相同需求 (${collidedReqs.join(', ')})`,
          });
        }
      }
    }
  }

  return conflicts;
}

/**
 * 预检式原子批量归档（`sdd archive --bulk` — 落实 `CAP-006` 零半成品脏合并约束）：
 * 在写入任何主规格文件或移动任何变更目录之前，先在内存中对所有选中变更执行完整预检：
 * 1. 任务卡全部完成校验；
 * 2. 归档目标目录碰撞预检；
 * 3. 多变更同领域同需求规格冲突拦截（`SPEC_CONFLICT_REQUIRES_RESOLUTION`）；
 * 4. 逐变更主规格合并合法性校验。
 * 任一检查不通过则立即中止，保证 `.sdd/specs/` 与 `.sdd/changes/` 零半途污染！
 */
export function archiveChangesBulk(
  projectRoot: string,
  options: {
    changeIds?: string[];
    force?: boolean;
    nowIso?: string;
  } = {}
): { archived: ArchiveChangeResult[]; warnings: string[] } {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const datePrefix = nowIso.slice(0, 10);
  const activeAll = listWorkspaceChanges(projectRoot, false);
  const targetIds =
    options.changeIds && options.changeIds.length > 0
      ? options.changeIds.map(assertValidChangeId)
      : activeAll.map((c) => c.id);

  if (targetIds.length === 0) {
    throw new SddCliError('NO_CHANGES_TO_ARCHIVE', '当前没有可归档的活动变更。', {
      exitCode: 2,
      fix: 'sdd list',
    });
  }

  const archiveRoot = getArchiveRoot(projectRoot);
  const plannedArchiveNames = new Set<string>();
  const touchedReqOwner = new Map<string, string>();

  // === 阶段 1：100% 纯内存无副作用预检 ===
  for (const id of targetIds) {
    const st = readChangeState(projectRoot, id);
    const pending = st.tasks.filter((t) => t.status !== 'done' && t.status !== 'skipped');
    if (pending.length > 0 && !options.force) {
      throw new SddCliError(
        'BULK_ARCHIVE_INCOMPLETE_TASKS',
        `批量归档预检拦截：变更 [${id}] 尚有未完成任务卡 (${pending.map((t) => t.id).join(', ')})。未执行任何归档。`,
        { exitCode: 2, target: id, fix: `sdd done --change ${id} --run-verify` }
      );
    }

    const archivedAs = /^\d{4}-\d{2}-\d{2}-/.test(id) ? id : `${datePrefix}-${id}`;
    if (plannedArchiveNames.has(archivedAs) || existsSync(join(archiveRoot, archivedAs))) {
      throw new SddCliError(
        'ARCHIVE_TARGET_EXISTS',
        `批量归档预检拦截：归档目标目录冲突 (.sdd/changes/archive/${archivedAs})。未执行任何归档。`,
        { exitCode: 2, target: archivedAs }
      );
    }
    plannedArchiveNames.add(archivedAs);

    // 检查规格语义错误与跨变更同需求碰撞
    const valReport = validateSpecsAndChanges(projectRoot, { target: id, strict: false });
    if (!valReport.ok) {
      const firstErr = valReport.items[0]?.issues.find((i) => i.level === 'ERROR')?.message ?? 'invalid delta spec';
      throw new SddCliError(
        'BULK_ARCHIVE_INVALID_SPEC',
        `批量归档预检拦截：变更 [${id}] 增量规格校验失败（${firstErr}）。未执行任何归档。`,
        { exitCode: 2, target: id, fix: `sdd validate ${id}` }
      );
    }

    const deltaFiles = findSpecFiles(join(getChangeDir(projectRoot, id), 'specs'));
    for (const df of deltaFiles) {
      const raw = readFileSync(df.fullPath, 'utf8');
      if (isUntouchedDeltaSpecTemplate(raw)) continue;
      const parsed = parseDeltaSpecContent(df.domain, raw);
      const touched = [
        ...parsed.added.map((b) => b.name),
        ...parsed.modified.map((b) => b.name),
        ...parsed.removed,
        ...parsed.renamed.flatMap((r) => [r.from, r.to]),
      ];
      for (const reqName of touched) {
        const key = `${df.domain}::${foldRequirementName(reqName)}`;
        const prevChange = touchedReqOwner.get(key);
        if (prevChange && prevChange !== id) {
          throw new SddCliError(
            'SPEC_CONFLICT_REQUIRES_RESOLUTION',
            `批量归档预检拦截：变更 [${prevChange}] 与 [${id}] 同时修改了领域 "${df.domain}" 的同一需求 "${reqName}"。请先通过 /sdd-update 对齐冲突规格。`,
            { exitCode: 2, target: `${df.domain}:${reqName}` }
          );
        }
        touchedReqOwner.set(key, id);
      }
    }
  }

  // === 阶段 2：预检全部通过，按序提交归档 ===
  const archived: ArchiveChangeResult[] = [];
  const warnings: string[] = [];
  for (const id of targetIds) {
    const res = archiveCompletedChange(projectRoot, {
      changeId: id,
      force: options.force,
      nowIso,
    });
    archived.push(res);
    warnings.push(...res.warnings);
  }
  return { archived, warnings };
}

/** 跨仓只读规格索引单仓条目 */
export interface ResolvedCrossRepoRef {
  id: string;
  path: string;
  resolvedSpecsRoot: string;
  available: boolean;
  specs: Array<{ domain: string; summary: string }>;
  fetchExample: string;
}

/** 围栏代码块感知提取规格文件首句定位摘要（单行 <=120 字符） */
function extractSpecOneLineSummary(markdown: string): string {
  const lines = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const mask = buildCodeFenceMask(lines);
  let inPurpose = false;
  for (let i = 0; i < lines.length; i++) {
    if (mask[i]) continue;
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    if (/^##\s+(?:Purpose|领域定位)/i.test(trimmed)) {
      inPurpose = true;
      continue;
    }
    if (/^#+/.test(trimmed)) {
      if (inPurpose) break;
      continue;
    }
    if (inPurpose) {
      return trimmed.replace(/\s+/g, ' ').slice(0, 120);
    }
  }
  return '';
}

/**
 * 解析无状态跨仓只读规格引用（`CAP-005` — 零全局锁、支持 `.sdd/.local/config.json` 本机路径覆盖，总输出受 4KB 预算约束）。
 */
export function resolveCrossRepoReferences(
  projectRoot: string,
  rawRefs?: CrossRepoReference[]
): ResolvedCrossRepoRef[] {
  let localOverrides: Record<string, string> = {};
  const localCfgPath = join(getSddLocalDir(projectRoot), 'config.json');
  if (existsSync(localCfgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(localCfgPath, 'utf8')) as {
        referencePaths?: Record<string, string>;
      };
      if (parsed?.referencePaths && typeof parsed.referencePaths === 'object') {
        localOverrides = parsed.referencePaths;
      }
    } catch {
      // ignore malformed local override
    }
  }

  if (!rawRefs || rawRefs.length === 0) return [];

  const MAX_INDEX_BYTES = 4096;
  let usedBytes = 0;
  const results: ResolvedCrossRepoRef[] = [];

  rawRefs.forEach((entry, idx) => {
    const rawId =
      typeof entry === 'string'
        ? entry
            .replace(/[\\/]+$/, '')
            .split(/[\\/]/)
            .filter((seg) => seg && seg !== '.sdd' && seg !== 'specs' && seg !== 'openspec')
            .pop() || `ref-${idx + 1}`
        : entry.id.trim();
    const rawPath = localOverrides[rawId] ?? (typeof entry === 'string' ? entry : entry.path);
    const absCandidate = resolve(projectRoot, rawPath);

    // 智能兼容直接指向 `<repo>/.sdd/specs`、`<repo>/openspec/specs` 或 `<repo>` 根目录
    let specsRoot = absCandidate;
    if (existsSync(join(absCandidate, '.sdd', 'specs'))) {
      specsRoot = join(absCandidate, '.sdd', 'specs');
    } else if (existsSync(join(absCandidate, 'openspec', 'specs'))) {
      specsRoot = join(absCandidate, 'openspec', 'specs');
    }

    const available = existsSync(specsRoot);
    const specs: Array<{ domain: string; summary: string }> = [];

    if (available && usedBytes < MAX_INDEX_BYTES) {
      for (const sf of findSpecFiles(specsRoot)) {
        const summary = extractSpecOneLineSummary(readFileSync(sf.fullPath, 'utf8'));
        const lineCost = Buffer.byteLength(`${rawId}/${sf.domain}:${summary}`, 'utf8');
        if (usedBytes + lineCost > MAX_INDEX_BYTES && specs.length > 0) break;
        specs.push({ domain: sf.domain, summary });
        usedBytes += lineCost;
      }
    }

    results.push({
      id: rawId,
      path: rawPath,
      resolvedSpecsRoot: specsRoot,
      available,
      specs,
      fetchExample: `sdd show <domain> --ref ${rawId}`,
    });
  });

  return results;
}

/**
 * 按引用别名 `--ref <id>` 读取兄弟仓库（如后端仓或算法仓）中的指定领域活体规格全文。
 */
export function readReferencedDomainSpec(
  projectRoot: string,
  refId: string,
  domain: string
): { refId: string; domain: string; filePath: string; content: string } {
  const config = readProjectConfig(projectRoot);
  const refs = resolveCrossRepoReferences(projectRoot, config.references);
  const targetRef = refs.find((r) => r.id === refId);
  if (!targetRef) {
    throw new SddCliError(
      'UNKNOWN_REFERENCE_ID',
      `未在 .sdd/config.json 的 references 中找到跨仓引用 "${refId}"。`,
      { target: refId, fix: 'sdd doctor' }
    );
  }
  if (!targetRef.available) {
    throw new SddCliError(
      'REFERENCE_UNAVAILABLE',
      `跨仓引用 "${refId}" 路径不可达 (${targetRef.resolvedSpecsRoot})。`,
      { target: targetRef.path, fix: '检查 .sdd/config.json references 路径或在 .sdd/.local/config.json 配置本机覆盖路径' }
    );
  }

  const specFile = join(targetRef.resolvedSpecsRoot, domain, 'spec.md');
  assertPathWithinRoot(targetRef.resolvedSpecsRoot, specFile);
  if (!existsSync(specFile)) {
    const availableDomains = targetRef.specs.map((s) => s.domain).join(', ') || '(empty)';
    throw new SddCliError(
      'REFERENCED_SPEC_NOT_FOUND',
      `跨仓引用 "${refId}" 下不存在领域规格 "${domain}"（可用领域：${availableDomains}）。`,
      { target: `${refId}:${domain}`, fix: `sdd show ${targetRef.specs[0]?.domain ?? 'core'} --ref ${refId}` }
    );
  }

  return {
    refId,
    domain,
    filePath: specFile,
    content: readFileSync(specFile, 'utf8'),
  };
}
