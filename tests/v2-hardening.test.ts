import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from '../src/cli.ts';
import { parseTaskFrontmatter, scanAndSyncTaskCards } from '../src/core/frontmatter.ts';
import { computeDesignContextSlice } from '../src/core/slicer.ts';
import { initWorkspace, startOrSwitchChange, getChangeDir, getDigestPath } from '../src/core/workspace.ts';
import { advanceWorkflow, computeActionPacket } from '../src/core/navigator.ts';
import { runSoftCheck } from '../src/core/checker.ts';

const CLI_PATH = resolve(process.cwd(), 'src/cli.ts');

function runSddCli(
  root: string,
  args: string[],
  extraEnv: Record<string, string> = {}
): { status: number; stdout: string; stderr: string; json: Record<string, unknown> } {
  const res = spawnSync(
    process.execPath,
    ['--experimental-strip-types', CLI_PATH, ...args, '--root', root, '--json'],
    { encoding: 'utf8', env: { ...process.env, ...extraEnv } }
  );
  const stdout = (res.stdout ?? '').trim();
  const lastLine = stdout.split('\n').pop() ?? '{}';
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(lastLine) as Record<string, unknown>;
  } catch {
    json = { raw: stdout };
  }
  return { status: res.status ?? 1, stdout, stderr: res.stderr ?? '', json };
}

describe('Phase 5 (v2.0): Core Harness Hardening, Snapshot Guard, Slicer, Test Scanner & Portable Launcher', () => {
  it('blocks path traversal changeIds and parses boolean/hyphenated CLI flags accurately', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-v2-sec-'));
    try {
      // 1. Path traversal via --id must fail with exit 1 and never create files outside .sdd/changes
      const bad = runSddCli(root, ['start', 'Attack', '--id', '../../outside-pwn']);
      assert.equal(bad.status, 1);
      assert.equal(bad.json.code, 'INVALID_CHANGE_ID');
      assert.equal(existsSync(join(root, '..', 'outside-pwn')), false);

      // 2. Boolean flag `--json` placed BEFORE positional title must not swallow title
      const parsed1 = parseArgs(['start', '--json', '修复登录接口']);
      assert.equal(parsed1.flags.json, true);
      assert.deepEqual(parsed1.positionals, ['修复登录接口']);

      // 3. Value flag whose value starts with `--` (e.g. Node flag in dead-end note) must not become boolean true
      const okStart = spawnSync(
        process.execPath,
        ['--experimental-strip-types', CLI_PATH, 'start', '--json', '登录模块', '--id', 'auth-fix', '--root', root],
        { encoding: 'utf8' }
      );
      assert.equal(okStart.status, 0);

      const noteRes = runSddCli(root, ['note', '--dead-end', '--experimental-loader 在 Node 24 已移除']);
      assert.equal(noteRes.status, 0);
      assert.match(readFileSync(getDigestPath(root, 'auth-fix'), 'utf8'), /--experimental-loader 在 Node 24 已移除/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('strips YAML inline # comments safely without corrupting quoted hashes, ignores tasks/README.md, and sorts by numeric task ID', () => {
    const fm = parseTaskFrontmatter(`---
id: T02 # card id comment
phase: 1
title: "Support C# & Issue #12" # keep hashes inside quotes!
dependsOn: [T01] # inline array comment
designSections: ["3.2", "4.1"]
writeScope: # multiline list with comment
  - src/csharp.ts # source file
  - tests/csharp.test.ts
verifyCmd: "node --test -t 'case #1'" # quoted hash in command
---
# T02`);
    assert.equal(fm.ok, true);
    assert.equal(fm.data?.title, 'Support C# & Issue #12');
    assert.equal(fm.data?.verifyCmd, "node --test -t 'case #1'");
    assert.deepEqual(fm.data?.designSections, ['3.2', '4.1']);
    assert.deepEqual(fm.data?.writeScope, ['src/csharp.ts', 'tests/csharp.test.ts']);

    const tempChange = mkdtempSync(join(tmpdir(), 'sdd-v2-dag-'));
    try {
      mkdirSync(join(tempChange, 'tasks'), { recursive: true });
      writeFileSync(join(tempChange, 'tasks', 'README.md'), '# Notes about tasks\n');
      // Filename `a-T02.md` sorts alphabetically BEFORE `z-T01.md`, but numeric ID sort must put T01 first!
      writeFileSync(
        join(tempChange, 'tasks', 'a-T02.md'),
        '---\nid: T02\nphase: 1\ntitle: Api\ndependsOn: [T01]\nwriteScope: [src/api.ts]\nverifyCmd: npm test\n---\n'
      );
      writeFileSync(
        join(tempChange, 'tasks', 'z-T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Base\ndependsOn: []\nwriteScope: [src/base.ts]\nverifyCmd: npm test\n---\n'
      );
      const synced = scanAndSyncTaskCards(tempChange, []);
      assert.equal(synced.errors.length, 0);
      assert.deepEqual(synced.tasks.map((t) => t.id), ['T01', 'T02']);
    } finally {
      rmSync(tempChange, { recursive: true, force: true });
    }
  });

  it('locks completed task card file sha256 snapshots and intercepts unauthorized tampering by later cards (and supports --force --reason)', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-v2-snap-'));
    try {
      execSync('git init', { cwd: root, stdio: 'ignore' });
      initWorkspace(root);
      startOrSwitchChange(root, { title: 'Snapshot Isolation', changeId: 'snap-guard' });
      advanceWorkflow(root, { skipTo: 'decompose' });

      const changeDir = getChangeDir(root, 'snap-guard');
      writeFileSync(join(changeDir, '01-explore-and-req.md'), '- **[REQ-01]**: Auth\n- **[REQ-02]**: Profile\n');
      writeFileSync(
        join(changeDir, 'tasks', 'T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Auth Core\nwriteScope: [src/auth.ts]\nverifyCmd: node -e "process.exit(0)"\n---\nCovers: REQ-01\n'
      );
      writeFileSync(
        join(changeDir, 'tasks', 'T02.md'),
        '---\nid: T02\nphase: 1\ntitle: Profile UI\ndependsOn: [T01]\nwriteScope: [src/profile.ts]\nverifyCmd: node -e "process.exit(0)"\n---\nCovers: REQ-02\n'
      );

      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true }); // enters implement (T01)

      // T01 creates src/auth.ts without committing to git, then finishes code -> test -> review -> done
      mkdirSync(join(root, 'src'), { recursive: true });
      writeFileSync(join(root, 'src', 'auth.ts'), 'export const checkAuth = () => true;\n', 'utf8');
      advanceWorkflow(root); // code -> test
      advanceWorkflow(root, { runVerify: true }); // test -> review (records verifiedAt!)
      const doneT01 = advanceWorkflow(root); // review -> done (locks src/auth.ts sha256!)
      assert.equal(doneT01.exitCode, 0);
      assert.equal(doneT01.activeTaskId, 'T02');

      // Now in T02: src/auth.ts is still uncommitted in git status, but UNCHANGED -> check must be 0!
      writeFileSync(join(root, 'src', 'profile.ts'), 'export const profile = 1;\n', 'utf8');
      assert.equal(runSoftCheck(root).exitCode, 0);

      // Now T02 secretly tampers with T01's locked src/auth.ts!
      writeFileSync(join(root, 'src', 'auth.ts'), 'export const checkAuth = () => false; // hacked!\n', 'utf8');
      const tamperCheck = runSoftCheck(root);
      assert.equal(tamperCheck.exitCode, 2);
      assert.deepEqual(tamperCheck.report.outOfScopeFiles, ['src/auth.ts']);
      assert.match(tamperCheck.report.issues[0].message, /T01/);

      // Advancing T02 to review and trying to finish T02 MUST be blocked by the review gate!
      advanceWorkflow(root); // T02 code -> test
      advanceWorkflow(root); // T02 test -> review
      const blockedReview = advanceWorkflow(root);
      assert.equal(blockedReview.exitCode, 2);
      assert.equal(blockedReview.toStage, 'implement');

      // Force without reason must also be rejected
      assert.equal(advanceWorkflow(root, { force: true }).exitCode, 2);

      // Force WITH reason records audit trail in context-digest.md and allows progression
      const forcedReview = advanceWorkflow(root, {
        force: true,
        reason: 'Emergency hotfix approved by tech lead',
      });
      assert.equal(forcedReview.exitCode, 0);
      assert.equal(forcedReview.toStage, 'verify');
      assert.match(readFileSync(getDigestPath(root, 'snap-guard'), 'utf8'), /Force Override @ T02\/review/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('catches .only, .skip, empty test bodies, and zero assertions without false-flagging string literals or pagination .skip(10)', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-v2-testscan-'));
    try {
      execSync('git init', { cwd: root, stdio: 'ignore' });
      initWorkspace(root);
      startOrSwitchChange(root, { title: 'Test Scanner', changeId: 'scanner' });
      advanceWorkflow(root, { skipTo: 'decompose' });
      const changeDir = getChangeDir(root, 'scanner');
      writeFileSync(join(changeDir, '01-explore-and-req.md'), '- **[REQ-01]**: Test check\n');
      writeFileSync(
        join(changeDir, 'tasks', 'T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Core\nwriteScope: [src/q.ts, tests/q.test.ts]\nverifyCmd: node -e "process.exit(0)"\n---\nCovers: REQ-01\n'
      );
      advanceWorkflow(root);
      advanceWorkflow(root, { approve: true });
      advanceWorkflow(root); // T01 code -> test

      mkdirSync(join(root, 'src'), { recursive: true });
      mkdirSync(join(root, 'tests'), { recursive: true });
      writeFileSync(join(root, 'src', 'q.ts'), 'export const paginate = (q: { skip: (n: number) => number }) => q.skip(10);\n');

      // 1. String literal '.skip', comment it.only, and query.skip(10) with real assert -> MUST PASS (exit 0)
      writeFileSync(
        join(root, 'tests', 'q.test.ts'),
        `import assert from 'node:assert/strict';
// it.only('commented out should be ignored', () => {})
const banned = ['.skip', 'it.only('];
const rows = { skip: (n: number) => n };
it('paginates cleanly', () => {
  assert.equal(rows.skip(10), 10);
  assert.equal(banned.length, 2);
});\n`
      );
      assert.equal(runSoftCheck(root).exitCode, 0);

      // 2. Focused test `it.only` and empty test `it('x', () => {})` -> MUST FAIL (level: 'error') and block review!
      writeFileSync(
        join(root, 'tests', 'q.test.ts'),
        `it.only('focused leak', () => {});\n`
      );
      const fakeCheck = runSoftCheck(root);
      assert.equal(fakeCheck.exitCode, 2);
      const fakeIssues = fakeCheck.report.issues.filter((i) => i.code === 'FAKE_OR_SKIPPED_TEST');
      assert.ok(fakeIssues.length >= 2);
      assert.ok(fakeIssues.some((i) => i.level === 'error'));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('slices >8KB design docs safely by pinning §1 global invariants, adding omitted line-maps, and failing open on unmatched refs', () => {
    const filler = Array.from({ length: 140 }, (_, idx) => `- Detailed spec line ${idx + 1} with contract text padding.`).join('\n');
    const bigDesign = `# 02. 技术设计: 大型权限系统

## 1. 架构选型与全局红线
- 控制器严禁直接查询数据库；所有写操作必须在事务内复核权限。

## 2. 模块变更计划
${filler}

## 3. 数据模型与约束
### 3.1 SQLite 表结构
${filler}
### 3.2 共享 DTO 定义
export interface RoleDto { id: string; name: string; }

## 4. 接口契约与错误码
- POST /api/v1/roles -> 201 RoleDto

## 5. 界面与交互设计
- 双栏角色授权台账页面。
`;

    const cardMd = `# 任务 T07: 角色接口
## 2. 读取范围与契约引用
- 文件及章节：设计 §3.2、§4；跳过前端部分。
## 3. 实施步骤
1. 实现接口。`;

    const sliced = computeDesignContextSlice(bigDesign, '.sdd/changes/demo/02-design.md', cardMd);
    assert.equal(sliced.sliced, true);
    assert.ok(sliced.sliceText?.includes('## 1. 架构选型与全局红线'), 'Must always pin §1 global invariants');
    assert.ok(sliced.sliceText?.includes('### 3.2 共享 DTO 定义'), 'Must include requested §3.2');
    assert.ok(sliced.sliceText?.includes('## 4. 接口契约与错误码'), 'Must include requested §4');
    assert.ok(!sliced.sliceText?.includes('### 3.1 SQLite 表结构\n- Detailed'), 'Must omit unrequested §3.1 body');
    assert.ok(sliced.selectors.some((s) => s.includes('未展开章节路标') && s.includes('3.1')), 'Must provide omitted line-map');

    // Unmatched ref token -> must Fail-Open (sliced: false) rather than returning an empty slice!
    const unmatched = computeDesignContextSlice(
      bigDesign,
      '.sdd/changes/demo/02-design.md',
      '## 2. 读取范围\n- 设计 §99.9\n'
    );
    assert.equal(unmatched.sliced, false);
  });

  it('rolls Handoff notes to max 5 entries without losing Decisions/Dead-ends, generates stateless sdd handoff, and writes a portable launcher', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-v2-handoff-'));
    try {
      execSync('git init', { cwd: root, stdio: 'ignore' });
      runSddCli(root, ['init', '--portable-launcher']);
      runSddCli(root, ['start', '跨会话接力测试', '--id', 'handoff-demo', '--track', 'fast']);

      // Verify .sdd/bin/sdd.mjs contains ZERO hardcoded Windows drive paths or plugin checkout paths
      const launcherPath = join(root, '.sdd', 'bin', 'sdd.mjs');
      const launcherContent = readFileSync(launcherPath, 'utf8');
      assert.doesNotMatch(launcherContent, /[A-Za-z]:[\\/]/);
      assert.doesNotMatch(launcherContent, /new_workspace/);

      // Verify portable launcher actually runs via SDD_CLI_ENTRY without shell: true
      const viaLauncher = spawnSync(
        process.execPath,
        [launcherPath, 'next', '--json'],
        { cwd: root, encoding: 'utf8', env: { ...process.env, SDD_CLI_ENTRY: CLI_PATH } }
      );
      assert.equal(viaLauncher.status, 0);
      assert.equal(JSON.parse(viaLauncher.stdout).changeId, 'handoff-demo');

      // Record 1 decision, 1 dead-end, and 7 handoff notes -> Decisions & Dead-ends stay, Handoff keeps latest 5!
      runSddCli(root, ['note', '--decision', 'Keep D1 forever', '--dead-end', 'Keep X1 forever']);
      for (let i = 1; i <= 7; i++) {
        runSddCli(root, ['note', '--handoff', `Rolling note #${i}`]);
      }
      const digest = readFileSync(getDigestPath(root, 'handoff-demo'), 'utf8');
      assert.match(digest, /Keep D1 forever/);
      assert.match(digest, /Keep X1 forever/);
      assert.doesNotMatch(digest, /Rolling note #1\b/);
      assert.doesNotMatch(digest, /Rolling note #2\b/);
      assert.match(digest, /Rolling note #3\b/);
      assert.match(digest, /Rolling note #7\b/);

      // Run `sdd handoff` and verify stateless output capsule
      const handoffRes = runSddCli(root, ['handoff', '--note', 'Switching window now']);
      assert.equal(handoffRes.status, 0);
      assert.equal(handoffRes.json.command, 'handoff');
      assert.match(String(handoffRes.json.capsule), /SDD Session Handoff Capsule/);
      assert.match(String(handoffRes.json.capsule), /Switching window now/);
      assert.equal(existsSync(join(getChangeDir(root, 'handoff-demo'), 'handoff.md')), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
