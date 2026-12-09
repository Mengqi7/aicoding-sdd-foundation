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

describe('Phase 6 (v3.0): OpenSpec Parity & Beyond — Fluid UX, Living Specs Delta Merge, and 21+ Tool Adapters', () => {
  it('auto-detects existing project AI tools (omp, codebuddy, trae, gemini, windsurf alias) and generates native commands + update', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-v3-tools-'));
    try {
      // Simulate a project already using Oh My Pi (.omp) and CodeBuddy (.codebuddy)
      mkdirSync(join(root, '.omp'), { recursive: true });
      mkdirSync(join(root, '.codebuddy'), { recursive: true });

      const initAuto = runSdd(root, ['init']);
      assert.equal(initAuto.status, 0);
      const cfg = initAuto.json.config as { aiTools: string[] };
      assert.deepEqual(cfg.aiTools, ['oh-my-pi', 'codebuddy']);
      assert.equal(existsSync(join(root, '.omp', 'commands', 'sdd-propose.md')), true);
      assert.equal(existsSync(join(root, '.omp', 'skills', 'sdd-propose', 'SKILL.md')), true);
      assert.equal(existsSync(join(root, '.codebuddy', 'commands', 'sdd', 'propose.md')), true);

      // Explicitly configure Gemini (.toml), Continue (.prompt), Kiro (.prompt.md), and Windsurf alias (devin)
      const initMore = runSdd(root, ['init', '--tools', 'gemini,continue,kiro,windsurf']);
      assert.equal(initMore.status, 0);
      assert.equal(existsSync(join(root, '.gemini', 'commands', 'sdd', 'propose.toml')), true);
      assert.match(readFileSync(join(root, '.gemini', 'commands', 'sdd', 'propose.toml'), 'utf8'), /^description = /m);
      assert.equal(existsSync(join(root, '.continue', 'prompts', 'sdd-propose.prompt')), true);
      assert.equal(existsSync(join(root, '.kiro', 'prompts', 'sdd-propose.prompt.md')), true);
      assert.equal(existsSync(join(root, '.devin', 'workflows', 'sdd-propose.md')), true);

      // `sdd update` refreshes all configured tools cleanly
      const upd = runSdd(root, ['update']);
      assert.equal(upd.status, 0);
      assert.equal((upd.json.configuredTools as string[]).includes('gemini'), true);

      // `sdd doctor` reports healthy workspace and 21 supported tools
      const doc = runSdd(root, ['doctor']);
      assert.equal(doc.status, 0);
      assert.equal(doc.json.healthy, true);
      assert.ok((doc.json.supportedToolIds as string[]).length >= 21);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('runs fluid propose -> 1-approval -> sdd done --run-verify -> sdd archive with Living Specs ADDED/MODIFIED/REMOVED merge and custom rules injection', () => {
    const root = mkdtempSync(join(tmpdir(), 'sdd-v3-fluid-'));
    try {
      execSync('git init', { cwd: root, stdio: 'ignore' });
      runSdd(root, ['init']);

      // Inject custom project rules into .sdd/config.json (OpenSpec config.rules parity)
      const cfgPath = join(root, '.sdd', 'config.json');
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
      cfg.rules = {
        implement: ['所有密码散列必须使用 scrypt', '严禁在日志打印明文 Token'],
      };
      writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');

      // === Change 1: One-step `sdd propose` ===
      const prop1 = runSdd(root, ['propose', '新增用户认证与会话管理', '--id', 'add-auth', '--spec', 'auth']);
      assert.equal(prop1.status, 0);
      const change1Dir = join(root, '.sdd', 'changes', 'add-auth');
      assert.equal(existsSync(join(change1Dir, '01-explore-and-req.md')), true);
      assert.equal(existsSync(join(change1Dir, '02-design.md')), true);
      assert.equal(existsSync(join(change1Dir, '03-tasks.md')), true);
      assert.equal(existsSync(join(change1Dir, 'specs', 'auth', 'spec.md')), true);

      // Author requirements, delta spec, tasks index checkbox, and T01 card
      writeFileSync(join(change1Dir, '01-explore-and-req.md'), '# 01\n## 第 1 部分\n### 1.1\n无\n## 第 2 部分\n### 2.1\n已确认\n- **[REQ-01]**：登录会话\n');
      writeFileSync(
        join(change1Dir, 'specs', 'auth', 'spec.md'),
        `# 增量规格：auth

## 新增需求（ADDED Requirements）

### 需求：账号密码登录
系统应当校验有效账号并签发 HttpOnly Cookie。

#### 场景：正常登录
- **当** 提交有效用户名与密码
- **则** 返回 200 并建立会话

### 需求：记住我临时口令
系统支持 30 天免登录口令。
`
      );
      writeFileSync(join(change1Dir, '03-tasks.md'), '# 03\n- [ ] T01 实现认证服务\n');
      writeFileSync(
        join(change1Dir, 'tasks', 'T01-auth.md'),
        `---
id: T01
phase: 1
title: 实现认证服务
writeScope: [src/auth.ts, tests/auth.test.ts]
verifyCmd: node --test tests/auth.test.ts
---
Covers: REQ-01
`
      );

      // Finish proposal -> jumps straight to single unified plan review gate (exit 2)
      const finish1 = runSdd(root, ['propose', '--finish']);
      assert.equal(finish1.status, 2);
      assert.equal(finish1.json.toStage, 'decompose');
      assert.equal(finish1.json.approvalStatus, 'waiting_human_approval');

      // Single human approval -> enters implement, and custom project rules are injected!
      const approved1 = runSdd(root, ['advance', '--approve']);
      assert.equal(approved1.status, 0);
      assert.equal(approved1.json.toStage, 'implement');
      const implPacket = approved1.json.packet as { activeSkillProtocol: string };
      assert.match(implPacket.activeSkillProtocol, /所有密码散列必须使用 scrypt/);

      // Implement code + real test, then finish card in ONE command via `sdd done --run-verify`!
      mkdirSync(join(root, 'src'), { recursive: true });
      mkdirSync(join(root, 'tests'), { recursive: true });
      writeFileSync(join(root, 'src', 'auth.ts'), 'export const login = (u: string) => u === "admin";\n');
      writeFileSync(
        join(root, 'tests', 'auth.test.ts'),
        `import { it } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { login } from '../src/auth.ts';\nit('logs in admin', () => { assert.equal(login('admin'), true); });\n`
      );

      const doneRes = runSdd(root, ['done', '--run-verify']);
      assert.equal(doneRes.status, 0);
      assert.equal(doneRes.json.toStage, 'verify');
      // Checkbox in 03-tasks.md was automatically checked off!
      assert.match(readFileSync(join(change1Dir, '03-tasks.md'), 'utf8'), /- \[x\] T01 实现认证服务/);

      // Archive Change 1 -> merges ADDED specs into `.sdd/specs/auth/spec.md` and moves folder to `.sdd/changes/archive/YYYY-MM-DD-add-auth`!
      const arch1 = runSdd(root, ['archive']);
      assert.equal(arch1.status, 0);
      assert.equal(existsSync(change1Dir), false, 'Active change folder moved out of changes/');
      assert.equal(existsSync(join(root, String(arch1.json.archiveRelPath), '03-tasks.md')), true);
      assert.equal(existsSync(join(root, '.sdd', 'specs', 'auth', 'spec.md')), true);

      // `sdd list --specs` shows the newly built living spec with 2 requirements!
      const listSpecs1 = runSdd(root, ['list', '--specs']);
      assert.equal(listSpecs1.status, 0);
      assert.equal((listSpecs1.json.specs as Array<{ requirementCount: number }>)[0].requirementCount, 2);

      // === Change 2: Start follow-up change; verify AI automatically sees Living Specs & merges MODIFIED + REMOVED deltas! ===
      const prop2 = runSdd(root, ['propose', '收紧会话安全策略', '--id', 'tighten-auth', '--spec', 'auth']);
      assert.equal(prop2.status, 0);
      assert.deepEqual(prop2.json.livingSpecs, ['.sdd/specs/auth/spec.md']);

      const change2Dir = join(root, '.sdd', 'changes', 'tighten-auth');
      writeFileSync(
        join(change2Dir, 'specs', 'auth', 'spec.md'),
        `# 增量规格：auth

## 修改需求（MODIFIED Requirements）

### 需求：账号密码登录
系统应当校验有效账号、轮换会话标识并签发 SameSite=Strict Cookie。

## 移除需求（REMOVED Requirements）
- 需求：记住我临时口令
`
      );

      const sync2 = runSdd(root, ['sync']);
      assert.equal(sync2.status, 0);
      const showSpec = runSdd(root, ['show', 'auth']);
      assert.equal(showSpec.status, 0);
      assert.match(String(showSpec.json.content), /SameSite=Strict/);
      assert.doesNotMatch(String(showSpec.json.content), /记住我临时口令/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
