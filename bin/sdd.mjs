#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const cliTsPath = join(currentDir, '..', 'src', 'cli.ts');

const res = spawnSync(
  process.execPath,
  ['--experimental-strip-types', cliTsPath, ...process.argv.slice(2)],
  { stdio: 'inherit' }
);
process.exit(res.status ?? 1);
