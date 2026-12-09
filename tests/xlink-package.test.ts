import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('self-contained xLink bundle runs without writing any global skills', () => {
  // Would fail if launcher were absent, runtime omitted, or init installed global skills.
  const root = mkdtempSync(join(tmpdir(), 'sdd-xlink-'));
  try {
    const out = join(root, 'release');
    const pack = spawnSync(process.execPath, [resolve('scripts/package-xlink.mjs'), '--out', out], { encoding: 'utf8' });
    assert.equal(pack.status, 0, pack.stderr);
    const skill = join(out, 'xlink-sdd');
    const home = join(root, 'home'); mkdirSync(home);
    const consumer = join(root, '中文 consumer'); mkdirSync(consumer);
    const env = { ...process.env, HOME: home, USERPROFILE: home, HERMES_HOME: join(home, 'hermes') };
    const run = (...args: string[]) => spawnSync(process.execPath, [join(skill, 'scripts/sdd.mjs'), ...args], { cwd: consumer, env, encoding: 'utf8' });
    const init = run('init', '--json');
    assert.equal(init.status, 0, init.stderr);
    assert.deepEqual(readdirSync(home), []);
    assert.deepEqual(readdirSync(consumer), ['.sdd']);
    const start = run('start', '修复真实边界', '--id', 'smoke', '--json');
    assert.equal(start.status, 0, start.stderr);
    assert.ok(JSON.parse(start.stdout).activeSkillProtocol.includes('sdd-explore'));
    const checkpoint = run('advance', '--json');
    assert.equal(checkpoint.status, 2, checkpoint.stderr);
    assert.equal(JSON.parse(checkpoint.stdout).packet.approvalStatus, 'waiting_human_approval');
    assert.match(readFileSync(join(skill, 'SKILL.md'), 'utf8'), /activeSkillProtocol/);
    assert.equal(existsSync(join(skill, '.git')), false);
    assert.equal(existsSync(join(skill, '.codebuddy')), false);
    assert.equal(existsSync(join(skill, 'scripts/runtime/tests')), false);
    const retry = spawnSync(process.execPath, [resolve('scripts/package-xlink.mjs'), '--out', out], { encoding: 'utf8' });
    assert.notEqual(retry.status, 0, 'must not overwrite a release');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
