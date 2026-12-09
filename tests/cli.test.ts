import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const CLI_PATH = resolve(process.cwd(), 'src/cli.ts');

function runSdd(
  root: string,
  args: string[]
): { status: number; stdout: string; json: Record<string, unknown> } {
  const res = spawnSync(
    process.execPath,
    ['--experimental-strip-types', CLI_PATH, ...args, '--root', root, '--json'],
    { encoding: 'utf8' }
  );
  const stdout = (res.stdout ?? '').trim();
  const lastLine = stdout.split('\n').pop() ?? '{}';
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(lastLine) as Record<string, unknown>;
  } catch {
    json = { raw: stdout };
  }
  return { status: res.status ?? 1, stdout, json };
}

describe('P1-T05: CLI subprocess E2E workflow & Git scope radar', () => {
  it('does not approve a stage before opening its confirmation gate', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-cli-gate-'));
    try {
      runSdd(root, ['start', 'Export Users']);
      const early = runSdd(root, ['advance', '--approve']);
      assert.equal(early.status, 2);
      assert.equal(early.json.toStage, 'explore_clarify');
      assert.equal(early.json.approvalStatus, 'working');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('persists the artifact language without rewriting existing Markdown', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-cli-lang-'));
    try {
      assert.equal(runSdd(root, ['init', '--lang', 'fr']).status, 1);
      assert.equal(runSdd(root, ['init']).status, 0);
      const start = runSdd(root, ['start', '导出用户', '--id', 'zh-export']);
      assert.equal(start.json.artifactLanguage, 'zh-CN');
      const change = join(root, '.sdd', 'changes', 'zh-export');
      const req = join(change, '01-explore-and-req.md');
      const original = readFileSync(req, 'utf8');
      assert.match(original, /^# 01\. 探索与需求:/);
      assert.match(readFileSync(join(change, 'context-digest.md'), 'utf8'), /^# 上下文摘要:/);
      runSdd(root, ['advance']);
      runSdd(root, ['advance', '--approve']);
      assert.match(readFileSync(join(change, '02-design.md'), 'utf8'), /^# 02\. 技术设计:/);

      assert.equal(runSdd(root, ['init', '--lang', 'en']).status, 0);
      assert.equal(readFileSync(req, 'utf8'), original);
      const next = runSdd(root, ['start', 'Export Users', '--id', 'en-export']);
      assert.equal(next.json.artifactLanguage, 'en');
      const english = readFileSync(join(root, '.sdd', 'changes', 'en-export', '01-explore-and-req.md'), 'utf8');
      assert.match(english, /^# 01\. Explore & Requirements:/);
      assert.doesNotMatch(english, /\p{Script=Han}/u);

      const configPath = join(root, '.sdd', 'config.json');
      const config = JSON.parse(readFileSync(configPath, 'utf8'));
      delete config.artifactLanguage;
      writeFileSync(configPath, JSON.stringify(config));
      assert.equal(runSdd(root, ['next']).json.artifactLanguage, 'en');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('drives a complete Standard Track workflow via CLI subprocesses including Git scope warning and --back-to', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-cli-e2e-'));
    try {
      // Initialize a real temporary git repo so git status --porcelain works end-to-end
      execSync('git init', { cwd: root, stdio: 'ignore' });

      // 1. sdd init
      const initRes = runSdd(root, ['init', '--project', 'e2e-app', '--track', 'standard']);
      assert.equal(initRes.status, 0);
      assert.equal(initRes.json.ok, true);
      assert.equal(initRes.json.code, 'INITIALIZED');

      // 2. sdd start
      const startRes = runSdd(root, ['start', 'Export Users', '--id', 'feat-export']);
      assert.equal(startRes.status, 0);
      assert.equal(startRes.json.changeId, 'feat-export');
      assert.equal(startRes.json.stage, 'explore_clarify');

      // 3. sdd note
      const noteRes = runSdd(root, [
        'note',
        '--decision',
        'Use streaming CSV writer',
        '--dead-end',
        'Do not buffer all rows in memory',
      ]);
      assert.equal(noteRes.status, 0);
      assert.equal((noteRes.json.recorded as Record<string, unknown>).deadEnd, true);
      // 4. sdd advance (without --approve -> exit 2 waiting_human_approval)
      const wait1 = runSdd(root, ['advance']);
      assert.equal(wait1.status, 2);
      assert.equal(wait1.json.approvalStatus, 'waiting_human_approval');

      // 5. sdd advance --approve -> design -> decompose
      const toDesign = runSdd(root, ['advance', '--approve']);
      assert.equal(toDesign.status, 0);
      assert.equal(toDesign.json.toStage, 'design');

      runSdd(root, ['advance']);
      const toDecompose = runSdd(root, ['advance', '--approve']);
      assert.equal(toDecompose.status, 0);
      assert.equal(toDecompose.json.toStage, 'decompose');

      // 6. Create task card T01 in tasks/
      const taskFile = join(root, '.sdd', 'changes', 'feat-export', 'tasks', 'T01-export.md');
      writeFileSync(
        taskFile,
        `---
id: T01
phase: 1
title: Export Service
dependsOn: []
writeScope:
  - src/export.ts
verifyCmd: node -e "process.exit(0)"
---
# Task T01 (Covers REQ-01, REQ-02)`,
        'utf8'
      );
      writeFileSync(join(root, '.sdd', 'changes', 'feat-export', '01-explore-and-req.md'),
        '# Requirements\n- **[REQ-01]**: Export users\n- **[REQ-02]**: Empty result\n', 'utf8');

      // 7. sdd check in decompose -> syncs T01 frontmatter
      const checkDecomp = runSdd(root, ['check']);
      assert.equal(checkDecomp.status, 0);
      assert.equal(checkDecomp.json.ok, true);

      // 8. Advance into implement (T01)
      runSdd(root, ['advance']);
      const toImpl = runSdd(root, ['advance', '--approve']);
      assert.equal(toImpl.status, 0);
      assert.equal(toImpl.json.toStage, 'implement');
      assert.equal(toImpl.json.activeTaskId, 'T01');

      // 9. Write an out-of-scope file in the git repo and verify `sdd check` catches it with exitCode 2
      writeFileSync(join(root, 'unrelated.ts'), 'export const bad = 1;\n', 'utf8');
      const scopeWarn = runSdd(root, ['check']);
      assert.equal(scopeWarn.status, 2);
      assert.deepEqual(scopeWarn.json.outOfScopeFiles, ['unrelated.ts']);

      // Remove out-of-scope file and create allowed file
      rmSync(join(root, 'unrelated.ts'));
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(join(root, 'src', 'export.ts'), 'export const ok = true;\n', 'utf8');

      const scopeClean = runSdd(root, ['check', '--run-verify']);
      assert.equal(scopeClean.status, 0);
      assert.equal(scopeClean.json.ok, true);

      // 10. Advance T01 through code -> test -> review -> verify -> archive -> archived
      runSdd(root, ['advance']); // code -> test
      runSdd(root, ['advance']); // test -> review
      const afterReview = runSdd(root, ['advance']); // review -> verify
      assert.equal(afterReview.json.toStage, 'verify');

      runSdd(root, ['advance']); // verify waiting_human_approval
      runSdd(root, ['advance', '--approve']); // verify -> archive
      const finalArch = runSdd(root, ['advance']); // archive -> archived
      assert.equal(finalArch.status, 0);
      assert.equal(finalArch.json.toStage, 'archived');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
