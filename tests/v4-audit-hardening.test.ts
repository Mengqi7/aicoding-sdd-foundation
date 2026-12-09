import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from '../src/cli/args.ts';
import { scanLexicalCode } from '../src/core/testGuard.ts';
import { recallScopeMatchedDeadEnds } from '../src/core/memory.ts';

const DIST_CLI = resolve(process.cwd(), 'dist', 'cli', 'index.js');

function runDistSdd(
  cwd: string,
  args: string[],
  extraEnv?: Record<string, string>
): { status: number; stdout: string; stderr: string; json: Record<string, unknown> } {
  const res = spawnSync(process.execPath, [DIST_CLI, ...args, '--json'], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SDD_SKIP_GLOBAL_SKILLS: '1', ...extraEnv },
  });
  const stdout = (res.stdout ?? '').trim();
  const json = stdout ? (JSON.parse(stdout) as Record<string, unknown>) : {};
  return { status: res.status ?? 1, stdout, stderr: (res.stderr ?? '').trim(), json };
}

describe('v4.0 Post-Review Architecture & QA Hardening Regression Suite (All 12 Audit Fixes)', () => {
  it('Audit #1 & #4 & #5: prevents flag swallowing (--handoff --json), preserves Continue .prompt & Gemini .toml & Cursor uninstall cleanly, and allows nested .sdd/bin/sdd.mjs inside verifyCmd', () => {
    // 1. Flag swallowing guard
    const p1 = parseArgs(['status', '--handoff', '--json']);
    assert.equal(p1.flags.handoff, true);
    assert.equal(p1.flags.json, true);

    const p2 = parseArgs(['propose', '--id', '--json']);
    assert.equal(p2.flags.id, true);
    assert.equal(p2.flags.json, true);

    const root = mkdtempSync(join(tmpdir(), 'sdd-audit-install-'));
    try {
      // 2. Continue `.prompt` headerless YAML preamble + Gemini `.toml` blank line + Cursor `.mdc` stub uninstall
      const initRes = runDistSdd(root, ['init', '--tools', 'continue,gemini,cursor,agents']);
      assert.equal(initRes.status, 0);

      const continuePrompt = readFileSync(
        join(root, '.continue', 'prompts', 'sdd-propose.prompt'),
        'utf8'
      );
      // Byte 0 MUST still be `name: sdd-propose` (never broken by `<!--` on line 1!)
      assert.match(continuePrompt, /^name:\s*sdd-propose\n/);
      assert.match(continuePrompt, /\nsdd-content-sha256:\s*"[0-9a-f]{16}"\n---\n/);

      // Repeated `sdd update` must treat untouched Continue & Gemini files as unchanged (0 false user_modified!)
      const updRes = runDistSdd(root, ['update']);
      assert.equal(updRes.status, 0);
      assert.deepEqual(updRes.json.keptUserModifiedFiles, []);

      // `sdd init --uninstall` WITHOUT passing `--tools` must remember configured tools (`agents`, `cursor`, etc.)
      // AND delete empty `.cursor/rules/sdd.mdc` stub completely!
      const uninst = runDistSdd(root, ['init', '--uninstall']);
      assert.equal(uninst.status, 0);
      assert.equal(uninst.json.createdNew, false);
      assert.equal(existsSync(join(root, '.cursor', 'rules', 'sdd.mdc')), false);
      assert.equal(existsSync(join(root, '.agents', 'skills', 'sdd-propose', 'SKILL.md')), false);

      // 3. Portable launcher `SDD_LAUNCHER_STACK` allows child `verifyCmd` to invoke `.sdd/bin/sdd.mjs` without false recursion abort!
      // Empty parent directories (`.cursor/rules`, `.cursor`, `.agents/skills`, `.agents`) MUST also be cleanly pruned!
      assert.equal(existsSync(join(root, '.cursor')), false);
      assert.equal(existsSync(join(root, '.agents')), false);
      runDistSdd(root, ['init', '--portable-launcher']);
      const launcher = join(root, '.sdd', 'bin', 'sdd.mjs');
      const childRun = spawnSync(
        process.execPath,
        [launcher, 'version', '--json'],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            ...process.env,
            SDD_CLI_ENTRY: DIST_CLI,
            SDD_LAUNCHER_STACK: '/some/other/project/.sdd/bin/sdd.mjs',
          },
        }
      );
      assert.equal(childRun.status, 0, childRun.stderr);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('Audit #7 & #8 & #9: anchors uninitialized Git subdirectory commands to Git root, catches SDD_CHANGE typos, keeps fluid propose->status coherent, skips untouched delta templates on archive, and supports post-archive sdd check --ci', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-audit-flow-'));
    try {
      execSync('git init -b main', { cwd: root, stdio: 'ignore' });
      execSync('git config user.email "qa@example.com" && git config user.name "QA"', {
        cwd: root,
        stdio: 'ignore',
      });
      writeFileSync(join(root, 'README.md'), '# Monorepo Root\n');
      execSync('git add . && git commit -m "init"', { cwd: root, stdio: 'ignore' });

      // 1. Running `sdd propose` inside uninitialized subdirectory `packages/api/src` MUST initialize `.sdd/` at Git root `root`, NOT inside `packages/api/src`!
      const subDir = join(root, 'packages', 'api', 'src');
      mkdirSync(subDir, { recursive: true });

      execSync('git checkout -b feat/refactor-cache', { cwd: root, stdio: 'ignore' });
      const prop = runDistSdd(subDir, ['propose', 'Internal Cache Refactor', '--id', 'refactor-cache']);
      assert.equal(prop.status, 0);
      assert.equal(existsSync(join(root, '.sdd', 'config.json')), true);
      assert.equal(existsSync(join(subDir, '.sdd')), false);

      // 2. Running `sdd status` right after `sdd propose` (before `--finish`) MUST stay in fluid proposal mode (NOT revert to waterfall `sdd advance`!)
      const midStatus = runDistSdd(subDir, ['status']);
      assert.equal(midStatus.status, 0);
      assert.match(String(midStatus.json.instruction), /sdd propose --finish/);
      // `sdd instructions apply` before `implement` MUST report `state: 'blocked'`
      const blockedApply = runDistSdd(subDir, ['instructions', 'apply']);
      assert.equal(blockedApply.status, 2);
      assert.equal(blockedApply.json.state, 'blocked');

      // 3. `SDD_CHANGE=nonexistent` MUST fail with `CHANGE_NOT_FOUND` instead of silently falling back to `refactor-cache`!
      const typoEnv = runDistSdd(root, ['status'], { SDD_CHANGE: 'typo-nonexistent' });
      assert.equal(typoEnv.status, 1);
      assert.equal(typoEnv.json.code, 'CHANGE_NOT_FOUND');

      // 4. Complete internal refactor WITHOUT editing the optional delta spec template -> `sdd archive` MUST NOT pollute `.sdd/specs/` with `<简明需求名称>`!
      const chDir = join(root, '.sdd', 'changes', 'refactor-cache');
      writeFileSync(
        join(chDir, '01-explore-and-req.md'),
        '# 01\n## 第 1 部分\n### 1.1\nok\n## 第 2 部分\n### 2.1\nok\n- **[REQ-01]**：内部缓存清理\n'
      );
      writeFileSync(
        join(chDir, 'tasks', 'T01.md'),
        '---\nid: T01\nphase: 1\ntitle: Cache\nwriteScope: [packages/api/src/cache.ts]\nverifyCmd: node -e "process.exit(0)"\n---\nCovers: REQ-01\n'
      );
      assert.equal(runDistSdd(root, ['propose', '--finish']).status, 2);
      assert.equal(runDistSdd(root, ['advance', '--approve']).status, 0);

      // Stage a junk file via `git add`, then `revert-card` -> must both delete file AND unstage from Git index!
      writeFileSync(join(subDir, 'cache.ts'), 'export const bad = 1;\n');
      execSync('git add packages/api/src/cache.ts', { cwd: root, stdio: 'ignore' });
      assert.equal(runDistSdd(root, ['revert-card', '--note', 'bad cache design']).status, 0);
      assert.equal(existsSync(join(subDir, 'cache.ts')), false);
      const stagedAfterRevert = execSync('git diff --cached --name-only', {
        cwd: root,
        encoding: 'utf8',
      }).trim();
      assert.equal(stagedAfterRevert, '');

      // Now write real implementation, complete card, archive change, commit PR, and run `sdd check --ci --base main` AFTER archive!
      mkdirSync(subDir, { recursive: true });
      writeFileSync(join(subDir, 'cache.ts'), 'export const cache = new Map();\n');
      assert.equal(runDistSdd(root, ['done', '--run-verify']).status, 0);
      const arch = runDistSdd(root, ['archive']);
      assert.equal(arch.status, 0);
      // Untouched template must NOT have created `.sdd/specs/refactor-cache/spec.md`!
      assert.equal(existsSync(join(root, '.sdd', 'specs', 'refactor-cache', 'spec.md')), false);

      execSync('git add -A && git commit -m "feat: cache refactor archived"', {
        cwd: root,
        stdio: 'ignore',
      });
      const ciAfterArchive = runDistSdd(root, ['check', '--ci', '--base', 'main', '--skip-tests']);
      assert.equal(ciAfterArchive.status, 0, JSON.stringify(ciAfterArchive.json));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('Audit #10 & #11 & #12: ignores prose slashes (Given/When/Then, CI/CD, URLs) in dead-ends, preserves chained division in testGuard lexer, and blocks symlink/path escapes in --ref', () => {
    // 1. Chained division `const x = a / b / c; const s = "don't";` must NOT misparse `/ b /` as a regex literal!
    const lexed = scanLexicalCode(
      `const ratio = total / count / 2;\nconst msg = "don't touch";\nit.only('leak', () => {});\n`,
      '.ts',
      { preserveStrings: false }
    );
    assert.match(lexed, /it\.only\(/);

    // 2. Unscoped current dead-end mentioning `Given/When/Then`, `CI/CD`, and `https://example.com/a/b` MUST still be recalled!
    const root = mkdtempSync(join(tmpdir(), 'sdd-audit-mem-'));
    try {
      runDistSdd(root, ['init']);
      runDistSdd(root, ['start', 'Memory Prose Check', '--id', 'mem-check']);
      const digestPath = join(root, '.sdd', 'changes', 'mem-check', 'context-digest.md');
      writeFileSync(
        digestPath,
        `# 上下文摘要\n## 1. 关键决策\n- ok\n## 2. 已排除的死路\n- Legacy unscoped note mentioning Given/When/Then, CI/CD, and https://github.com/org/repo\n## 3. 交接备注\n- ok\n`,
        'utf8'
      );

      const recalled = recallScopeMatchedDeadEnds(root, 'mem-check', ['src/auth/login.ts']);
      assert.equal(recalled.length, 1);
      assert.match(recalled[0], /Given\/When\/Then/);

      // 3. Path traversal via `sdd show ../../outside --ref ext` MUST fail with SPEC_PATH_ESCAPE!
      const extDir = join(root, '..', `ext-${Date.now()}`);
      mkdirSync(join(extDir, '.sdd', 'specs', 'safe'), { recursive: true });
      writeFileSync(join(extDir, '.sdd', 'specs', 'safe', 'spec.md'), '# safe\n## Purpose\nSafe.\n');
      const cfgPath = join(root, '.sdd', 'config.json');
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
      cfg.references = [{ id: 'ext', path: extDir }];
      writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');

      const escapeAttempt = runDistSdd(root, ['show', '../../outside', '--ref', 'ext']);
      assert.equal(escapeAttempt.status, 1);
      assert.equal(escapeAttempt.json.code, 'SPEC_PATH_ESCAPE');

      // Symlink escape inside referenced spec dir (when OS allows creating file symlink)
      const secretFile = join(root, 'secret.txt');
      writeFileSync(secretFile, 'TOP_SECRET_TOKEN');
      const evilDomainDir = join(extDir, '.sdd', 'specs', 'evil');
      mkdirSync(evilDomainDir, { recursive: true });
      let createdSymlink = false;
      try {
        symlinkSync(secretFile, join(evilDomainDir, 'spec.md'));
        createdSymlink = true;
      } catch {
        // Standard Windows non-admin disables symlink creation (already safe by OS policy)
      }
      if (createdSymlink) {
        const symAttempt = runDistSdd(root, ['show', 'evil', '--ref', 'ext']);
        assert.equal(symAttempt.status, 1);
        assert.equal(symAttempt.json.code, 'SPEC_SYMLINK_ESCAPE');
      }
      rmSync(extDir, { recursive: true, force: true });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
