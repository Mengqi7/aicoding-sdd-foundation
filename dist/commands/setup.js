/**
 * @file src/commands/setup.ts
 * @description 环境独立安装、项目零侵入初始化、一键拉取升级与健康诊断命令编排
 *             （`install` / `upgrade` / `init` / `update` / `setup-prompt` / `doctor`）。
 */

import { existsSync } from 'node:fs';
import { PACKAGE_VERSION } from '../generated/assets.js';
import { installGlobalSkills, installHostAdapters } from '../adapters/hostAdapter.js';
import { AI_TOOL_REGISTRY } from '../adapters/toolRegistry.js';
import { getStringFlag,                    } from '../cli/args.js';
import { printOutput } from '../cli/output.js';
import { inspectGitModifiedFiles } from '../core/checker.js';
import { validateLifecycleConfig } from '../core/lifecycle.js';
import {
  getGlobalSddHome,
  installOrUpgradeRuntimeHome,
  isStandaloneBinaryRuntime,
  readInstallManifest,
  readKnownProjects,
  rememberKnownProject,
  renderAiSetupPrompt,
  syncAllKnownProjectsWithRuntime,
} from '../core/runtimeHome.js';
import {
  SddCliError,
  VALID_HOSTS,
  VALID_TRACKS,
                        
                    
                
                   
                     
                 
} from '../core/schema.js';
import {
  detectParallelChangeConflicts,
  listLivingSpecs,
  resolveCrossRepoReferences,
                            
} from '../core/specs.js';
import {
  getConfigPath,
  initWorkspace,
  listWorkspaceChanges,
  readProjectConfig,
  writeProjectConfig,
} from '../core/workspace.js';

function parseProfileFlag(raw         )                          {
  if (!raw) return undefined;
  if (raw === 'core' || raw === 'full' || raw === 'custom') return raw;
  throw new SddCliError(
    'INVALID_PROFILE',
    `Invalid --profile "${raw}". Expected "core", "full", or "custom".`,
    { target: raw, fix: 'sdd init --profile core' }
  );
}

function parseDeliveryFlag(raw         )                           {
  if (!raw) return undefined;
  if (raw === 'skills' || raw === 'commands' || raw === 'both') return raw;
  throw new SddCliError(
    'INVALID_DELIVERY',
    `Invalid --delivery "${raw}". Expected "skills", "commands", or "both".`,
    { target: raw, fix: 'sdd init --delivery skills' }
  );
}

export function handleInstallCommand(parsed               , asJson         )       {
  const customHome = getStringFlag(parsed.flags, 'home');
  const profile = parseProfileFlag(getStringFlag(parsed.flags, 'profile')) ?? 'core';
  const dryRun = Boolean(parsed.flags['dry-run']);
  const force = Boolean(parsed.flags.force);
  const uninstall = Boolean(parsed.flags.uninstall);
  const globalOnly = Boolean(parsed.flags['global-only']);
  const fromSource = getStringFlag(parsed.flags, 'from');
  const branch = getStringFlag(parsed.flags, 'branch');
  const preferBinary = Boolean(parsed.flags['prefer-binary']);
  const noPath = Boolean(parsed.flags['no-path']);

  // 若处于 `--dry-run`、`--uninstall` 或 `--global-only`，仅对账全局用户目录 Skills（完全向后兼容原契约）
  if (dryRun || uninstall || globalOnly) {
    const prevSkip = process.env.SDD_SKIP_GLOBAL_SKILLS;
    delete process.env.SDD_SKIP_GLOBAL_SKILLS;
    const res = installGlobalSkills(customHome || undefined, {
      profile,
      dryRun,
      force,
      uninstall,
    });
    if (prevSkip !== undefined) process.env.SDD_SKIP_GLOBAL_SKILLS = prevSkip;

    printOutput(
      asJson,
      { ok: true, dryRun, profile, ...res },
      [
        `[SDD Install${dryRun ? ' (DRY-RUN)' : ''}] Synced ${res.installedSkillNames.length} global SDD skills (${profile} profile).`,
        ...(res.globalSkillDirs.length > 0
          ? [`  Global Skill Directories: ${res.globalSkillDirs.join(', ')}`]
          : ['  (Skipped in isolated environment)']),
      ].join('\n')
    );
    process.exitCode = 0;
    return;
  }

  // 完整引擎安装：将可执行程序与运行时安装至 `C:\Users\<user>\.sdd\bin`（`~/.sdd/bin`），并同步全局 Skills
  const runtimeRes = installOrUpgradeRuntimeHome({
    action: 'install',
    customHome,
    fromSource,
    branch,
    preferBinary,
    syncProjects: false,
    force,
    skipPathModification: noPath,
  });

  const prevSkip = process.env.SDD_SKIP_GLOBAL_SKILLS;
  delete process.env.SDD_SKIP_GLOBAL_SKILLS;
  const globalRes = installGlobalSkills(customHome ? runtimeRes.sddHome : undefined, {
    profile,
    force,
  });
  if (prevSkip !== undefined) process.env.SDD_SKIP_GLOBAL_SKILLS = prevSkip;

  const lines = [
    `[SDD Install] Installed SDD v${runtimeRes.version}${runtimeRes.commitSha ? ` (${runtimeRes.commitSha})` : ''} [${runtimeRes.mode}]`,
    `  • Runtime Home    : ${runtimeRes.sddHome} (outside user repos — zero project code clutter)`,
    `  • CLI Executable  : ${runtimeRes.executablePath}`,
    `  • Install Source  : ${runtimeRes.source}`,
    `  • User PATH       : ${runtimeRes.pathUpdated ? `Added ${runtimeRes.binDir} (open a new terminal if needed)` : runtimeRes.onCurrentPath ? 'Already on PATH ✓' : `Add ${runtimeRes.binDir} to PATH`}`,
    `  • Next in Project : cd <your-project> && sdd init --tools copilot   (or claude, cursor, omp, codex, codebuddy, trae)`,
    `  • Future Upgrades : sdd upgrade`,
  ];

  printOutput(
    asJson,
    {
      ...runtimeRes,
      profile,
      globalSkillDirs: globalRes.globalSkillDirs,
      installedSkillNames: globalRes.installedSkillNames,
      planEntries: globalRes.planEntries,
    },
    lines.join('\n')
  );
  process.exitCode = 0;
}

export function handleUpgradeCommand(parsed               , asJson         )       {
  const customHome = getStringFlag(parsed.flags, 'home');
  const fromSource = getStringFlag(parsed.flags, 'from');
  const branch = getStringFlag(parsed.flags, 'branch');
  const preferBinary = Boolean(parsed.flags['prefer-binary']);
  const force = Boolean(parsed.flags.force);
  const noPath = Boolean(parsed.flags['no-path']);
  const syncProjects = !Boolean(parsed.flags['no-sync-projects']);

  const upgradeRes = installOrUpgradeRuntimeHome({
    action: 'upgrade',
    customHome,
    fromSource,
    branch,
    preferBinary,
    syncProjects,
    force,
    skipPathModification: noPath,
  });

  if (!customHome) {
    const prevSkip = process.env.SDD_SKIP_GLOBAL_SKILLS;
    delete process.env.SDD_SKIP_GLOBAL_SKILLS;
    installGlobalSkills(undefined, { force });
    if (prevSkip !== undefined) process.env.SDD_SKIP_GLOBAL_SKILLS = prevSkip;
  }

  const fromVerLabel = upgradeRes.previousVersion
    ? `v${upgradeRes.previousVersion}${upgradeRes.previousCommitSha ? ` (${upgradeRes.previousCommitSha})` : ''}`
    : '(fresh)';
  const toVerLabel = `v${upgradeRes.version}${upgradeRes.commitSha ? ` (${upgradeRes.commitSha})` : ''}`;

  const lines = [
    `[SDD Upgrade] ${fromVerLabel} -> ${toVerLabel} [${upgradeRes.mode}]`,
    `  • Runtime Home    : ${upgradeRes.sddHome}`,
    `  • CLI Executable  : ${upgradeRes.executablePath}`,
    `  • Synced Projects : ${upgradeRes.syncedProjects.length} registered project(s)`,
    ...upgradeRes.syncedProjects.map((p) =>
      p.ok
        ? `    ✓ ${p.projectRoot} [tools: ${p.configuredTools.join(', ') || 'none'}${p.keptUserModifiedCount > 0 ? `, preserved ${p.keptUserModifiedCount} user-edited` : ''}]`
        : `    ✗ ${p.projectRoot} (${p.error})`
    ),
  ];

  printOutput(asJson, upgradeRes, lines.join('\n'));
  process.exitCode = 0;
}

export function handleSetupPromptCommand(parsed               , asJson         )       {
  const gitUrl = getStringFlag(parsed.flags, 'git-url') ?? getStringFlag(parsed.flags, 'from');
  const promptText = renderAiSetupPrompt({ gitUrl });
  printOutput(asJson, { ok: true, prompt: promptText }, promptText);
  process.exitCode = 0;
}

export function handleInitCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  const projectName = getStringFlag(parsed.flags, 'name') ?? getStringFlag(parsed.flags, 'project');
  const trackRaw = getStringFlag(parsed.flags, 'track')                         ;
  if (trackRaw && !VALID_TRACKS.includes(trackRaw)) {
    throw new SddCliError(
      'INVALID_TRACK',
      `Invalid track "${trackRaw}". Must be fast, standard, or epic.`,
      { target: trackRaw, fix: 'sdd init --track standard' }
    );
  }

  const hostsRaw = getStringFlag(parsed.flags, 'hosts');
  const toolsRaw = getStringFlag(parsed.flags, 'tools');
  let hosts                        ;
  let toolsOption = toolsRaw;

  if (hostsRaw && !toolsOption) {
    const requested = hostsRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const allLegacy = requested.every((h) => VALID_HOSTS.includes(h            ));
    if (allLegacy) {
      hosts = requested              ;
    } else {
      toolsOption = hostsRaw;
    }
  }

  const langRaw = getStringFlag(parsed.flags, 'lang') ?? getStringFlag(parsed.flags, 'language');
  let artifactLanguage                              ;
  if (langRaw !== undefined) {
    if (langRaw !== 'zh-CN' && langRaw !== 'en') {
      throw new SddCliError(
        'INVALID_LANGUAGE',
        `Invalid language "${langRaw}". Must be zh-CN or en.`,
        { target: langRaw, fix: 'sdd init --lang zh-CN' }
      );
    }
    artifactLanguage = langRaw;
  }

  const profile = parseProfileFlag(getStringFlag(parsed.flags, 'profile'));
  const delivery = parseDeliveryFlag(getStringFlag(parsed.flags, 'delivery'));
  const scopeRaw = getStringFlag(parsed.flags, 'scope');
  if (scopeRaw && scopeRaw !== 'project' && scopeRaw !== 'global') {
    throw new SddCliError(
      'INVALID_SCOPE',
      `Invalid --scope "${scopeRaw}". Expected "project" or "global".`,
      { target: scopeRaw, fix: 'sdd init --scope project' }
    );
  }

  const dryRun = Boolean(parsed.flags['dry-run']);
  const force = Boolean(parsed.flags.force);
  const uninstall = Boolean(parsed.flags.uninstall);
  const portableLauncher = Boolean(parsed.flags['portable-launcher']);
  const customHome = getStringFlag(parsed.flags, 'home');

  const result = initWorkspace(projectRoot, {
    projectName,
    defaultTrack: trackRaw,
    hosts,
    tools: toolsOption,
    artifactLanguage,
    profile,
    delivery,
    scope: scopeRaw                                    ,
    dryRun,
    force,
    uninstall,
    portableLauncher,
    customHome,
  });

  const actionHeadline = uninstall
    ? 'Uninstalled managed SDD host files'
    : result.createdNew
      ? 'Initialized new .sdd/ workspace'
      : 'Updated existing .sdd/ workspace';

  const humanLines = [
    `[SDD Init${dryRun ? ' (DRY-RUN)' : ''}] ${actionHeadline} for "${result.config.projectName}" (lang: ${result.config.artifactLanguage ?? 'en'}, profile: ${result.config.profile ?? 'core'}).`,
    ...(result.hostAdapt.configuredTools.length > 0
      ? [`  Configured AI Tools: ${result.hostAdapt.configuredTools.join(', ')}`]
      : ['  Configured AI Tools: (zero repo clutter — `.sdd/` only; pass `--tools claude,omp,cursor` to generate project commands)']),
    ...(result.hostAdapt.keptUserModifiedFiles.length > 0
      ? [`  Protected User-Modified Files (${result.hostAdapt.keptUserModifiedFiles.length}): ${result.hostAdapt.keptUserModifiedFiles.join(', ')}`]
      : []),
    ...(result.hostAdapt.invocationHints.length > 0
      ? ['  Quick Start in Your AI Assistant:', ...result.hostAdapt.invocationHints]
      : []),
  ];

  printOutput(
    asJson,
    {
      ok: true,
      code: uninstall ? 'UNINSTALLED' : result.createdNew ? 'INITIALIZED' : 'UPDATED',
      dryRun,
      uninstall,
      createdNew: result.createdNew,
      config: result.config,
      installedSkills: result.hostAdapt.installedSkills,
      updatedHostFiles: result.hostAdapt.updatedHostFiles,
      keptUserModifiedFiles: result.hostAdapt.keptUserModifiedFiles,
      planEntries: result.hostAdapt.planEntries,
      invocationHints: result.hostAdapt.invocationHints,
      launcherPath: result.hostAdapt.launcherPath,
      globalSkillDirs: result.hostAdapt.globalSkillDirs,
    },
    humanLines.join('\n')
  );
  process.exitCode = 0;
}

export function handleUpdateCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  const customHome = getStringFlag(parsed.flags, 'home');
  const dryRun = Boolean(parsed.flags['dry-run']);
  const force = Boolean(parsed.flags.force);

  // `sdd update --all`：无需进入具体项目目录，一键批量刷新 `projects.json` 中记录的全部本机项目！
  if (Boolean(parsed.flags.all)) {
    const synced = syncAllKnownProjectsWithRuntime({
      customHome,
      force,
      dryRun,
    });
    printOutput(
      asJson,
      { ok: true, all: true, dryRun, syncedProjects: synced },
      [
        `[SDD Update --all${dryRun ? ' (DRY-RUN)' : ''}] Refreshed ${synced.length} registered project(s):`,
        ...synced.map((p) =>
          p.ok
            ? `  ✓ ${p.projectRoot} (${p.configuredTools.join(', ') || 'no project tools'})`
            : `  ✗ ${p.projectRoot}: ${p.error}`
        ),
      ].join('\n')
    );
    process.exitCode = synced.some((p) => !p.ok) ? 2 : 0;
    return;
  }

  const cfg = readProjectConfig(projectRoot);
  const toolsRaw = getStringFlag(parsed.flags, 'tools');
  const effectiveTools =
    toolsRaw ?? (cfg.aiTools && cfg.aiTools.length > 0 ? cfg.aiTools.join(',') : undefined);
  const profile = parseProfileFlag(getStringFlag(parsed.flags, 'profile')) ?? cfg.profile ?? 'core';
  const delivery = parseDeliveryFlag(getStringFlag(parsed.flags, 'delivery')) ?? cfg.delivery ?? 'both';
  const portableLauncher = Boolean(parsed.flags['portable-launcher']);

  const adapt = installHostAdapters(projectRoot, cfg.hosts ?? [], effectiveTools, {
    profile,
    delivery,
    dryRun,
    force,
    portableLauncher,
  });

  if (!dryRun) {
    if (adapt.configuredTools.length > 0) {
      cfg.aiTools = adapt.configuredTools;
    }
    cfg.profile = profile;
    cfg.delivery = delivery;
    writeProjectConfig(projectRoot, cfg);
    rememberKnownProject(projectRoot, customHome);
  }

  printOutput(
    asJson,
    {
      ok: true,
      dryRun,
      profile,
      delivery,
      configuredTools: adapt.configuredTools,
      updatedHostFiles: adapt.updatedHostFiles,
      keptUserModifiedFiles: adapt.keptUserModifiedFiles,
      planEntries: adapt.planEntries,
      invocationHints: adapt.invocationHints,
    },
    [
      `[SDD Update${dryRun ? ' (DRY-RUN)' : ''}] Reconciled skills & commands (${profile} profile, ${delivery} delivery) for: ${adapt.configuredTools.join(', ') || '(global skills only)'}.`,
      ...(adapt.keptUserModifiedFiles.length > 0
        ? [`  ✓ Preserved ${adapt.keptUserModifiedFiles.length} user-edited file(s): ${adapt.keptUserModifiedFiles.join(', ')}`]
        : []),
      ...adapt.invocationHints,
    ].join('\n')
  );
  process.exitCode = 0;
}

export function handleDoctorCommand(projectRoot        , asJson         )       {
  const [major] = process.versions.node.split('.').map(Number);
  const nodeOk = major >= 18;
  const initialized = existsSync(getConfigPath(projectRoot));
  const gitState = inspectGitModifiedFiles(projectRoot);
  const cfg = initialized ? readProjectConfig(projectRoot) : null;
  const specs = initialized ? listLivingSpecs(projectRoot) : [];
  const changes = initialized ? listWorkspaceChanges(projectRoot, false) : [];
  const diagnostics                  = [];
  if (!nodeOk) {
    diagnostics.push({
      severity: 'error',
      code: 'UNSUPPORTED_NODE_VERSION',
      message: `Node.js v${process.versions.node} is unsupported; >=18.0.0 LTS is required.`,
      fix: 'Upgrade Node.js to >=20 LTS',
    });
  }

  if (!initialized) {
    diagnostics.push({
      severity: 'warning',
      code: 'WORKSPACE_UNINITIALIZED',
      message: 'Workspace .sdd/ is not initialized in this repository.',
      fix: 'sdd init',
    });
  }

  let crossRepoRefs                         = [];
  if (cfg) {
    const lcCheck = validateLifecycleConfig(cfg.lifecycle);
    if (lcCheck.status === 'invalid') {
      for (const issue of lcCheck.issues) {
        diagnostics.push({
          severity: 'error',
          code: 'INVALID_LIFECYCLE_CONFIG',
          message: issue,
          target: '.sdd/config.json#lifecycle',
        });
      }
    }
    crossRepoRefs = resolveCrossRepoReferences(projectRoot, cfg.references);
    for (const ref of crossRepoRefs) {
      if (!ref.available) {
        diagnostics.push({
          severity: 'warning',
          code: 'UNAVAILABLE_CROSS_REPO_REF',
          message: `Cross-repo reference "${ref.id}" path does not exist (${ref.resolvedSpecsRoot}).`,
          target: ref.path,
        });
      }
    }
    for (const conflict of detectParallelChangeConflicts(projectRoot)) {
      diagnostics.push({
        severity: 'warning',
        code: 'PARALLEL_CHANGE_CONFLICT',
        message: conflict.detail,
      });
    }
  }

  const hasError = diagnostics.some((d) => d.severity === 'error');
  const healthy = nodeOk && initialized && !hasError;
  const activeEntry = changes.find((c) => c.isActive) ?? null;

  const sddHome = getGlobalSddHome();
  const installManifest = readInstallManifest();
  const knownProjects = readKnownProjects();
  const standalone = isStandaloneBinaryRuntime();

  const docPayload = {
    ok: true,
    version: PACKAGE_VERSION,
    standalone,
    sddHome,
    installChannel: installManifest?.mode ?? null,
    knownProjectCount: knownProjects.length,
    healthy,
    nodeVersion: process.versions.node,
    nodeSupported: nodeOk,
    initialized,
    gitAvailable: gitState.available,
    configuredTools: cfg?.aiTools ?? [],
    activeChangeId: activeEntry?.id ?? cfg?.activeChangeId ?? null,
    activeChangeCount: changes.length,
    livingSpecCount: specs.length,
    referencedRepos: crossRepoRefs.map((r) => ({
      id: r.id,
      path: r.path,
      available: r.available,
      specCount: r.specs.length,
    })),
    diagnostics,
    supportedToolIds: AI_TOOL_REGISTRY.map((t) => t.id),
  };

  const docText = [
    `[SDD Doctor v${PACKAGE_VERSION}] Status: ${healthy ? 'HEALTHY ✓' : 'ATTENTION !'}`,
    `  • Runtime Engine  : ${standalone ? 'Standalone Binary (zero Node dependency)' : `Node.js v${process.versions.node}`} | Home: ${sddHome}${installManifest ? ` [${installManifest.mode}]` : ''}`,
    `  • Workspace .sdd/ : ${initialized ? 'Initialized' : 'Not initialized (run `sdd init --tools <ide>`)'}`,
    `  • Git Repository  : ${gitState.available ? 'Available' : 'Absent (using bounded local snapshot fallback)'}`,
    `  • Configured Tools: ${(cfg?.aiTools ?? []).length > 0 ? cfg .aiTools .join(', ') : '(global skills / none in repo)'}`,
    `  • Active Changes  : ${changes.length} | Living Specs (.sdd/specs/): ${specs.length} | Known Machine Projects: ${knownProjects.length}`,
    ...(crossRepoRefs.length > 0
      ? [`  • Cross-Repo Refs : ${crossRepoRefs.map((r) => `${r.id}:${r.available ? `${r.specs.length} specs` : 'MISSING'}`).join(', ')}`]
      : []),
    ...diagnostics.map(
      (d) => `  • [${d.severity.toUpperCase()}] ${d.code}: ${d.message}${d.fix ? `\n    Fix: ${d.fix}` : ''}`
    ),
  ].join('\n');

  printOutput(asJson, docPayload, docText);
  process.exitCode = hasError ? 2 : 0;
}
