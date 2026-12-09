import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO_ROOT = process.cwd();
const DIST_CLI = resolve(REPO_ROOT, 'dist', 'cli', 'index.js');

function runSddWithEnv(
  cwd: string,
  args: string[],
  envOverrides: Record<string, string>
): { status: number; stdout: string; stderr: string; json: Record<string, unknown> } {
  const res = spawnSync(process.execPath, [DIST_CLI, ...args, '--json'], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      SDD_SKIP_GLOBAL_SKILLS: '1',
      ...envOverrides,
    },
  });
  const stdout = (res.stdout ?? '').trim();
  const json = stdout ? (JSON.parse(stdout) as Record<string, unknown>) : {};
  return { status: res.status ?? 1, stdout, stderr: (res.stderr ?? '').trim(), json };
}

describe('Standalone C-Drive Runtime Home (~/.sdd), Clean Project Init & Git Push Fleet Upgrade', () => {
  it('installs runtime into ~/.sdd/bin, initializes clean Python/Copilot projects with zero .mjs clutter, and upgrades all known projects in one command after git push', () => {
    const sandbox = mkdtempSync(join(tmpdir(), 'sdd-fleet-e2e-'));
    const mockGitRemote = join(sandbox, 'remote-sdd-repo');
    const mockCDriveHome = join(sandbox, 'c-users-dev-sdd');
    const pythonProject = join(sandbox, 'Agent_Search_Algorithm');
    const backendProject = join(sandbox, 'Agent_Search_Backend');

    try {
      // 1. Construct a real Git repository representing our pushed plugin repo (v4.0.0)
      mkdirSync(mockGitRemote, { recursive: true });
      for (const item of ['package.json', 'bin', 'src', 'skills', 'templates', 'scripts', 'README.md']) {
        cpSync(join(REPO_ROOT, item), join(mockGitRemote, item), { recursive: true });
      }
      execSync('git init -b main', { cwd: mockGitRemote, stdio: 'ignore' });
      execSync('git config user.email "author@example.com" && git config user.name "Author"', {
        cwd: mockGitRemote,
        stdio: 'ignore',
      });
      execSync('git add -A && git commit -m "chore: release v4.0.0"', {
        cwd: mockGitRemote,
        stdio: 'ignore',
      });

      const env = { SDD_HOME: mockCDriveHome };

      // 2. Install SDD from that Git repository into `mockCDriveHome` (simulating `C:\Users\<user>\.sdd`)
      // Note: pass `file://` URL so `installOrUpgradeRuntimeHome` treats it as a real remote `mode: 'git'`!
      const gitFileUrl = `file://${mockGitRemote.replace(/\\/g, '/')}`;
      const inst = runSddWithEnv(sandbox, ['install', '--from', gitFileUrl, '--no-path'], env);
      assert.equal(inst.status, 0, inst.stderr);
      assert.equal(inst.json.mode, 'git');
      assert.equal(existsSync(join(mockCDriveHome, 'install-manifest.json')), true);
      assert.equal(existsSync(join(mockCDriveHome, 'runtime', 'dist', 'cli', 'index.js')), true);
      const shimPath =
        process.platform === 'win32'
          ? join(mockCDriveHome, 'bin', 'sdd.cmd')
          : join(mockCDriveHome, 'bin', 'sdd');
      assert.equal(existsSync(shimPath), true);

      // 3. Initialize inside `Agent_Search_Algorithm` (Python project with `.venv`) using `--tools copilot`
      mkdirSync(join(pythonProject, '.venv'), { recursive: true });
      writeFileSync(join(pythonProject, 'ingest.py'), 'print("hello")\n');

      const initPy = runSddWithEnv(pythonProject, ['init', '--tools', 'copilot'], env);
      assert.equal(initPy.status, 0, initPy.stderr);

      // Verify exact OpenSpec-clean directory tree (matches user's screenshot #2!):
      // - `.sdd/` data files exist, ZERO `.sdd/bin/sdd.mjs` runtime code inside user's Python project!
      assert.equal(existsSync(join(pythonProject, '.sdd', 'config.json')), true);
      assert.equal(existsSync(join(pythonProject, '.sdd', 'bin', 'sdd.mjs')), false);
      assert.equal(existsSync(join(pythonProject, '.sdd', 'README.md')), false);
      // - `.github/prompts/sdd-*.prompt.md` and `.github/skills/sdd-*/SKILL.md` exist cleanly!
      assert.equal(existsSync(join(pythonProject, '.github', 'prompts', 'sdd-propose.prompt.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'prompts', 'sdd-explore.prompt.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'prompts', 'sdd-apply.prompt.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'prompts', 'sdd-sync.prompt.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'prompts', 'sdd-archive.prompt.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'skills', 'sdd-propose', 'SKILL.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'skills', 'sdd-explore', 'SKILL.md')), true);
      assert.equal(existsSync(join(pythonProject, '.github', 'skills', 'sdd-apply', 'SKILL.md')), true);
      // - Does NOT create unsolicited `.github/copilot-instructions.md` when repo didn't have one!
      assert.equal(existsSync(join(pythonProject, '.github', 'copilot-instructions.md')), false);

      // Initialize a second project (`Agent_Search_Backend` with Claude)
      mkdirSync(backendProject, { recursive: true });
      assert.equal(runSddWithEnv(backendProject, ['init', '--tools', 'claude'], env).status, 0);

      // Verify `projects.json` in `~/.sdd/` tracked BOTH projects automatically!
      const knownProjects = JSON.parse(
        readFileSync(join(mockCDriveHome, 'projects.json'), 'utf8')
      ) as string[];
      assert.equal(knownProjects.length, 2);

      // User customizes `sdd-explore.prompt.md` in `Agent_Search_Algorithm` — must survive future `sdd upgrade`!
      const userEditedPrompt = join(pythonProject, '.github', 'prompts', 'sdd-explore.prompt.md');
      writeFileSync(
        userEditedPrompt,
        readFileSync(userEditedPrompt, 'utf8') + '\n<!-- My Custom Team Rule -->\n',
        'utf8'
      );

      // 4. Simulate author pushing a new release v4.1.0 + updated `sdd-propose` workflow text to the Git remote!
      const remotePkgPath = join(mockGitRemote, 'package.json');
      const remotePkg = JSON.parse(readFileSync(remotePkgPath, 'utf8'));
      remotePkg.version = '4.1.0';
      writeFileSync(remotePkgPath, JSON.stringify(remotePkg, null, 2) + '\n');

      const remoteAdapterPath = join(mockGitRemote, 'src', 'adapters', 'hostAdapter.ts');
      writeFileSync(
        remoteAdapterPath,
        readFileSync(remoteAdapterPath, 'utf8').replace(
          'SDD Propose — 一键提案与完整蓝图生成',
          'SDD Propose v4.1 — 一键提案与完整蓝图生成（已热更新）'
        ),
        'utf8'
      );
      execSync('git add -A && git commit -m "feat: release v4.1.0 workflow prompt upgrade"', {
        cwd: mockGitRemote,
        stdio: 'ignore',
      });

      // 5. Run ONE command: `sdd upgrade`!
      const upg = runSddWithEnv(sandbox, ['upgrade', '--no-path'], env);
      assert.equal(upg.status, 0, upg.stderr);
      assert.equal(upg.json.previousVersion, '4.0.0');
      assert.equal(upg.json.version, '4.1.0');
      assert.notEqual(upg.json.previousCommitSha, upg.json.commitSha);

      const syncedList = upg.json.syncedProjects as Array<{
        projectRoot: string;
        ok: boolean;
        keptUserModifiedCount: number;
      }>;
      assert.equal(syncedList.length, 2);
      assert.equal(syncedList.every((p) => p.ok), true);

      // Verify BOTH projects received the v4.1.0 `sdd-propose` update automatically!
      const updatedCopilotPropose = readFileSync(
        join(pythonProject, '.github', 'prompts', 'sdd-propose.prompt.md'),
        'utf8'
      );
      assert.match(updatedCopilotPropose, /v4\.1 — 一键提案/);

      const updatedClaudePropose = readFileSync(
        join(backendProject, '.claude', 'commands', 'sdd', 'propose.md'),
        'utf8'
      );
      assert.match(updatedClaudePropose, /v4\.1 — 一键提案/);

      // Verify user-customized `sdd-explore.prompt.md` was 100% preserved!
      assert.match(readFileSync(userEditedPrompt, 'utf8'), /My Custom Team Rule/);

      // 6. Verify `sdd setup-prompt` outputs actionable copy-pasteable AI onboarding prompt
      const promptRes = runSddWithEnv(sandbox, ['setup-prompt', '--git-url', 'https://git.example.com/sdd.git'], env);
      assert.equal(promptRes.status, 0);
      assert.match(String(promptRes.json.prompt), /https:\/\/git\.example\.com\/sdd\.git/);
      assert.match(String(promptRes.json.prompt), /sdd init --tools/);
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  });

  it('keeps dist/ ignored in Git, auto-syncs src/generated/assets.ts via .githooks/pre-commit, and supports release/ship --dry-run', () => {
    // 1. Verify `scripts/ship.mjs --dry-run` and `scripts/release.mjs --dry-run`
    const shipDry = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts', 'ship.mjs'), '--dry-run', '--patch', 'feat: test ship'],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    assert.equal(shipDry.status, 0, shipDry.stderr);
    const shipPayload = JSON.parse(shipDry.stdout.trim().split(/\r?\n/).pop()!) as {
      ok: boolean;
      dryRun: boolean;
      commitMessage: string;
    };
    assert.equal(shipPayload.ok, true);
    assert.equal(shipPayload.commitMessage, 'feat: test ship');

    const relDry = spawnSync(
      process.execPath,
      [join(REPO_ROOT, 'scripts', 'release.mjs'), '--dry-run', '--all'],
      { cwd: REPO_ROOT, encoding: 'utf8' }
    );
    assert.equal(relDry.status, 0, relDry.stderr);
    const relPayload = JSON.parse(relDry.stdout.trim().split(/\r?\n/).pop()!) as {
      ok: boolean;
      plannedArtifacts: string[];
    };
    assert.equal(relPayload.ok, true);
    assert.equal(relPayload.plannedArtifacts.includes('sdd.bundle.mjs'), true);
    assert.equal(relPayload.plannedArtifacts.includes('SHA256SUMS'), true);

    // 2. Verify `.githooks/pre-commit` syncs `src/generated/assets.ts` while keeping `dist/` OUT of Git!
    const hookRepo = mkdtempSync(join(tmpdir(), 'sdd-hook-test-'));
    try {
      for (const item of ['package.json', '.gitignore', '.githooks', 'bin', 'src', 'skills', 'templates', 'scripts']) {
        cpSync(join(REPO_ROOT, item), join(hookRepo, item), { recursive: true });
      }
      execSync('git init -b main', { cwd: hookRepo, stdio: 'ignore' });
      execSync('git config user.email "dev@example.com" && git config user.name "Dev"', {
        cwd: hookRepo,
        stdio: 'ignore',
      });
      assert.equal(
        spawnSync(process.execPath, [join(hookRepo, 'scripts', 'setup-hooks.mjs')], { cwd: hookRepo }).status,
        0
      );
      execSync('git add -A && git commit -m "initial"', { cwd: hookRepo, stdio: 'ignore' });

      // Edit `package.json` version without running build -> pre-commit syncs `src/generated/assets.ts`, and `dist/` is NOT tracked!
      const pPath = join(hookRepo, 'package.json');
      const pJson = JSON.parse(readFileSync(pPath, 'utf8'));
      pJson.version = '4.9.9';
      writeFileSync(pPath, JSON.stringify(pJson, null, 2) + '\n');
      execSync('git add package.json && git commit -m "bump to 4.9.9"', {
        cwd: hookRepo,
        stdio: 'ignore',
      });

      const committedAssetsTs = execSync('git show HEAD:src/generated/assets.ts', {
        cwd: hookRepo,
        encoding: 'utf8',
      });
      assert.match(committedAssetsTs, /4\.9\.9/);
      const trackedDist = execSync('git ls-files dist', { cwd: hookRepo, encoding: 'utf8' }).trim();
      assert.equal(trackedDist, '');
    } finally {
      rmSync(hookRepo, { recursive: true, force: true });
    }
  });
});
