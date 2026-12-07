import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const entry = resolve('src/cli.ts');
function cli(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath, ['--experimental-strip-types', entry, ...args, '--root', root, '--json'], { encoding: 'utf8' });
  return { status: result.status, body: JSON.parse(result.stdout) };
}

test('CLI init creates fixed layout and refuses to overwrite existing state', () => {
  const root = mkdtempSync(join(tmpdir(), 'sdd-cli-中文 '));
  try {
    const first = cli(root, 'init', '--project', 'self-test');
    assert.equal(first.status, 0);
    assert.equal(first.body.ok, true);
    const before = readFileSync(join(root, '.sdd', 'project.json'), 'utf8');
    const again = cli(root, 'init', '--project', 'other');
    assert.notEqual(again.status, 0);
    assert.equal(readFileSync(join(root, '.sdd', 'project.json'), 'utf8'), before);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('CLI unknown command returns invalid-input exit without success payload', () => {
  const root = mkdtempSync(join(tmpdir(), 'sdd-cli-'));
  try {
    const result = cli(root, 'unknown-command');
    assert.equal(result.status, 2);
    assert.equal(result.body.ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
