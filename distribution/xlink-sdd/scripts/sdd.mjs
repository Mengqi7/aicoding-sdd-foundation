#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const [major, minor, patch] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && (minor < 16 || (minor === 16 && patch < 0)))) {
  console.error('NODE_VERSION_UNSUPPORTED: Node.js >=22.16.0 required.');
  process.exit(1);
}
const cli = join(dirname(fileURLToPath(import.meta.url)), 'runtime', 'src', 'cli.ts');
const res = spawnSync(process.execPath, ['--experimental-strip-types', cli, ...process.argv.slice(2)], {
  stdio: 'inherit', env: { ...process.env, SDD_SKIP_GLOBAL_SKILLS: '1' },
});
if (res.error) console.error(res.error.message);
process.exit(res.status ?? 1);
