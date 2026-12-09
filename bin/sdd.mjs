#!/usr/bin/env node
/**
 * @file bin/sdd.mjs
 * @description 全局 / npx `sdd` 启动入口：
 *              优先直接 `import` 预编译的零依赖 `dist/cli/index.js`（无需子进程开销、无需 `--experimental-strip-types`、兼容 Node >=18/20 LTS！），
 *              仅在未编译的纯源码开发态安全回退至 `--experimental-strip-types src/cli.ts`。
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const distEntry = join(currentDir, '..', 'dist', 'cli', 'index.js');

if (existsSync(distEntry)) {
  const mod = await import(pathToFileURL(distEntry).href);
  await mod.runCli(process.argv.slice(2));
} else {
  const cliTsPath = join(currentDir, '..', 'src', 'cli.ts');
  const res = spawnSync(
    process.execPath,
    ['--experimental-strip-types', cliTsPath, ...process.argv.slice(2)],
    { stdio: 'inherit' }
  );
  process.exit(res.status ?? 1);
}
