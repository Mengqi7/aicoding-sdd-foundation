#!/usr/bin/env node
/**
 * @file scripts/build-binary.mjs
 * @description 可选跨平台零 Node 单文件二进制打包脚本（`P9-T02`）：
 *              先调用 `buildDist()` 生成内嵌了全部 `skills/` 与 `templates/` 内存资产的 `dist/`，
 *              再调用 `bun build --compile` 生成跨平台独立可执行文件（`dist-bin/sdd-*`）。
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDist } from './build.mjs';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT_DIR, 'dist-bin');

const TARGET_MAP = {
  'windows-x64': { bunTarget: 'bun-windows-x64-baseline', ext: '.exe' },
  'linux-x64': { bunTarget: 'bun-linux-x64-baseline', ext: '' },
  'linux-x64-musl': { bunTarget: 'bun-linux-x64-musl-baseline', ext: '' },
  'darwin-arm64': { bunTarget: 'bun-darwin-arm64', ext: '' },
  'darwin-x64': { bunTarget: 'bun-darwin-x64-baseline', ext: '' },
};

const args = process.argv.slice(2);
const defaultHostKey = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
const selectedKeys = args.includes('--all')
  ? Object.keys(TARGET_MAP)
  : args.length > 0
    ? args
    : [defaultHostKey];

const probeBun = spawnSync('bun', ['--version'], { encoding: 'utf8', stdio: 'pipe' });
if (probeBun.error || probeBun.status !== 0) {
  console.error(
    'BUN_NOT_INSTALLED: Standalone single-file binary compilation requires `bun` in PATH. Standard Node >=18/20 `dist/` build does not require Bun (`npm run build`).'
  );
  process.exit(1);
}

const distInfo = buildDist();
mkdirSync(OUT_DIR, { recursive: true });

const checksumLines = [];

for (const key of selectedKeys) {
  const target = TARGET_MAP[key];
  if (!target) {
    console.error(`UNKNOWN_BINARY_TARGET: "${key}". Valid targets: ${Object.keys(TARGET_MAP).join(', ')}`);
    process.exit(1);
  }
  const assetName = `sdd-${key}${target.ext}`;
  const outFile = join(OUT_DIR, assetName);
  const compileArgs = [
    'build',
    '--compile',
    `--target=${target.bunTarget}`,
    join(ROOT_DIR, 'dist', 'cli', 'index.js'),
    '--outfile',
    outFile,
  ];
  const res = spawnSync('bun', compileArgs, { cwd: ROOT_DIR, stdio: 'inherit' });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
  const sha256 = createHash('sha256').update(readFileSync(outFile)).digest('hex').toUpperCase();
  checksumLines.push(`${sha256}  ${assetName}`);
}

const sumsPath = join(OUT_DIR, 'SHA256SUMS');
writeFileSync(sumsPath, `${checksumLines.join('\n')}\n`, 'utf8');

console.log(
  JSON.stringify({
    ok: true,
    version: distInfo.version,
    targets: selectedKeys,
    sumsPath,
    outDir: OUT_DIR,
  })
);
