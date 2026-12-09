/**
 * @file src/core/runtimeHome.ts
 * @description 全局 SDD 独立运行时主目录（默认 Windows `C:\Users\<user>\.sdd\` / macOS & Linux `~/.sdd/`，可通过 `SDD_HOME` 覆写如 `C:\sdd`）、
 *              本机已接入项目注册表（`projects.json`，对标 OpenSpec `known-projects.ts`）、
 *              跨项目零代码污染独立安装器（`sdd install`）与源码推送后一键升级同步器（`sdd upgrade`）。
 *
 * 核心设计解决痛点：
 * 1. **真正的代码与用户业务仓库彻底物理隔离**：可执行程序/运行时统一常驻于 C 盘用户主目录 `~/.sdd/bin` 与 `~/.sdd/runtime`，
 *    业务项目（如 Python/Java/Go/前端工程）内只保留纯声明式的 `.sdd/` 规格数据与 `.github/prompts`、`.github/skills` 等提示词文件。
 * 2. **支持三大安装与热升级通道**：
 *    - `binary`（发布包单文件二进制，零 Node.js 依赖，SHA-256 强校验）；
 *    - `git`（直接绑定 GitHub / GitLab / 内网 Git 仓库地址，`sdd upgrade` 自动 `git fetch` + 0.3s 零依赖自编译 `dist/`）；
 *    - `local-source`（开发者本机源码仓直装，`改完代码 -> sdd upgrade` 一秒同步全局命令与所有实验项目）。
 * 3. **全机已知项目舰队一键刷新（Fleet Sync）**：每次 `sdd init` / `sdd update` 自动登记项目到 `~/.sdd/projects.json`，
 *    执行 `sdd upgrade` 或 `sdd update --all` 时自动刷新本机所有已接入项目的 Skills 与 Prompts（严格受 `sdd-content-sha256` 保护不覆盖用户手改文件）。
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_VERSION } from '../generated/assets.js';
import { writeTextFileAtomic } from './fileView.js';
import { SddCliError } from './schema.js';

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f]/;
const MAX_PROJECTS_BYTES = 1024 * 1024;
/** 官方默认 Git 仓库与跨平台安装脚本地址（开箱即用免传参） */
export const DEFAULT_SDD_GIT_URL = 'https://github.com/Mengqi7/aicoding-sdd-foundation.git';
export const DEFAULT_SDD_RELEASES_URL = 'https://github.com/Mengqi7/aicoding-sdd-foundation/releases';
export const DEFAULT_INSTALL_PS1_URL =
  'https://raw.githubusercontent.com/Mengqi7/aicoding-sdd-foundation/main/scripts/install.ps1';
export const DEFAULT_INSTALL_SH_URL =
  'https://raw.githubusercontent.com/Mengqi7/aicoding-sdd-foundation/main/scripts/install.sh';

                                                                   

/** `~/.sdd/install-manifest.json` 持久化元数据结构 */
                                     
                       
                           
                  
                     
                 
                  
                         
                      
                      
                    
 

/** 单个已登记项目的批量同步结果 */
                                     
                      
              
                            
                                
                 
 

/** `sdd install` / `sdd upgrade` 返回载荷 */
                                     
           
                                
                  
                 
                         
                           
                                 
                                   
                  
                           
                 
                       
                         
                                       
 

/**
 * 判断当前进程是否运行在 `bun build --compile` 生成的独立单文件原生可执行程序中。
 * @returns 若为单文件二进制返回 `true`，Node/Bun 脚本模式返回 `false`
 */
export function isStandaloneBinaryRuntime()          {
  const metaUrl = import.meta.url;
  if (metaUrl.includes('/~BUN/') || metaUrl.includes('\\~BUN\\') || metaUrl.startsWith('bun:')) {
    return true;
  }
  const exeName = basename(process.execPath).toLowerCase();
  return (
    exeName !== 'node' &&
    exeName !== 'node.exe' &&
    exeName !== 'bun' &&
    exeName !== 'bun.exe'
  );
}

/**
 * 解析全局 SDD 主目录（Windows 默认 `C:\Users\<user>\.sdd`，macOS/Linux 默认 `~/.sdd`；支持 `SDD_HOME` 覆写如 `C:\sdd`）。
 * @param customHome 显式传入的 `--home` 覆盖路径
 */
export function getGlobalSddHome(customHome         )         {
  const raw = customHome?.trim() || process.env.SDD_HOME?.trim();
  if (raw) {
    return resolve(raw);
  }
  return join(homedir(), '.sdd');
}

/** 获取全局可执行程序目录（`<sddHome>/bin`） */
export function getGlobalSddBinDir(customHome         )         {
  return join(getGlobalSddHome(customHome), 'bin');
}

/** 获取安装清单文件路径（`<sddHome>/install-manifest.json`） */
export function getInstallManifestPath(customHome         )         {
  return join(getGlobalSddHome(customHome), 'install-manifest.json');
}

/** 获取已知项目注册表路径（`<sddHome>/projects.json`） */
export function getKnownProjectsPath(customHome         )         {
  return join(getGlobalSddHome(customHome), 'projects.json');
}

/** 读取已安装的 `install-manifest.json`（不存在或损坏时返回 `null`） */
export function readInstallManifest(customHome         )                            {
  const p = getInstallManifestPath(customHome);
  if (!existsSync(p)) return null;
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))                               ;
    if (
      raw &&
      (raw.mode === 'binary' || raw.mode === 'git' || raw.mode === 'local-source') &&
      typeof raw.version === 'string' &&
      typeof raw.source === 'string' &&
      typeof raw.executablePath === 'string'
    ) {
      return raw                      ;
    }
  } catch {
    // 忽略损坏的旧清单
  }
  return null;
}

function canonicalizePath(p        )         {
  try {
    const real = realpathSync.native ? realpathSync.native(p) : realpathSync(p);
    return process.platform === 'win32' ? real : real;
  } catch {
    return resolve(p);
  }
}

function sameFsPath(a        , b        )          {
  const ca = canonicalizePath(a).replace(/[\\/]+$/, '');
  const cb = canonicalizePath(b).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? ca.toLowerCase() === cb.toLowerCase() : ca === cb;
}

/**
 * 读取本机所有仍然存活的已初始化 SDD 项目根目录列表（自动过滤已删除目录与非法控制字符）。
 * @param customHome 可选自定义全局 SDD 主目录
 */
export function readKnownProjects(customHome         )           {
  const listPath = getKnownProjectsPath(customHome);
  if (!existsSync(listPath)) return [];
  try {
    const st = statSync(listPath);
    if (st.size > MAX_PROJECTS_BYTES) return [];
    const parsed = JSON.parse(readFileSync(listPath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    const valid           = [];
    const seen = new Set        ();
    for (const item of parsed) {
      if (typeof item !== 'string' || !isAbsolute(item) || CONTROL_CHARS_RE.test(item)) continue;
      const canon = canonicalizePath(item);
      const key = process.platform === 'win32' ? canon.toLowerCase() : canon;
      if (seen.has(key)) continue;
      if (existsSync(join(canon, '.sdd', 'config.json'))) {
        seen.add(key);
        valid.push(canon);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

/**
 * 将执行了 `sdd init` 或 `sdd update` 的项目登记到 `~/.sdd/projects.json`。
 * 自动化测试进程（`NODE_TEST_CONTEXT` 且未显式指定 `customHome` / `SDD_HOME`）自动跳过，防止临时目录污染开发者真实环境。
 */
export function rememberKnownProject(projectRoot        , customHome         )       {
  if (
    !customHome &&
    !process.env.SDD_HOME &&
    (process.env.SDD_SKIP_GLOBAL_SKILLS === '1' || Boolean(process.env.NODE_TEST_CONTEXT))
  ) {
    return;
  }
  try {
    const canon = canonicalizePath(projectRoot);
    if (!isAbsolute(canon) || CONTROL_CHARS_RE.test(canon)) return;
    const existing = readKnownProjects(customHome);
    if (existing.some((p) => sameFsPath(p, canon))) return;
    const next = [...existing, canon].sort((a, b) => a.localeCompare(b));
    writeTextFileAtomic(getKnownProjectsPath(customHome), JSON.stringify(next, null, 2) + '\n');
  } catch {
    // 只读主目录或沙箱受限环境静默降级，绝不阻断项目内主流程
  }
}

/** 从 `~/.sdd/projects.json` 中移除已卸载的项目 */
export function forgetKnownProject(projectRoot        , customHome         )       {
  if (
    !customHome &&
    !process.env.SDD_HOME &&
    (process.env.SDD_SKIP_GLOBAL_SKILLS === '1' || Boolean(process.env.NODE_TEST_CONTEXT))
  ) {
    return;
  }
  try {
    const listPath = getKnownProjectsPath(customHome);
    if (!existsSync(listPath)) return;
    const existing = readKnownProjects(customHome);
    const next = existing.filter((p) => !sameFsPath(p, projectRoot));
    writeTextFileAtomic(listPath, JSON.stringify(next, null, 2) + '\n');
  } catch {
    // 忽略只读环境
  }
}

/** 清理 Windows 原生 `.exe` 热升级遗留的 `.old-*` 备份文件 */
function sweepOldExecutables(binDir        )       {
  if (!existsSync(binDir)) return;
  try {
    for (const entry of readdirSync(binDir)) {
      if (entry.includes('.old-')) {
        try {
          rmSync(join(binDir, entry), { force: true });
        } catch {
          // 仍在运行中的旧进程句柄留待下次清理
        }
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Windows 安全覆盖可执行文件：支持在 `sdd.exe` 自身运行期间将其重命名为 `sdd.exe.old-<ts>` 后写入新文件！
 */
function installBinaryFileSafe(sourceBinPath        , targetBinPath        )       {
  mkdirSync(dirname(targetBinPath), { recursive: true });
  sweepOldExecutables(dirname(targetBinPath));

  const stagingPath = `${targetBinPath}.new-${process.pid}-${Date.now()}`;
  cpSync(sourceBinPath, stagingPath);
  if (process.platform !== 'win32') {
    chmodSync(stagingPath, 0o755);
  }

  let movedOldPath                = null;
  if (existsSync(targetBinPath)) {
    movedOldPath = `${targetBinPath}.old-${process.pid}-${Date.now()}`;
    renameSync(targetBinPath, movedOldPath);
  }

  try {
    renameSync(stagingPath, targetBinPath);
  } catch (err) {
    if (movedOldPath && existsSync(movedOldPath) && !existsSync(targetBinPath)) {
      try {
        renameSync(movedOldPath, targetBinPath);
      } catch {
        // ignore
      }
    }
    throw err;
  }

  if (movedOldPath) {
    try {
      rmSync(movedOldPath, { force: true });
    } catch {
      // 若当前正由该旧进程自身执行 `sdd upgrade`，Windows 允许其继续运行并在下次自动清理
    }
  }
}

/**
 * 生成跨平台命令启动垫片（当采用 `git` 或 `local-source` Node 运行时模式时写入 `<sddHome>/bin/sdd[.cmd]`）：
 * 代码实际运行在 `<sddHome>/runtime/dist/cli/index.js`，用户业务仓库内 0 代码文件！
 */
function writeNodeRuntimeShims(binDir        , runtimeDir        )         {
  mkdirSync(binDir, { recursive: true });
  sweepOldExecutables(binDir);

  // POSIX / Git-Bash / WSL / macOS / Linux 启动脚本
  const posixShimPath = join(binDir, 'sdd');
  const posixShim = `#!/bin/sh
# Managed by aicoding-sdd-foundation (executes runtime in ~/.sdd/runtime, zero project clutter)
SDD_BIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec node "$SDD_BIN_DIR/../runtime/dist/cli/index.js" "$@"
`;
  writeFileSync(posixShimPath, posixShim, 'utf8');
  try {
    chmodSync(posixShimPath, 0o755);
  } catch {
    // ignore on Windows
  }

  if (process.platform === 'win32') {
    // 若之前装过同名 `sdd.exe` 但当前切换为源码实时垫片且未重编 exe，移开旧 exe 防止其在 PATH 中遮蔽 `sdd.cmd`
    const existingExe = join(binDir, 'sdd.exe');
    if (existsSync(existingExe)) {
      const oldExe = `${existingExe}.old-${process.pid}-${Date.now()}`;
      try {
        renameSync(existingExe, oldExe);
        rmSync(oldExe, { force: true });
      } catch {
        // running exe stays as .old-* until exit
      }
    }
    const cmdShimPath = join(binDir, 'sdd.cmd');
    const cmdShim = `@echo off\r\nrem Managed by aicoding-sdd-foundation (executes runtime in %USERPROFILE%\\.sdd\\runtime)\r\nnode "%~dp0..\\runtime\\dist\\cli\\index.js" %*\r\n`;
    writeFileSync(cmdShimPath, cmdShim, 'utf8');
    return cmdShimPath;
  }

  void runtimeDir;
  return posixShimPath;
}

function readGitHeadSha(repoDir        )                {
  const res = spawnSync('git', ['rev-parse', '--short=8', 'HEAD'], {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  return res.status === 0 ? (res.stdout ?? '').trim() || null : null;
}

function detectPluginSourceRoot()                {
  if (isStandaloneBinaryRuntime()) return null;
  try {
    const candidate = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
    if (
      existsSync(join(candidate, 'package.json')) &&
      existsSync(join(candidate, 'scripts', 'build.mjs'))
    ) {
      return candidate;
    }
  } catch {
    // ignore
  }
  return null;
}

function isGitUrlOrRemote(source        )          {
  return (
    /^https?:\/\//i.test(source) ||
    /^git@/i.test(source) ||
    /^ssh:\/\//i.test(source) ||
    source.endsWith('.git')
  );
}

/**
 * 将本地源码仓的核心运行时文件干净同步至 `<sddHome>/runtime` 并执行极速 `build.mjs` 编译。
 */
function syncLocalSourceToRuntime(sourceRoot        , runtimeDir        )                                                {
  if (!existsSync(join(sourceRoot, 'package.json')) || !existsSync(join(sourceRoot, 'scripts', 'build.mjs'))) {
    throw new SddCliError(
      'INVALID_INSTALL_SOURCE',
      `Source directory "${sourceRoot}" is not a valid aicoding-sdd-foundation repository (missing package.json or scripts/build.mjs).`,
      { target: sourceRoot }
    );
  }

  mkdirSync(runtimeDir, { recursive: true });
  const itemsToCopy = ['package.json', 'bin', 'src', 'skills', 'templates', 'scripts', 'README.md'];
  for (const rel of itemsToCopy) {
    const src = join(sourceRoot, rel);
    if (!existsSync(src)) continue;
    const dst = join(runtimeDir, rel);
    if (statSync(src).isDirectory()) {
      rmSync(dst, { recursive: true, force: true });
      cpSync(src, dst, { recursive: true });
    } else {
      cpSync(src, dst);
    }
  }

  const buildRes = spawnSync(process.execPath, [join(runtimeDir, 'scripts', 'build.mjs')], {
    cwd: runtimeDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (buildRes.status !== 0) {
    throw new SddCliError(
      'RUNTIME_BUILD_FAILED',
      `Failed to compile SDD runtime in ${runtimeDir}: ${(buildRes.stderr ?? buildRes.stdout ?? '').trim()}`,
      { target: runtimeDir }
    );
  }

  const pkg = JSON.parse(readFileSync(join(runtimeDir, 'package.json'), 'utf8'))                       ;
  return {
    version: pkg.version,
    commitSha: readGitHeadSha(sourceRoot),
  };
}

/**
 * 从远程或本地 Git 仓库克隆/拉取最新提交至 `<sddHome>/runtime` 并执行零依赖编译（无需 `npm install`！）。
 */
function syncGitRepoToRuntime(
  gitUrl        ,
  runtimeDir        ,
  branch         
)                                                                        {
  const gitCheck = spawnSync('git', ['--version'], { stdio: 'ignore' });
  if (gitCheck.error || gitCheck.status !== 0) {
    throw new SddCliError(
      'GIT_REQUIRED_FOR_SOURCE_UPGRADE',
      'Git is required to install or upgrade directly from a Git repository URL.',
      { fix: 'Install git or use the standalone release binary installer (install.ps1 / install.sh).' }
    );
  }

  const hasGitClone = existsSync(join(runtimeDir, '.git'));
  if (!hasGitClone) {
    rmSync(runtimeDir, { recursive: true, force: true });
    mkdirSync(dirname(runtimeDir), { recursive: true });
    const cloneArgs = ['clone', '--depth', '1'];
    if (branch) cloneArgs.push('--branch', branch);
    cloneArgs.push(gitUrl, runtimeDir);
    const cloneRes = spawnSync('git', cloneArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (cloneRes.status !== 0) {
      throw new SddCliError(
        'GIT_CLONE_FAILED',
        `Failed to clone ${gitUrl}: ${(cloneRes.stderr ?? '').trim()}`,
        { target: gitUrl }
      );
    }
  } else {
    spawnSync('git', ['remote', 'set-url', 'origin', gitUrl], { cwd: runtimeDir, stdio: 'ignore' });
    const fetchArgs = branch ? ['fetch', '--depth', '1', 'origin', branch] : ['fetch', '--depth', '1', 'origin'];
    const fetchRes = spawnSync('git', fetchArgs, {
      cwd: runtimeDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (fetchRes.status !== 0) {
      throw new SddCliError(
        'GIT_FETCH_FAILED',
        `Failed to fetch latest updates from ${gitUrl}: ${(fetchRes.stderr ?? '').trim()}`,
        { target: gitUrl }
      );
    }
    const resetRes = spawnSync('git', ['reset', '--hard', 'FETCH_HEAD'], {
      cwd: runtimeDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (resetRes.status !== 0) {
      throw new SddCliError(
        'GIT_RESET_FAILED',
        `Failed to update runtime working tree: ${(resetRes.stderr ?? '').trim()}`
      );
    }
  }

  const branchRes = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: runtimeDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const resolvedBranch = branch || (branchRes.stdout ?? '').trim() || 'main';

  const nodeCheck = spawnSync('node', ['--version'], { encoding: 'utf8', stdio: 'ignore' });
  const nodeBin = !isStandaloneBinaryRuntime() ? process.execPath : nodeCheck.status === 0 ? 'node' : null;
  if (!nodeBin) {
    throw new SddCliError(
      'NODE_REQUIRED_FOR_GIT_SOURCE',
      'Node.js >=18 is required when building directly from Git source (`mode: git`). Use Release Binary mode if Node.js is not installed.',
      { target: gitUrl }
    );
  }

  const buildRes = spawnSync(nodeBin, [join(runtimeDir, 'scripts', 'build.mjs')], {
    cwd: runtimeDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (buildRes.status !== 0) {
    throw new SddCliError(
      'RUNTIME_BUILD_FAILED',
      `Failed to compile SDD runtime after git pull: ${(buildRes.stderr ?? buildRes.stdout ?? '').trim()}`
    );
  }

  const pkg = JSON.parse(readFileSync(join(runtimeDir, 'package.json'), 'utf8'))                       ;
  return {
    version: pkg.version,
    commitSha: readGitHeadSha(runtimeDir),
    resolvedBranch,
  };
}

function isBinDirOnPath(binDir        , envPath = process.env.PATH ?? process.env.Path ?? '')          {
  return envPath
    .split(delimiter)
    .map((s) => s.trim())
    .filter(Boolean)
    .some((entry) => sameFsPath(entry, binDir));
}

/**
 * 在 Windows 下将 `<sddHome>\bin` 安全写入当前用户注册表 `HKCU\Environment\Path`（保留未展开的 `%SystemRoot%` 等变量！）。
 */
function ensureUserPathConfigured(binDir        , skipRegistryInTest         )          {
  if (isBinDirOnPath(binDir)) return false;
  if (skipRegistryInTest) return false;

  if (process.platform === 'win32') {
    const psScript = `
$ErrorActionPreference = 'Stop'
$dir = $env:SDD_TARGET_BIN_DIR
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
try {
  $raw = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  $entries = @($raw -split ';' | Where-Object { $_ })
  $exists = $false
  foreach ($e in $entries) {
    if ($e.TrimEnd('\\') -ieq $dir.TrimEnd('\\')) { $exists = $true; break }
  }
  if (-not $exists) {
    $key.SetValue('Path', (($entries + $dir) -join ';'), [Microsoft.Win32.RegistryValueKind]::ExpandString)
    [Environment]::SetEnvironmentVariable('SDD_PATH_BROADCAST', '1', 'User')
    [Environment]::SetEnvironmentVariable('SDD_PATH_BROADCAST', $null, 'User')
    Write-Output 'UPDATED'
  }
} finally {
  if ($key) { $key.Close() }
}
`;
    const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      encoding: 'utf8',
      env: { ...process.env, SDD_TARGET_BIN_DIR: binDir },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return res.status === 0 && (res.stdout ?? '').includes('UPDATED');
  }

  return false;
}

/**
 * 使用最新安装/升级好的 SDD 运行时批量刷新 `projects.json` 中记录的所有本机活跃项目。
 */
export function syncAllKnownProjectsWithRuntime(
  options   
                        
                            
                            
                    
                     
    = {}
)                       {
  const projects = readKnownProjects(options.customHome);
  const results                       = [];

  for (const projectRoot of projects) {
    const cliArgs = ['update', '--root', projectRoot, '--json'];
    if (options.force) cliArgs.push('--force');
    if (options.dryRun) cliArgs.push('--dry-run');

    let runRes;
    if (options.runtimeEntryJs && existsSync(options.runtimeEntryJs) && !isStandaloneBinaryRuntime()) {
      runRes = spawnSync(process.execPath, [options.runtimeEntryJs, ...cliArgs], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: { ...process.env, SDD_SKIP_GLOBAL_SKILLS: '1' },
      });
    } else if (options.executablePath && existsSync(options.executablePath)) {
      const isCmd = options.executablePath.toLowerCase().endsWith('.cmd');
      runRes = isCmd
        ? spawnSync('cmd.exe', ['/d', '/s', '/c', `"${options.executablePath}" ${cliArgs.map((a) => `"${a}"`).join(' ')}`], {
            cwd: projectRoot,
            encoding: 'utf8',
            env: { ...process.env, SDD_SKIP_GLOBAL_SKILLS: '1' },
          })
        : spawnSync(options.executablePath, cliArgs, {
            cwd: projectRoot,
            encoding: 'utf8',
            env: { ...process.env, SDD_SKIP_GLOBAL_SKILLS: '1' },
          });
    } else {
      const selfRoot = detectPluginSourceRoot();
      const fallbackJs = selfRoot ? join(selfRoot, 'dist', 'cli', 'index.js') : null;
      if (!fallbackJs || !existsSync(fallbackJs)) continue;
      runRes = spawnSync(process.execPath, [fallbackJs, ...cliArgs], {
        cwd: projectRoot,
        encoding: 'utf8',
        env: { ...process.env, SDD_SKIP_GLOBAL_SKILLS: '1' },
      });
    }

    try {
      const payload = JSON.parse((runRes.stdout ?? '').trim())     
                     
                                   
                                         
                         
       ;
      if (runRes.status === 0 && payload.ok) {
        results.push({
          projectRoot,
          ok: true,
          configuredTools: payload.configuredTools ?? [],
          keptUserModifiedCount: payload.keptUserModifiedFiles?.length ?? 0,
        });
      } else {
        results.push({
          projectRoot,
          ok: false,
          configuredTools: [],
          keptUserModifiedCount: 0,
          error: payload.message ?? (runRes.stderr ?? '').trim() ?? `exit ${runRes.status}`,
        });
      }
    } catch {
      results.push({
        projectRoot,
        ok: false,
        configuredTools: [],
        keptUserModifiedCount: 0,
        error: (runRes.stderr ?? runRes.stdout ?? '').trim() || `exit ${runRes.status}`,
      });
    }
  }

  return results;
}

/**
 * 安装或一键热升级全局 SDD 引擎（`C:\Users\<user>\.sdd\` / `~/.sdd/`），并自动同步本机全局技能与已接入项目。
 */
export function installOrUpgradeRuntimeHome(options   
                                
                      
                      
                  
                         
                         
                  
                                 
 )                     {
  const sddHome = getGlobalSddHome(options.customHome);
  const binDir = getGlobalSddBinDir(options.customHome);
  const runtimeDir = join(sddHome, 'runtime');
  const prevManifest = readInstallManifest(options.customHome);
  const nowIso = new Date().toISOString();

  const skipPathInTest =
    Boolean(options.skipPathModification) ||
    Boolean(options.customHome) ||
    Boolean(process.env.NODE_TEST_CONTEXT);

  const explicitFrom = options.fromSource?.trim() || process.env.SDD_GIT_URL?.trim();
  const selfSourceRoot = detectPluginSourceRoot();

  let mode                    ;
  let source        ;
  let branch = options.branch?.trim() || prevManifest?.branch;
  let version = PACKAGE_VERSION;
  let commitSha                = null;
  let executablePath        ;
  let runtimeEntryJs                    ;

  // 决策安装/升级源优先级：显式 `--from` > 已记录的 `install-manifest.json`（upgrade 时） > 当前运行载体（单文件二进制 or 本地源码仓）
  if (explicitFrom) {
    const looksLikeLocalDir = !isGitUrlOrRemote(explicitFrom) && existsSync(resolve(explicitFrom));
    if (looksLikeLocalDir) {
      const absLocal = resolve(explicitFrom);
      // 若该本地目录本身是一个带 `.git` 的 Git 仓库且传了 `--branch`，按本地源码快速同步
      mode = 'local-source';
      source = absLocal;
      const synced = syncLocalSourceToRuntime(absLocal, runtimeDir);
      version = synced.version;
      commitSha = synced.commitSha;
      runtimeEntryJs = join(runtimeDir, 'dist', 'cli', 'index.js');

      const hostKey = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
      const prebuiltBin = join(
        absLocal,
        'dist-bin',
        `sdd-${hostKey}${process.platform === 'win32' ? '.exe' : ''}`
      );
      if (options.preferBinary && existsSync(prebuiltBin)) {
        executablePath = join(binDir, process.platform === 'win32' ? 'sdd.exe' : 'sdd');
        installBinaryFileSafe(prebuiltBin, executablePath);
      } else {
        executablePath = writeNodeRuntimeShims(binDir, runtimeDir);
      }
    } else {
      mode = 'git';
      source = explicitFrom;
      const synced = syncGitRepoToRuntime(explicitFrom, runtimeDir, branch);
      version = synced.version;
      commitSha = synced.commitSha;
      branch = synced.resolvedBranch;
      runtimeEntryJs = join(runtimeDir, 'dist', 'cli', 'index.js');
      executablePath = writeNodeRuntimeShims(binDir, runtimeDir);
    }
  } else if (options.action === 'upgrade' && prevManifest) {
    if (prevManifest.mode === 'git') {
      mode = 'git';
      source = prevManifest.source;
      const synced = syncGitRepoToRuntime(prevManifest.source, runtimeDir, branch);
      version = synced.version;
      commitSha = synced.commitSha;
      branch = synced.resolvedBranch;
      runtimeEntryJs = join(runtimeDir, 'dist', 'cli', 'index.js');
      executablePath = writeNodeRuntimeShims(binDir, runtimeDir);
    } else if (prevManifest.mode === 'local-source') {
      mode = 'local-source';
      source = prevManifest.source;
      const synced = syncLocalSourceToRuntime(prevManifest.source, runtimeDir);
      version = synced.version;
      commitSha = synced.commitSha;
      runtimeEntryJs = join(runtimeDir, 'dist', 'cli', 'index.js');
      executablePath = writeNodeRuntimeShims(binDir, runtimeDir);
    } else {
      // `mode === 'binary'`：调用跨平台安装脚本从发布源拉取最新单文件二进制
      mode = 'binary';
      source = prevManifest.source;
      const env = {
        ...process.env,
        SDD_HOME: sddHome,
        SDD_RELEASES_URL: prevManifest.source,
      };
      const scriptRes =
        process.platform === 'win32'
          ? spawnSync(
              'powershell',
              [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `irm "${prevManifest.source.replace(/\/releases\/?$/, '')}/raw/main/scripts/install.ps1" | iex`,
              ],
              { env, encoding: 'utf8' }
            )
          : spawnSync(
              'sh',
              ['-c', `curl -fsSL "${prevManifest.source.replace(/\/releases\/?$/, '')}/raw/main/scripts/install.sh" | sh`],
              { env, encoding: 'utf8' }
            );
      if (scriptRes.status !== 0) {
        throw new SddCliError(
          'BINARY_SELF_UPGRADE_FAILED',
          `Binary self-upgrade failed: ${(scriptRes.stderr ?? scriptRes.stdout ?? '').trim()}`,
          {
            target: prevManifest.source,
            fix: 'Pass `sdd upgrade --from <git-url-or-local-path>` or re-run install.ps1 / install.sh.',
          }
        );
      }
      const updatedManifest = readInstallManifest(options.customHome);
      executablePath =
        updatedManifest?.executablePath ??
        join(binDir, process.platform === 'win32' ? 'sdd.exe' : 'sdd');
      version = updatedManifest?.version ?? PACKAGE_VERSION;
    }
  } else if (isStandaloneBinaryRuntime()) {
    mode = 'binary';
    source = process.env.SDD_RELEASES_URL?.trim() || 'standalone-binary';
    executablePath = join(binDir, process.platform === 'win32' ? 'sdd.exe' : 'sdd');
    if (!sameFsPath(process.execPath, executablePath)) {
      installBinaryFileSafe(process.execPath, executablePath);
    }
  } else if (selfSourceRoot) {
    mode = 'local-source';
    source = selfSourceRoot;
    const synced = syncLocalSourceToRuntime(selfSourceRoot, runtimeDir);
    version = synced.version;
    commitSha = synced.commitSha;
    runtimeEntryJs = join(runtimeDir, 'dist', 'cli', 'index.js');

    const hostKey = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`;
    const prebuiltBin = join(
      selfSourceRoot,
      'dist-bin',
      `sdd-${hostKey}${process.platform === 'win32' ? '.exe' : ''}`
    );
    if (options.preferBinary && existsSync(prebuiltBin)) {
      executablePath = join(binDir, process.platform === 'win32' ? 'sdd.exe' : 'sdd');
      installBinaryFileSafe(prebuiltBin, executablePath);
    } else {
      executablePath = writeNodeRuntimeShims(binDir, runtimeDir);
    }
  } else {
    mode = 'git';
    source = DEFAULT_SDD_GIT_URL;
    const synced = syncGitRepoToRuntime(DEFAULT_SDD_GIT_URL, runtimeDir, branch);
    version = synced.version;
    commitSha = synced.commitSha;
    branch = synced.resolvedBranch;
    runtimeEntryJs = join(runtimeDir, 'dist', 'cli', 'index.js');
    executablePath = writeNodeRuntimeShims(binDir, runtimeDir);
  }

  const nextManifest                     = {
    schemaVersion: '1.0',
    mode,
    version,
    ...(commitSha ? { commitSha } : {}),
    source,
    ...(branch ? { branch } : {}),
    executablePath,
    ...(mode !== 'binary' ? { runtimeDir } : {}),
    installedAt: prevManifest?.installedAt ?? nowIso,
    updatedAt: nowIso,
  };
  writeTextFileAtomic(getInstallManifestPath(options.customHome), JSON.stringify(nextManifest, null, 2) + '\n');

  const pathUpdated = ensureUserPathConfigured(binDir, skipPathInTest);
  const onCurrentPath = isBinDirOnPath(binDir) || pathUpdated;

  // 若配置了同步已知项目（`upgrade` 默认开启），使用新版本引擎刷新所有已接入项目的 prompts & skills
  const syncedProjects =
    options.syncProjects !== false
      ? syncAllKnownProjectsWithRuntime({
          customHome: options.customHome,
          runtimeEntryJs,
          executablePath,
          force: options.force,
        })
      : [];

  return {
    ok: true,
    action: options.action,
    sddHome,
    binDir,
    executablePath,
    mode,
    previousVersion: prevManifest?.version ?? null,
    previousCommitSha: prevManifest?.commitSha ?? null,
    version,
    commitSha,
    source,
    pathUpdated,
    onCurrentPath,
    syncedProjects,
  };
}

/**
 * 生成对标 OpenSpec `Install with your AI assistant` 的一键复制安装提示词（`sdd setup-prompt`）。
 * 同事只需将此段文本直接粘贴给 Copilot / Claude / Cursor / OMP / CodeBuddy，AI 即可自动完成安装、初始化与核验！
 */
export function renderAiSetupPrompt(options                                                                     = {})         {
  const gitUrl = options.gitUrl || DEFAULT_SDD_GIT_URL;
  const ps1Url = options.installPs1Url || DEFAULT_INSTALL_PS1_URL;
  const shUrl = options.installShUrl || DEFAULT_INSTALL_SH_URL;
  const isDefaultRepo = gitUrl === DEFAULT_SDD_GIT_URL;
  const winCmd = isDefaultRepo
    ? `irm ${ps1Url} | iex`
    : `$env:SDD_GIT_URL="${gitUrl}"; irm ${ps1Url} | iex`;
  const nixCmd = isDefaultRepo
    ? `curl -fsSL ${shUrl} | sh`
    : `SDD_GIT_URL="${gitUrl}" curl -fsSL ${shUrl} | sh`;

  return `请帮我在当前项目中安装并初始化 SDD (aicoding-sdd-foundation) 规范驱动开发插件。请严格按顺序执行以下步骤：

1. 检查或安装全局 SDD CLI（真实代码安装在用户主目录 ~/.sdd/bin，不污染当前业务项目）：
   先在终端运行 \`sdd --version\`。
   - 如果已输出版本号：询问我是否需要运行 \`sdd upgrade\` 拉取最新插件版本，然后跳到第 2 步。
   - 如果未安装：展示适合我当前操作系统的安装命令，经我确认后执行：
     • 方式 A（推荐一行命令安装至 C:\\Users\\<用户>\\.sdd\\bin，后续支持 \`sdd upgrade\` 一键拉取最新推送）：
       Windows PowerShell:
         ${winCmd}
       macOS / Linux / WSL:
         ${nixCmd}
     • 方式 B（若本地已克隆插件源码目录）：
       在插件源码目录运行：\`node ./bin/sdd.mjs install\`

2. 校验 PATH 可达性：
   运行 \`sdd --version\`（Windows 新装后若当前终端未刷新 PATH，可直接运行 \`"$HOME/.sdd/bin/sdd.cmd" --version\` 或 \`"$env:USERPROFILE\\.sdd\\bin\\sdd.cmd" --version\`）。

3. 在当前业务项目中初始化（零运行代码入侵，仅生成 \`.sdd/\` 与当前 IDE 的 \`prompts\` + \`skills\`）：
   根据我当前使用的 AI 编程工具选择 \`--tools\` ID（GitHub Copilot 传 \`copilot\`，Claude Code 传 \`claude\`，Cursor 传 \`cursor\`，Oh My Pi 传 \`omp\`，Codex 传 \`codex\`，CodeBuddy 传 \`codebuddy\`，Trae 传 \`trae\`，支持逗号分隔多个）：
   运行：\`sdd init --tools <tool-id>\`

4. 汇报验证结果：
   运行 \`sdd doctor\`，向我汇报实际生成的目录结构（如 \`.sdd/\`、\`.github/prompts/\`、\`.github/skills/\`）以及在聊天框中唤醒探索与立项的精确斜杠指令（如 \`/sdd-explore\`、\`/sdd-propose\`）。`;
}
