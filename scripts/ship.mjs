#!/usr/bin/env node
/**
 * @file scripts/ship.mjs
 * @description 纯净源码一键质检、提交并推送脚本（`npm run ship`）：
 *              1. 可选自动升级版本号（`--patch` | `--minor` | `--major` | `--version x.y.z`）；
 *              2. 同步 `src/generated/assets.ts` 并本地编译校验 `dist/`（`dist/` 被 `.gitignore` 忽略，绝不污染 Git 分支）；
 *              3. 运行全量回归单测门禁（有红灯立即中止推送）；
 *              4. 提交纯净源码并 `git push`（正式二进制/压缩包发布请用 `npm run release` 上传 GitHub Releases）；
 *              5. 若本机 `~/.sdd/install-manifest.json` 已安装全局 SDD，顺手同步本机全局引擎与所有已登记项目。
 *
 * 用法示例：
 *   npm run ship -- "feat: 优化 explore 提示词"
 *   npm run ship -- --patch "fix: 修复边界校验"
 *   npm run ship -- --all-remotes "chore: 同步 GitHub 与内网仓库"
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (res.status !== 0 && !opts.allowFail) {
    if (opts.capture && res.stderr) console.error(res.stderr.trim());
    process.exit(res.status ?? 1);
  }
  return res;
}

function bumpSemver(current, kind) {
  const m = current.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) throw new Error(`Invalid SemVer in package.json: ${current}`);
  let [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (kind === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (kind === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

const rawArgs = process.argv.slice(2);
let bumpKind = null;
let explicitVersion = null;
let skipTests = false;
let dryRun = false;
let allRemotes = false;
let remoteName = 'origin';
const messageParts = [];

for (let i = 0; i < rawArgs.length; i++) {
  const arg = rawArgs[i];
  if (arg === '--patch') bumpKind = 'patch';
  else if (arg === '--minor') bumpKind = 'minor';
  else if (arg === '--major') bumpKind = 'major';
  else if (arg === '--version' && rawArgs[i + 1]) explicitVersion = rawArgs[++i];
  else if (arg === '--skip-tests') skipTests = true;
  else if (arg === '--dry-run') dryRun = true;
  else if (arg === '--all-remotes') allRemotes = true;
  else if (arg === '--remote' && rawArgs[i + 1]) remoteName = rawArgs[++i];
  else messageParts.push(arg);
}

const pkgPath = join(ROOT_DIR, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
let nextVersion = pkg.version;

if (explicitVersion) {
  nextVersion = explicitVersion.replace(/^v/, '');
} else if (bumpKind) {
  nextVersion = bumpSemver(pkg.version, bumpKind);
}

if (nextVersion !== pkg.version && !dryRun) {
  pkg.version = nextVersion;
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
  console.log(`[SDD Ship] Bumped version: ${pkg.version} -> ${nextVersion}`);
}

console.log('[SDD Ship] Step 1/4: Building embedded assets & dist/ bundle...');
if (!dryRun) {
  run(process.execPath, [join(ROOT_DIR, 'scripts', 'build.mjs')]);
}

if (!skipTests) {
  console.log('[SDD Ship] Step 2/4: Running full verification suite...');
  if (!dryRun) {
    run(
      process.execPath,
      ['--experimental-strip-types', '--test', ...getTestFiles()],
      {}
    );
  }
} else {
  console.log('[SDD Ship] Step 2/4: Skipped tests (--skip-tests).');
}

function getTestFiles() {
  const listRes = spawnSync(
    process.execPath,
    [
      '-e',
      `const fs = require('fs');
       const t1 = fs.readdirSync('tests').filter(f => f.endsWith('.test.ts')).map(f => 'tests/' + f);
       const t2 = fs.existsSync('tests/governance') ? fs.readdirSync('tests/governance').filter(f => f.endsWith('.test.ts')).map(f => 'tests/governance/' + f) : [];
       process.stdout.write(JSON.stringify([...t1, ...t2]));`,
    ],
    { cwd: ROOT_DIR, encoding: 'utf8' }
  );
  return JSON.parse(listRes.stdout);
}

const commitMsg =
  messageParts.join(' ').trim() ||
  `chore(release): build & publish v${nextVersion}`;

const statusOut = run('git', ['status', '--porcelain'], { capture: true }).stdout.trim();
const branchOut = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { capture: true }).stdout.trim();

if (dryRun) {
  console.log(
    JSON.stringify({
      ok: true,
      dryRun: true,
      version: nextVersion,
      branch: branchOut,
      commitMessage: commitMsg,
      hasUncommittedChanges: Boolean(statusOut),
      remotes: allRemotes ? ['origin', 'codehub'] : [remoteName],
    })
  );
  process.exit(0);
}

console.log('[SDD Ship] Step 3/4: Staging clean source files and committing...');
if (statusOut) {
  run('git', ['add', '-A']);
  run('git', ['commit', '-m', commitMsg]);
} else {
  console.log('[SDD Ship] Working tree already clean; pushing existing commits.');
}

console.log('[SDD Ship] Step 4/4: Pushing to remote repository...');
if (allRemotes) {
  const remotes = run('git', ['remote'], { capture: true })
    .stdout.split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const r of remotes) {
    console.log(`  -> git push ${r} ${branchOut}`);
    run('git', ['push', r, branchOut]);
  }
} else {
  run('git', ['push', remoteName, branchOut]);
}

// 若开发者本机已通过 `sdd install` 安装了 `~/.sdd`，自动顺手热刷新本机引擎与已登记实验项目
const sddHome = process.env.SDD_HOME?.trim() || join(homedir(), '.sdd');
if (existsSync(join(sddHome, 'install-manifest.json'))) {
  console.log(`[SDD Ship] Refreshing local machine runtime (${sddHome}) & registered projects...`);
  run(process.execPath, [join(ROOT_DIR, 'dist', 'cli', 'index.js'), 'upgrade', '--from', ROOT_DIR], {
    allowFail: true,
  });
}

console.log(`[SDD Ship] Done! v${nextVersion} is packaged and live on ${allRemotes ? 'all remotes' : remoteName}/${branchOut}.`);
