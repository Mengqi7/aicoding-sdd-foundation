#!/usr/bin/env node
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const command = args[0] ?? 'help';
function option(name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}
const root = resolve(option('root') ?? process.cwd());
try {
  if (command === 'init') {
    const target = join(root, '.sdd', 'project.json');
    if (existsSync(target)) throw new Error('ALREADY_INITIALIZED');
    mkdirSync(join(root, '.sdd', 'changes'), { recursive: true });
    mkdirSync(join(root, '.sdd', 'policies'), { recursive: true });
    mkdirSync(join(root, '.sdd', 'local'), { recursive: true });
    writeFileSync(target, JSON.stringify({ schemaVersion: '4.2.0', name: option('project') ?? 'project', kind: 'cli' }, null, 2) + '\n', { flag: 'wx' });
    process.stdout.write(JSON.stringify({ ok: true, command, code: 'INITIALIZED', root }) + '\n');
  } else {
    process.stdout.write(JSON.stringify({ ok: false, command, code: 'INVALID_COMMAND' }) + '\n');
    process.exitCode = 2;
  }
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, command, code: error instanceof Error ? error.message : 'IO_ERROR' }) + '\n');
  process.exitCode = 3;
}

