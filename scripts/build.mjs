#!/usr/bin/env node
/**
 * @file scripts/build.mjs
 * @description 零外部依赖构建流水线（落实 `CAP-001`）：
 *              1. 调用 `generateEmbeddedAssets()` 将 `skills/` 与 `templates/` 内嵌编译至 `src/generated/assets.ts`；
 *              2. 利用 Node 内置 `node:module.stripTypeScriptTypes` 将 `src/` 下全部 `.ts` 源码编译为标准 ES2022 JS，
 *                 同时自动将相对导入（`from './foo.ts'` / `import('../commands/bar.ts')`）重写为 `.js` 后缀；
 *              3. 产出零运行时依赖、兼容 Node >=18/20 LTS 毫秒级直跑的 `dist/` 目录及 SDK 类型入口声明 `dist/index.d.ts`。
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateEmbeddedAssets } from './generate-embedded-assets.mjs';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(SCRIPT_DIR, '..');
const SRC_DIR = join(ROOT_DIR, 'src');
const DIST_DIR = join(ROOT_DIR, 'dist');

/**
 * 将剥离类型后的 JS 代码中的本地相对 `.ts` 模块说明符重写为 `.js`，确保标准 Node ESM 加载器（Node 18/20/22+）直接解析。
 * @param {string} jsCode
 */
function rewriteRelativeTsSpecifiers(jsCode, isGeneratedAssetFile = false) {
  if (isGeneratedAssetFile) return jsCode;
  return jsCode
    // 清除 `import { type X } from './foo.ts'` 被擦除类型后残留的空导入语句
    .replace(/^[ \t]*import[ \t]*\{[ \t\r\n,]*\}[ \t]*from[ \t]*['"][^'"]+['"][ \t]*;?[ \t]*$/gm, '')
    // 仅重写顶层静态 import/export 语句中的相对 `.ts` 后缀，绝不触碰字符串常量内部文本
    .replace(
      /(^[ \t]*(?:import|export)\b[^;'"]*?\bfrom\s+['"]|^[ \t]*import\s+['"])(\.\.?\/[^'"]+)\.ts(['"])/gm,
      '$1$2.js$3'
    )
    .replace(
      /(\bimport\s*\(\s*['"])(\.\.?\/[^'"]+)\.ts(['"])/g,
      '$1$2.js$3'
    );
}

/**
 * 执行全量 `dist/` 构建。
 */
export function buildDist() {
  const assetInfo = generateEmbeddedAssets();
  rmSync(DIST_DIR, { recursive: true, force: true });
  mkdirSync(DIST_DIR, { recursive: true });

  let compiledCount = 0;

  /** @param {string} curDir */
  const walk = (curDir) => {
    for (const entry of readdirSync(curDir, { withFileTypes: true })) {
      const srcAbs = join(curDir, entry.name);
      if (entry.isDirectory()) {
        walk(srcAbs);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;

      const relTs = relative(SRC_DIR, srcAbs);
      const relJs = relTs.replace(/\.ts$/, '.js');
      const outAbs = join(DIST_DIR, relJs);

      const isAssets = relTs.replace(/\\/g, '/') === 'generated/assets.ts';
      const rawTs = readFileSync(srcAbs, 'utf8');
      const stripped = stripTypeScriptTypes(rawTs, { mode: 'strip' });
      const finalJs = rewriteRelativeTsSpecifiers(stripped, isAssets);

      mkdirSync(dirname(outAbs), { recursive: true });
      writeFileSync(outAbs, finalJs, 'utf8');
      compiledCount++;
    }
  };

  walk(SRC_DIR);

  // 生成无 `.ts` 后缀的标准 `.d.ts` 入口声明（避免下游 TS 项目触发 TS5097 错误）
  const srcIndexContent = readFileSync(join(SRC_DIR, 'index.ts'), 'utf8');
  const dtsIndex = srcIndexContent.replace(
    /(from\s+['"])\.\/([^'"]+)\.ts(['"])/g,
    '$1../src/$2.js$3'
  );
  writeFileSync(join(DIST_DIR, 'index.d.ts'), dtsIndex, 'utf8');

  return {
    distDir: DIST_DIR,
    compiledCount,
    embeddedSkills: assetInfo.skillCount,
    embeddedTemplates: assetInfo.templateCount,
    version: assetInfo.version,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const result = buildDist();
  console.log(JSON.stringify({ ok: true, ...result }));
}
