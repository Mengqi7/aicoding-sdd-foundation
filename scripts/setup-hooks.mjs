#!/usr/bin/env node
/**
 * @file scripts/setup-hooks.mjs
 * @description 自动激活仓库级 `.githooks`（`core.hooksPath = .githooks`），
 *              确保开发者无论使用命令行 `git commit` 还是 IDE 图形界面点“提交并推送”，
 *              都会在提交瞬间自动打包最新 `src/generated/assets.ts` 与 `dist/` 一并入库。
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const gitDir = join(ROOT_DIR, '.git');
const hookFile = join(ROOT_DIR, '.githooks', 'pre-commit');

if (existsSync(gitDir) && existsSync(hookFile)) {
  try {
    chmodSync(hookFile, 0o755);
  } catch {
    // ignore on Windows
  }
  const res = spawnSync('git', ['config', 'core.hooksPath', '.githooks'], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: 'ignore',
  });
  if (res.status === 0 && process.argv.includes('--verbose')) {
    console.log('[SDD Hooks] Activated git core.hooksPath = .githooks');
  }
}
