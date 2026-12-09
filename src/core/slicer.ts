/**
 * @file src/core/slicer.ts
 * @description 四层防御型 Markdown 设计契约章节切片器（Safe Design Section Slicer）。
 *
 * 为什么要设计四层安全机制？（采纳自上下文工程专家审计结论）：
 * 1. 小文档免切直通（<=8KB 且 <=120 行）：常规 Standard 需求的设计文档本身很精炼，整篇读取最稳妥，无需切片。
 * 2. 围栏代码块感知（Fence-Aware）：忽略 ``` 与 ~~~ 代码块内部的 `# 注释`，防止把 SQL/Bash 注释误判为章节标题。
 * 3. 强制置顶全局脊柱（Always-Pinned `## 1.`）：实战证明 90% 的任务卡只引用局部接口章节（如 `§4`），漏引 `§1` 中的
 *    全局分层/鉴权/事务红线；切片器无论卡片是否声明，永远置顶保留 `## 1.` 全局架构红线。
 * 4. 省略目录行号路标 + 零命中 Fail-Open 回退：在切片末尾附上被省略章节的精确行号（如 `## 3.3 授权流 (lines 85-95)`），
 *    让 AI 一眼看到全貌并可按行号补读；一旦无法匹配任何有效章节则自动回退全文件，绝不返回空切片导致“契约致盲”。
 */

/** 解析出的 Markdown 编号章节节点 */
export interface DesignHeadingNode {
  /** 章节编号，如 "1"、"3.2"、"4" */
  num: string;
  /** Markdown 标题井号层级（2~4） */
  level: number;
  /** 原始标题行文本 */
  rawHeading: string;
  /** 1-based 起始行号（含标题行） */
  startLine: number;
  /** 1-based 结束行号（延伸至下一个同级或更高层级标题前一行） */
  endLine: number;
}

/** 切片计算结果 */
export interface DesignSliceResult {
  /** 是否实际启用了局部切片（小文档或零命中回退时为 false） */
  sliced: boolean;
  /** 推荐放入 ActionPacket 的紧凑行号选择器（如 `.sdd/changes/id/02-design.md:1-22,85-140`）及省略路标 */
  selectors: string[];
  /** 组装好的切片 Markdown 正文（供 `sdd next --slice` 按需读取） */
  sliceText?: string;
}

/** 小设计文档免切阈值：不超过 8 KiB 且不超过 120 行时直接读全文 */
const SMALL_DESIGN_BYTES = 8192;
const SMALL_DESIGN_LINES = 120;

/**
 * 构建围栏代码块感知的编号标题树索引。
 * 父章节（如 `## 4.`）的 `endLine` 会自动覆盖其下所有子章节（`### 4.1`、`### 4.2`）。
 */
export function indexDesignHeadings(markdown: string): DesignHeadingNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const rawNodes: Array<Omit<DesignHeadingNode, 'endLine'>> = [];
  let inFence = false;
  let fenceMarker = '';

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceMarker = marker;
      } else if (marker === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      continue;
    }
    if (inFence) continue;

    // 识别 `## 1. 架构`、`### 3.2 Shared DTO`、`## 第 2 部分` 等标准编号标题
    const headingMatch = line.match(
      /^(#{2,4})\s*(?:Part\s*|Section\s*|第\s*)?(\d+(?:\.\d+)*)(?:\s*[.、:：)\]]|\s+|$)/i
    );
    if (headingMatch) {
      rawNodes.push({
        num: headingMatch[2],
        level: headingMatch[1].length,
        rawHeading: line.trim(),
        startLine: idx + 1,
      });
    }
  }

  const totalLines = lines.length;
  return rawNodes.map((node, i) => {
    let endLine = totalLines;
    for (let j = i + 1; j < rawNodes.length; j++) {
      if (rawNodes[j].level <= node.level) {
        endLine = rawNodes[j].startLine - 1;
        break;
      }
    }
    while (endLine > node.startLine && lines[endLine - 1].trim() === '') {
      endLine--;
    }
    return { ...node, endLine };
  });
}

/**
 * 从任务卡正文的“第 2 节（读取范围与契约引用）”中容错提取引用的设计文档章节号列表。
 * 兼容实战中常见的多种中英文写法：
 * - `02-design.md 第 1、2、3.2、4.3 节`
 * - `设计 §3.1–3.3、§4`
 * - `02-design.md#Section-3`
 * 同时剥离 `REQ-01`、`T04`、`Phase 2` 等非章节数字噪声。
 */
export function extractReferencedSectionsFromCard(taskCardMarkdown: string): string[] {
  const normalized = taskCardMarkdown.replace(/\r\n/g, '\n');
  // 截取 `## 2.` 章节范围，避免误抓实施步骤中的序号
  const sec2Match = normalized.match(/^##\s*2\.[^\n]*\n([\s\S]*?)(?=^##\s*3\.|$)/m);
  const candidateBlock = sec2Match ? sec2Match[1] : normalized;

  const relevantLines = candidateBlock
    .split('\n')
    .filter((l) => /(?:02-design|design|设计|§|第\s*\d)/i.test(l));
  if (relevantLines.length === 0) return [];

  // 清除 REQ-xx、Txx、Phase N 等干扰编号
  const cleaned = relevantLines
    .join(' ')
    .replace(/\b(?:REQ|T)-\d+\b/gi, ' ')
    .replace(/\bT\d+\b/g, ' ')
    .replace(/\bPhase\s*\d+\b/gi, ' ')
    .replace(/第\s*\d+\s*期/g, ' ');

  const refs: string[] = [];

  // 1. 提取锚点引导的编号串（例如 `§3.1–3.3、§4` 或 `第 1、2、3.2–3.3 节` 或 `#Section-3`）
  const groupRe =
    /(?:02-design\.md\s*#?(?:Section-?)?|#Section-?|§+\s*|Sections?\s+|第\s*)(\d+(?:\.\d+)?(?:\s*(?:[-–—~～至]|to|,|，|、|&|and|§)\s*\d+(?:\.\d+)?)*)/gi;

  let m: RegExpExecArray | null;
  while ((m = groupRe.exec(cleaned)) !== null) {
    const expr = m[1].replace(/§/g, '');
    for (const part of expr.split(/(?:,|，|、|&|\band\b)/i)) {
      const token = part.trim();
      if (!token) continue;
      refs.push(token);
    }
  }

  return Array.from(new Set(refs));
}

/**
 * 将章节引用 Token（支持单个编号 `"3.2"` 或区间 `"3.1–3.3"` / `"4-5"`）展开为命中的标题节点。
 */
function matchNodesByRefTokens(
  nodes: DesignHeadingNode[],
  rawTokens: string[]
): Set<string> {
  const matchedNums = new Set<string>();

  const addExactOrPrefix = (target: string): void => {
    for (const node of nodes) {
      if (node.num === target || node.num.startsWith(`${target}.`)) {
        matchedNums.add(node.num);
      }
    }
  };

  for (const raw of rawTokens) {
    const rangeMatch = raw.match(/^(\d+(?:\.\d+)?)\s*(?:[-–—~～至]|to)\s*(\d+(?:\.\d+)?)$/i);
    if (!rangeMatch) {
      if (/^\d+(?:\.\d+)*$/.test(raw.trim())) {
        addExactOrPrefix(raw.trim());
      }
      continue;
    }

    const startStr = rangeMatch[1];
    const endStr = rangeMatch[2];
    const startParts = startStr.split('.').map(Number);
    const endParts = endStr.split('.').map(Number);

    // 顶层区间（如 `4–5`）
    if (startParts.length === 1 && endParts.length === 1) {
      for (let n = startParts[0]; n <= endParts[0]; n++) {
        addExactOrPrefix(String(n));
      }
    } else if (
      startParts.length === 2 &&
      endParts.length === 2 &&
      startParts[0] === endParts[0]
    ) {
      // 同父级子章节区间（如 `3.1–3.3`）
      const parent = startParts[0];
      for (let sub = startParts[1]; sub <= endParts[1]; sub++) {
        addExactOrPrefix(`${parent}.${sub}`);
      }
    } else {
      addExactOrPrefix(startStr);
      addExactOrPrefix(endStr);
    }
  }

  return matchedNums;
}

/** 合并重叠或紧邻的行号区间，输出最简区间数组 */
function mergeLineRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = merged[merged.length - 1];
    const cur = sorted[i];
    if (cur[0] <= prev[1] + 2) {
      prev[1] = Math.max(prev[1], cur[1]);
    } else {
      merged.push([...cur]);
    }
  }
  return merged;
}

/**
 * 为当前激活的任务卡计算 `02-design.md` 的安全上下文切片。
 */
export function computeDesignContextSlice(
  designContent: string,
  designRelPath: string,
  taskCardContent: string,
  explicitDesignSections?: string[]
): DesignSliceResult {
  const normalized = designContent.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const byteLength = Buffer.byteLength(normalized, 'utf8');

  // 第 1 层防御：小于 8KB 且不超过 120 行的精炼设计文档直接读全文，零遗漏风险
  if (byteLength <= SMALL_DESIGN_BYTES && lines.length <= SMALL_DESIGN_LINES) {
    return { sliced: false, selectors: [designRelPath] };
  }

  const nodes = indexDesignHeadings(normalized);
  if (nodes.length === 0) {
    return { sliced: false, selectors: [designRelPath] };
  }

  const refTokens =
    explicitDesignSections && explicitDesignSections.length > 0
      ? explicitDesignSections
      : extractReferencedSectionsFromCard(taskCardContent);

  if (refTokens.length === 0) {
    return { sliced: false, selectors: [designRelPath] };
  }

  const matchedNums = matchNodesByRefTokens(nodes, refTokens);
  // 第 4 层防御：若解析后未命中任何有效章节，Fail-Open 自动回退全文
  if (matchedNums.size === 0) {
    return { sliced: false, selectors: [designRelPath] };
  }

  // 第 3 层防御：永远强制置顶 `## 1.` 全局架构边界与红线脊柱，防止单卡丢失全局不变量
  for (const node of nodes) {
    if (node.num === '1' || node.num.startsWith('1.')) {
      matchedNums.add(node.num);
    }
  }

  // 包含文档第 1 行主标题，以及所有命中的章节行区间
  const selectedRanges: Array<[number, number]> = [[1, Math.max(1, nodes[0].startLine - 1)]];
  const omittedLabels: string[] = [];

  for (const node of nodes) {
    if (matchedNums.has(node.num)) {
      selectedRanges.push([node.startLine, node.endLine]);
    } else {
      // 若父节点已整体入选，则子节点不计入省略列表
      const parentPrefix = node.num.includes('.')
        ? node.num.slice(0, node.num.lastIndexOf('.'))
        : '';
      if (!parentPrefix || !matchedNums.has(parentPrefix)) {
        omittedLabels.push(`${node.rawHeading} (lines ${node.startLine}-${node.endLine})`);
      }
    }
  }

  const merged = mergeLineRanges(selectedRanges);
  // 若选中行数已占全文 85% 以上，则直接读全文更清晰
  const coveredLines = merged.reduce((sum, [s, e]) => sum + (e - s + 1), 0);
  if (coveredLines >= lines.length * 0.85) {
    return { sliced: false, selectors: [designRelPath] };
  }

  const rangeSpec = merged.map(([s, e]) => `${s}-${e}`).join(',');
  const selectors = [`${designRelPath}:${rangeSpec}`];
  if (omittedLabels.length > 0) {
    selectors.push(`[未展开章节路标: ${omittedLabels.join(' | ')}]`);
  }

  const sliceChunks = merged.map(([s, e]) => lines.slice(s - 1, e).join('\n'));
  if (omittedLabels.length > 0) {
    sliceChunks.push(
      `<!-- 未展开的 02-design.md 其他章节（如需参考请按行号读取）：\n${omittedLabels.map((l) => `- ${l}`).join('\n')}\n-->`
    );
  }

  return {
    sliced: true,
    selectors,
    sliceText: sliceChunks.join('\n\n'),
  };
}
