/**
 * @file src/core/frontmatter.ts
 * @description 任务卡（`tasks/T*.md`）顶部 YAML Frontmatter 的零依赖解析器与 `state.json` 同步引擎。
 *
 * 核心职责：
 * 1. 确保 AI 只需编写人类可读的 Markdown 任务卡，由 CLI 自动解析同步至 `state.json`（杜绝手改 JSON 出错）。
 * 2. 支持引号感知的 `#` 行内注释剥离，避免破坏类似 `"REQ-01 #1"` 或 `C#` 的合法内容。
 * 3. 按 `(phase, 任务数字编号)` 进行确定性排序并执行 DAG 单向无环依赖校验（禁止循环依赖、前向依赖与跨期逆向依赖）。
 */

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeRelPath,                    } from './schema.js';

/** 单张任务卡解析后的结构化 Frontmatter 字段 */
                                        
             
                
                
                      
                            
                       
                    
 

/** 单文件 Frontmatter 解析结果 */
                                         
              
                               
                 
 

/**
 * 引号感知的 YAML 行内注释剥离函数。
 * 为什么不能简单用 `line.split('#')[0]`？
 * 因为 `verifyCmd: npm test -- -t "case #1"` 或 `title: "C# Adapter"` 中的 `#` 属于业务内容；
 * 只有在单/双引号外部，且位于行首或紧跟空白字符（空格/Tab）之后的 `#` 才是真正的 YAML 注释。
 */
export function stripYamlInlineComment(line        )         {
  let inSingle = false;
  let inDouble = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      // YAML 单引号内通过连续两个单引号 `''` 转义
      if (inSingle && line[i + 1] === "'") {
        i++;
        continue;
      }
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      // 双引号内跳过反斜杠转义字符 `\"`
      if (inDouble && ch === '"') {
        let backslashes = 0;
        for (let k = i - 1; k >= 0 && line[k] === '\\'; k--) {
          backslashes++;
        }
        if (backslashes % 2 === 1) continue;
      }
      inDouble = !inDouble;
      continue;
    }
    if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t') {
        return line.slice(0, i).trimEnd();
      }
    }
  }
  return line;
}

/**
 * 解析任务卡 Markdown 顶部的 `--- ... ---` YAML Frontmatter 块。
 * 支持单行标量、行内数组 `[a, b]`、多行 `- item` 列表及行尾注释。
 */
export function parseTaskFrontmatter(markdownContent        )                         {
  const normalized = markdownContent.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) {
    return { ok: false, error: 'Missing YAML frontmatter block (--- ... ---) at top of file' };
  }

  const yamlBody = match[1];
  const lines = yamlBody.split('\n');
  const rawMap                                    = {};
  let currentListKey                = null;

  for (const rawLine of lines) {
    const cleanLine = stripYamlInlineComment(rawLine);
    const trimmed = cleanLine.trim();
    if (!trimmed) continue;

    // 解析多行列表项：`- src/foo.ts`
    if (trimmed.startsWith('- ')) {
      if (!currentListKey) {
        return { ok: false, error: `Unexpected YAML list item without parent key: "${trimmed}"` };
      }
      const itemVal = stripQuotes(trimmed.slice(2).trim());
      if (itemVal) {
        (rawMap[currentListKey]            ).push(itemVal);
      }
      continue;
    }

    // 解析键值对：`key: value`
    const colonIdx = cleanLine.indexOf(':');
    if (colonIdx === -1) {
      return { ok: false, error: `Malformed YAML line in frontmatter: "${trimmed}"` };
    }

    const key = cleanLine.slice(0, colonIdx).trim();
    const valPart = cleanLine.slice(colonIdx + 1).trim();

    if (valPart === '') {
      // 值为空表示后续紧跟多行 `- item` 列表（即使后面带了 `# 注释` 也已被提前剥离）
      rawMap[key] = [];
      currentListKey = key;
    } else if (valPart.startsWith('[') && valPart.endsWith(']')) {
      // 行内数组语法：`dependsOn: [T01, T02]`
      currentListKey = null;
      const inner = valPart.slice(1, -1).trim();
      rawMap[key] = inner
        ? inner
            .split(',')
            .map((s) => stripQuotes(s.trim()))
            .filter(Boolean)
        : [];
    } else {
      // 普通标量键值
      currentListKey = null;
      rawMap[key] = stripQuotes(valPart);
    }
  }

  const id = typeof rawMap.id === 'string' ? rawMap.id.trim() : '';
  const title = typeof rawMap.title === 'string' ? rawMap.title.trim() : '';
  const phaseRaw = typeof rawMap.phase === 'string' ? Number.parseInt(rawMap.phase, 10) : 1;
  const phase = Number.isFinite(phaseRaw) && phaseRaw > 0 ? phaseRaw : 1;
  const verifyCmd = typeof rawMap.verifyCmd === 'string' ? rawMap.verifyCmd.trim() : '';

  const toStringList = (raw                               )           =>
    Array.isArray(raw) ? raw : typeof raw === 'string' && raw ? [raw] : [];

  const dependsOn = toStringList(rawMap.dependsOn);
  const designSections = toStringList(rawMap.designSections);
  const writeScope = toStringList(rawMap.writeScope).map(normalizeRelPath).filter(Boolean);

  if (!id) {
    return { ok: false, error: 'Frontmatter missing required field: "id"' };
  }
  if (!/^T\d+$/.test(id)) {
    return {
      ok: false,
      error: `Invalid task id "${id}": must follow "T<number>" format (e.g. T01)`,
    };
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
      ...(designSections.length > 0 ? { designSections } : {}),
      writeScope,
      verifyCmd,
    },
  };
}

/** 剥离包裹在标量值外层的成对单引号或双引号 */
function stripQuotes(val        )         {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

/** 提取 `T01` 中的数字序号用于确定性排序 */
function extractNumericTaskOrder(taskId        )         {
  const num = Number.parseInt(taskId.slice(1), 10);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
}

/** 任务卡目录扫描与同步返回结果 */
                                  
                         
                                                   
 

/**
 * 扫描 `.sdd/changes/<changeId>/tasks/` 下的任务卡 Markdown 文件，解析 YAML Frontmatter，
 * 并与 `state.tasks` 中已有的执行状态（`done/doing`、`subSteps`、`verifiedAt`）无损合并。
 *
 * 注意：
 * - 自动忽略 `tasks/README.md`、`tasks/INDEX.md` 或 `_` 开头的说明文件，避免非任务卡文档阻塞同步。
 * - 同步后按 `(phase, 数字任务号)` 排序再做 DAG 拓扑校验，确保即使文件名排序不一致也不会误判前向依赖。
 */
export function scanAndSyncTaskCards(
  changeDir        ,
  existingTasks                 
)                  {
  const tasksDir = join(changeDir, 'tasks');
  if (!existsSync(tasksDir)) {
    return { tasks: existingTasks, errors: [] };
  }

  const files = readdirSync(tasksDir)
    .filter(
      (f) =>
        f.endsWith('.md') &&
        !f.startsWith('_') &&
        !/^(?:README|INDEX)\.md$/i.test(f)
    )
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const existingById = new Map                       ();
  for (const t of existingTasks) {
    existingById.set(t.id, t);
  }

  const syncedTasks                  = [];
  const errors                                           = [];
  const seenIds = new Map                ();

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
    // 若任务卡修改了验证命令或可写文件边界，则清空旧的测试通过凭证，要求重新验证
    const scopeUnchanged =
      prev !== undefined &&
      prev.verifyCmd === fm.verifyCmd &&
      prev.writeScope.length === fm.writeScope.length &&
      prev.writeScope.every((s, idx) => s === fm.writeScope[idx]);

    syncedTasks.push({
      id: fm.id,
      phase: fm.phase,
      title: fm.title,
      file: relFile,
      dependsOn: fm.dependsOn,
      ...(fm.designSections ? { designSections: fm.designSections } : {}),
      writeScope: fm.writeScope,
      verifyCmd: fm.verifyCmd,
      ...(prev?.verifiedAt && scopeUnchanged ? { verifiedAt: prev.verifiedAt } : {}),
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

  // 按 (phase 升序, 任务编号数字升序) 稳定排序，避免因文件名命名前缀差异导致假逆序
  syncedTasks.sort(
    (a, b) =>
      a.phase - b.phase || extractNumericTaskOrder(a.id) - extractNumericTaskOrder(b.id)
  );

  // DAG 依赖合法性校验：禁止自依赖、不存在的任务 ID、向后/循环依赖以及低期卡依赖高期卡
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
      } else if (syncedTasks[depIdx].phase > task.phase) {
        errors.push({
          file: task.file,
          message: `Task "${task.id}" (phase ${task.phase}) cannot depend on later-phase task "${depId}" (phase ${syncedTasks[depIdx].phase})`,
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
