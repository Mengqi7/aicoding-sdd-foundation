#!/usr/bin/env node
/**
 * @file src/cli.ts
 * @description 向后兼容入口壳：导出 `parseArgs` 并将命令执行转发至模块化 `src/cli/index.ts`。
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, type ParsedCliArgs } from './cli/args.ts';
import { runCli } from './cli/index.ts';

export { parseArgs, runCli, type ParsedCliArgs };

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  void runCli();
}
