#!/usr/bin/env node
/**
 * @file scripts/release.mjs
 * @description 工业级正式发行包构建与 GitHub Releases 发布脚本（`npm run release`）：
 *              保持 Git 代码分支 100% 纯净（产物全部输出至 `.gitignore` 忽略的 `dist-bin/` 目录），一次性生成三大标准发行包：
 *              1. `sdd.bundle.mjs`：单文件自包含 Node >=18 CLI 包（约 380KB，内嵌全部 30 个模块 + 11 个专家技能 + 7 个模板）；
 *              2. `sdd-<platform>-<arch>[.exe]`：零 Node 依赖原生单文件可执行程序（支持 `--all` 一键交叉编译 Windows/Linux/macOS）；
 *              3. `aicoding-sdd-foundation-<version>.tgz`：标准 npm 压缩发行包；
 *              4. `SHA256SUMS`：全量发行资产的 SHA-256 校验和清单（供 `install.ps1` / `install.sh` 强校验）。
 *
 * 用法：
 *   npm run release                      # 本地打包当前平台二进制 + sdd.bundle.mjs + .tgz + SHA256SUMS 到 dist-bin/
 *   npm run release -- --all             # 交叉编译全平台 (Windows + Linux + macOS) 发行包到 dist-bin/
 *   npm run release -- --all --publish   # 打包并通过 GitHub CLI (`gh release`) 一键发布到 GitHub 右侧 Releases 专区
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

const rawArgs = process.argv.slice(2);
const buildAllPlatforms = rawArgs.includes('--all');
const shouldPublishGh = rawArgs.includes('--publish');
const dryRun = rawArgs.includes('--dry-run');

const defaultHostKey = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
const selectedTargets = buildAllPlatforms ? Object.keys(TARGET_MAP) : [defaultHostKey];

const pkgVersion = JSON.parse(readFileSync(join(ROOT_DIR, 'package.json'), 'utf8')).version;
const tag = `v${pkgVersion}`;

if (dryRun) {
  console.log(
    JSON.stringify({
      ok: true,
      dryRun: true,
      version: pkgVersion,
      tag,
      outDir: OUT_DIR,
      plannedArtifacts: [
        'sdd.bundle.mjs',
        `aicoding-sdd-foundation-${pkgVersion}.tgz`,
        ...selectedTargets.map((k) => `sdd-${k}${TARGET_MAP[k].ext}`),
        'SHA256SUMS',
      ],
      publishToGitHubReleases: shouldPublishGh,
    })
  );
  process.exit(0);
}

const distInfo = buildDist();
rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });

const builtAssets = [];

// 1. 生成标准 npm `.tgz` 发行包
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const packRes = spawnSync(npmCmd, ['pack', '--pack-destination', OUT_DIR], {
  cwd: ROOT_DIR,
  encoding: 'utf8',
  shell: process.platform === 'win32',
  stdio: ['ignore', 'pipe', 'pipe'],
});
if (packRes.status === 0) {
  const tgzName = `aicoding-sdd-foundation-${distInfo.version}.tgz`;
  if (existsSync(join(OUT_DIR, tgzName))) {
    builtAssets.push(tgzName);
  }
}

// 2. 检测 Bun：打包单文件 `sdd.bundle.mjs` 与跨平台原生可执行文件 `sdd-<platform>-<arch>`
const bunProbe = spawnSync('bun', ['--version'], { encoding: 'utf8', stdio: 'pipe' });
if (bunProbe.status === 0) {
  const bundleFile = join(OUT_DIR, 'sdd.bundle.mjs');
  const bundleRes = spawnSync(
    'bun',
    ['build', join(ROOT_DIR, 'dist', 'cli', 'index.js'), '--target=node', '--outfile', bundleFile],
    { cwd: ROOT_DIR, stdio: 'inherit' }
  );
  if (bundleRes.status === 0 && existsSync(bundleFile)) {
    const rawBundle = readFileSync(bundleFile, 'utf8');
    if (!rawBundle.startsWith('#!')) {
      writeFileSync(bundleFile, `#!/usr/bin/env node\n${rawBundle}`, 'utf8');
    }
    try {
      chmodSync(bundleFile, 0o755);
    } catch {
      // ignore on Windows
    }
    builtAssets.push('sdd.bundle.mjs');
  }

  for (const key of selectedTargets) {
    const target = TARGET_MAP[key];
    if (!target) continue;
    const assetName = `sdd-${key}${target.ext}`;
    const outFile = join(OUT_DIR, assetName);
    const compileRes = spawnSync(
      'bun',
      [
        'build',
        '--compile',
        `--target=${target.bunTarget}`,
        join(ROOT_DIR, 'dist', 'cli', 'index.js'),
        '--outfile',
        outFile,
      ],
      { cwd: ROOT_DIR, stdio: 'inherit' }
    );
    if (compileRes.status !== 0) {
      console.error(`Failed to compile binary target: ${key}`);
      process.exit(compileRes.status ?? 1);
    }
    builtAssets.push(assetName);
  }
} else {
  console.warn('[SDD Release] `bun` not found on PATH; generated npm .tgz package only (install bun to also build sdd.bundle.mjs & native binaries).');
}

// 3. 计算全部发行包的 SHA256SUMS
const sumLines = [];
for (const name of builtAssets) {
  const full = join(OUT_DIR, name);
  if (!existsSync(full) || !statSync(full).isFile()) continue;
  const sha = createHash('sha256').update(readFileSync(full)).digest('hex').toUpperCase();
  sumLines.push(`${sha}  ${name}`);
}
const sumsPath = join(OUT_DIR, 'SHA256SUMS');
writeFileSync(sumsPath, `${sumLines.join('\n')}\n`, 'utf8');

console.log(`\n[SDD Release] Built ${builtAssets.length} release package(s) in ${OUT_DIR}:`);
for (const name of readdirSync(OUT_DIR)) {
  const bytes = statSync(join(OUT_DIR, name)).size;
  const sizeLabel = bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
  console.log(`  • ${name.padEnd(42)} ${sizeLabel}`);
}

// 4. 若指定 `--publish`，通过 `gh release` 一键上传至 GitHub Releases 发行版页面（不污染 Git 源码树！）
if (shouldPublishGh) {
  const ghProbe = spawnSync('gh', ['--version'], { stdio: 'ignore' });
  if (ghProbe.status !== 0) {
    console.error('\n[SDD Release] GitHub CLI (`gh`) is not installed. Upload files from `dist-bin/` to https://github.com/Mengqi7/aicoding-sdd-foundation/releases/new');
    process.exit(1);
  }
  const filesToUpload = [...builtAssets, 'SHA256SUMS'].map((f) => join(OUT_DIR, f));
  const viewRes = spawnSync('gh', ['release', 'view', tag], { cwd: ROOT_DIR, stdio: 'ignore' });
  if (viewRes.status === 0) {
    console.log(`\n[SDD Release] Uploading assets to existing GitHub Release ${tag}...`);
    const up = spawnSync('gh', ['release', 'upload', tag, ...filesToUpload, '--clobber'], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
    });
    process.exit(up.status ?? 1);
  } else {
    console.log(`\n[SDD Release] Creating GitHub Release ${tag} and uploading assets...`);
    const cr = spawnSync(
      'gh',
      ['release', 'create', tag, ...filesToUpload, '--title', `SDD Foundation ${tag}`, '--generate-notes'],
      { cwd: ROOT_DIR, stdio: 'inherit' }
    );
    process.exit(cr.status ?? 1);
  }
} else {
  console.log(`\nTip: Run \`npm run release -- --all --publish\` (with \`gh auth login\`) or upload \`dist-bin/*\` to GitHub Releases (${tag}).`);
}
