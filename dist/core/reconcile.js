/**
 * @file src/core/reconcile.ts
 * @description 自校验内容指纹（`sdd-content-sha256`）签名与用户手改文件保护对账引擎。
 *
 * 为什么采用“自校验内嵌哈希头”替代 OpenSpec 庞大的历史发布指纹静态表？
 * 1. OpenSpec 每次发版需运行脚本抓取全组合指纹写入 `released-generated-fingerprints.ts`，维护成本高；
 * 2. 本引擎在生成每个技能/命令文件时，对剥离指纹行本身及归一化（去 BOM、`\r\n -> \n`）后的正文计算 16 位 SHA-256，
 *    以内嵌注释或 YAML 字段写入文件（`sdd-content-sha256: <16-hex>`）。
 * 3. 当后续运行 `sdd update` 或 `sdd init --uninstall` 时：
 *    - 若磁盘文件正文重算哈希 === 文件头记录的 `sdd-content-sha256` $\rightarrow$ **确认未经用户手改**，可安全升级或清理！
 *    - 若重算哈希 !== 记录值（用户改过一行字！），或无指纹头且不属于旧版特征头 $\rightarrow$ **判定为 `user_modified`**，
 *      自动归入 `keep_user_modified` 绝不静默覆写或误删（除非用户显式传 `--force`）！
 */

import { createHash } from 'node:crypto';
                                                      

const HASH_TAG_PREFIX = 'sdd-content-sha256:';
const HTML_STAMP_RE = /^<!--\s*sdd-content-sha256:\s*([0-9a-f]{16})\s*-->[ \t]*\n?/m;
const TOML_STAMP_RE = /^#\s*sdd-content-sha256:\s*([0-9a-f]{16})[ \t]*\n?/m;
const YAML_STAMP_RE = /^[ \t]*sdd-content-sha256:\s*"?([0-9a-f]{16})"?[ \t]*\n?/m;

/** 归一化生成文本（去 UTF-8 BOM，统一 `\r\n -> \n`）以确保 Windows `core.autocrlf` 检出后指纹恒定 */
export function normalizeGeneratedText(content        )         {
  return content.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
}

/** 剥离内嵌的 `sdd-content-sha256` 标记行，返回纯载荷与提取到的旧签名 */
export function extractEmbeddedStamp(rawContent        )   
                              
                    
  {
  const norm = normalizeGeneratedText(rawContent);

  const yamlMatch = norm.match(YAML_STAMP_RE);
  if (yamlMatch) {
    return {
      embeddedHash: yamlMatch[1],
      cleanBody: norm.replace(YAML_STAMP_RE, ''),
    };
  }

  const htmlMatch = norm.match(HTML_STAMP_RE);
  if (htmlMatch) {
    return {
      embeddedHash: htmlMatch[1],
      cleanBody: norm.replace(HTML_STAMP_RE, ''),
    };
  }

  const tomlMatch = norm.match(TOML_STAMP_RE);
  if (tomlMatch) {
    return {
      embeddedHash: tomlMatch[1],
      cleanBody: norm.replace(TOML_STAMP_RE, ''),
    };
  }

  return { embeddedHash: null, cleanBody: norm };
}

/** 计算纯载荷的 16 位短 SHA-256 指纹 */
export function hashManagedBody(cleanBody        )         {
  const canonical = normalizeGeneratedText(cleanBody).trimEnd() + '\n';
  return createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

/**
 * 为即将生成的受管文件注入自校验内容指纹头：
 * - 若以 YAML Frontmatter (`---\n`) 开头，注入到 Frontmatter 内部；
 * - 若为 `.toml` 文件，注入顶行 `# sdd-content-sha256: <hex>` 注释；
 * - 其他 Markdown/Prompt 文件，注入末尾或顶行 HTML 注释。
 */
export function stampManagedContent(
  rawBody        ,
  fileFormat                                          = 'markdown'
)         {
  const { cleanBody } = extractEmbeddedStamp(rawBody);
  const digest = hashManagedBody(cleanBody);

  if (fileFormat === 'toml') {
    return `# ${HASH_TAG_PREFIX} ${digest}\n${cleanBody}`;
  }

  const fmMatch = cleanBody.match(/^(---[ \t]*\n[\s\S]*?)\n(---[ \t]*(?:\n|$)[\s\S]*)$/);
  if (fmMatch) {
    return `${fmMatch[1]}\n${HASH_TAG_PREFIX} "${digest}"\n${fmMatch[2]}`;
  }

  const continueMatch =
    fileFormat === 'continue-prompt'
      ? cleanBody.match(/^([a-zA-Z_][\w-]*:[\s\S]*?)\n(---[ \t]*(?:\n|$)[\s\S]*)$/)
      : null;
  if (continueMatch) {
    return `${continueMatch[1]}\n${HASH_TAG_PREFIX} "${digest}"\n${continueMatch[2]}`;
  }

  const sep = cleanBody.endsWith('\n') ? '' : '\n';
  return `${cleanBody}${sep}<!-- ${HASH_TAG_PREFIX} ${digest} -->\n`;
}

/**
 * 识别是否为 v1~v3 历史版本生成的无哈希戳旧版受管文件（允许平滑无缝升级到 v4 带指纹格式）。
 */
function isLegacyUnstampedManagedFile(normContent        )          {
  if (normContent.includes('<!-- SDD-FOUNDATION-START -->')) return true;
  if (/^---\nname:\s*sdd(?:-[a-z0-9-]+)?\ndescription:/m.test(normContent)) {
    // 进一步确认包含本插件特征命令标识，避免误判用户自建同名文件
    return /(?:sdd\s+(?:init|start|propose|next|status|check|advance|done|note|handoff|archive|sync)|\.sdd\/)/.test(
      normContent
    );
  }
  if (/^description\s*=\s*"SDD|^description:\s*"?在当前项目初始化 SDD|^description:\s*"?一键创建变更|^description:\s*"?按原子任务卡|^description:\s*"?查询当前 SDD/m.test(normContent)) {
    return true;
  }
  if (normContent.includes('npx sdd next') || normContent.includes('.sdd/bin/sdd.mjs')) {
    return true;
  }
  return false;
}

                              
             
                       
                      
                    

/**
 * 判定磁盘现有受管文件的归属状态，保护用户手改内容不被覆盖。
 */
export function classifyManagedFile(
  existingRaw               ,
  desiredStampedContent        
)                   {
  if (existingRaw === null) return 'missing';

  const normExisting = normalizeGeneratedText(existingRaw);
  const normDesired = normalizeGeneratedText(desiredStampedContent);
  if (normExisting === normDesired) {
    return 'managed_unchanged';
  }

  const { embeddedHash, cleanBody } = extractEmbeddedStamp(normExisting);
  if (embeddedHash !== null) {
    const actualBodyHash = hashManagedBody(cleanBody);
    return actualBodyHash === embeddedHash ? 'managed_outdated' : 'user_modified';
  }

  if (isLegacyUnstampedManagedFile(normExisting)) {
    return 'managed_outdated';
  }

  return 'user_modified';
}

/**
 * 安全受管写入：自动分类现有文件，保留用户手改文件（除非 `force === true`）。
 * @returns 是否实际写入（新增或更新）了目标文件
 */
export function reconcileWriteManagedFile(
  ops                  ,
  targetPath        ,
  rawBody        ,
  ownerTool        ,
  options                                                                        = {}
)          {
  const stamped = stampManagedContent(rawBody, options.format ?? 'markdown');
  const existing = ops.view.exists(targetPath) ? ops.view.readText(targetPath) : null;
  const state = classifyManagedFile(existing, stamped);

  if (state === 'missing') {
    ops.writeFile(targetPath, stamped, ownerTool, true);
    return true;
  }
  if (state === 'managed_unchanged') {
    ops.recordUnchanged(targetPath, ownerTool);
    return false;
  }
  if (state === 'managed_outdated' || options.force) {
    ops.writeFile(targetPath, stamped, ownerTool, false);
    return true;
  }

  ops.recordSkippedUserEdit(
    targetPath,
    ownerTool,
    'Detected manual user modifications (fingerprint mismatch); preserved on disk. Pass --force to overwrite.'
  );
  return false;
}

/**
 * 安全受管删除（供档位切换裁剪或 `--uninstall` 使用）：仅删除确认未经用户手改的受管文件。
 */
export function reconcileRemoveManagedFile(
  ops                  ,
  targetPath        ,
  ownerTool        ,
  options                      = {}
)          {
  if (!ops.view.exists(targetPath)) return false;
  const existing = ops.view.readText(targetPath);
  const { embeddedHash, cleanBody } = extractEmbeddedStamp(existing);
  const isUntouchedManaged =
    embeddedHash !== null
      ? hashManagedBody(cleanBody) === embeddedHash
      : isLegacyUnstampedManagedFile(normalizeGeneratedText(existing));

  if (isUntouchedManaged || options.force) {
    ops.removeFile(targetPath, ownerTool);
    return true;
  }

  ops.recordSkippedUserEdit(
    targetPath,
    ownerTool,
    'File contains manual user edits; kept on disk during cleanup/uninstall.'
  );
  return false;
}
