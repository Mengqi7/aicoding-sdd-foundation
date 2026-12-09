#!/usr/bin/env node
/**
 * @file src/cli/index.ts
 * @description SDD 模块化声明式 CLI 路由总入口（落实 `CAP-000`、`CAP-002`、`CAP-004`）：
 *              1. 零外部依赖静态模块图：Node >=18/20 下冷启动 <10ms，同时对 `bun build --compile` 100% 静态可追踪；
 *              2. 自动调用 `resolveProjectRoot` 向上定位最近 `.sdd/`（遇 `.git` 封顶保护嵌套 Worktree）；
 *              3. 异常路径统一由 `emitCliError` 兜底，确保 `--json` 下 stdout 100% 仅输出唯一合法 JSON 且带 `diagnostic.fix`。
 */

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGE_VERSION } from '../generated/assets.js';
import {
  handleDoctorCommand,
  handleInitCommand,
  handleInstallCommand,
  handleSetupPromptCommand,
  handleUpdateCommand,
  handleUpgradeCommand,
} from '../commands/setup.js';
import {
  handleArchiveCommand,
  handleCheckCommand,
  handleListCommand,
  handleShowCommand,
  handleSyncCommand,
} from '../commands/specsAndCheck.js';
import {
  handleAdvanceCommand,
  handleDoneCommand,
  handleInstructionsCommand,
  handleNoteCommand,
  handleProposeCommand,
  handleRevertCardCommand,
  handleStartCommand,
  handleStatusOrNextCommand,
} from '../commands/workflow.js';
import { realpathNativeSafe, resolveProjectRoot } from '../core/rootResolver.js';
import { isStandaloneBinaryRuntime } from '../core/runtimeHome.js';
import { SddCliError } from '../core/schema.js';
import {
  CLI_COMMAND_SPECS,
  getStringFlag,
  parseArgs,
} from './args.js';
import { emitCliError, printOutput } from './output.js';

function renderHelpText()         {
  const cmdLines = CLI_COMMAND_SPECS.map((spec) => {
    const aliasHint = spec.aliases?.length ? ` (aliases: ${spec.aliases.join(', ')})` : '';
    return `  ${spec.usage}\n      ${spec.summary}${aliasHint}`;
  });

  return [
    `aicoding-sdd-foundation v${PACKAGE_VERSION} — Spec-Driven Development Engine & Quality Guardrails`,
    '',
    'Commands (runs from any project subdirectory; auto-discovers nearest .sdd/ within Git worktree):',
    ...cmdLines,
    '',
    'Global Options:',
    '  --root <dir>     Explicitly target a project root directory',
    '  --json           Emit strict single-JSON machine output on stdout',
    '  --version, -v    Print installed CLI version',
    '  --help, -h       Show command help',
  ].join('\n');
}

/**
 * 执行 CLI 主流程（支持被 `bin/sdd.mjs`、`src/cli.ts` 或编程式调用驱动）。
 */
export function runCli(argv           = process.argv.slice(2))       {
  const parsed = parseArgs(argv);
  const asJson = Boolean(parsed.flags.json);

  if (parsed.flags['no-color']) {
    process.env.NO_COLOR = '1';
  }

  try {
    if (parsed.flags.version || parsed.command === 'version') {
      const standalone = isStandaloneBinaryRuntime();
      const runtimeLabel = standalone ? 'standalone' : `node ${process.versions.node}`;
      printOutput(
        asJson,
        { ok: true, version: PACKAGE_VERSION, standalone, nodeVersion: process.versions.node },
        `aicoding-sdd-foundation v${PACKAGE_VERSION} (${runtimeLabel})`
      );
      process.exitCode = 0;
      return;
    }

    if (!parsed.command || parsed.command === 'help' || Boolean(parsed.flags.help)) {
      const helpText = renderHelpText();
      printOutput(
        asJson,
        { ok: true, version: PACKAGE_VERSION, commands: CLI_COMMAND_SPECS, help: helpText },
        helpText
      );
      process.exitCode = 0;
      return;
    }

    if (parsed.command === 'install') {
      handleInstallCommand(parsed, asJson);
      return;
    }
    if (parsed.command === 'upgrade' || parsed.command === 'self-update') {
      handleUpgradeCommand(parsed, asJson);
      return;
    }
    if (parsed.command === 'setup-prompt') {
      handleSetupPromptCommand(parsed, asJson);
      return;
    }

    const explicitRoot = getStringFlag(parsed.flags, 'root');
    const projectRoot =
      parsed.command === 'init' || (parsed.command === 'update' && Boolean(parsed.flags.all))
        ? realpathNativeSafe(explicitRoot ?? process.cwd())
        : resolveProjectRoot({ explicitRoot }).root;

    switch (parsed.command) {
      case 'init':
        handleInitCommand(projectRoot, parsed, asJson);
        return;
      case 'update':
        handleUpdateCommand(projectRoot, parsed, asJson);
        return;
      case 'doctor':
        handleDoctorCommand(projectRoot, asJson);
        return;
      case 'propose':
        handleProposeCommand(projectRoot, parsed, asJson);
        return;
      case 'start':
        handleStartCommand(projectRoot, parsed, asJson);
        return;
      case 'status':
      case 'next':
      case 'handoff':
        handleStatusOrNextCommand(projectRoot, parsed, asJson);
        return;
      case 'instructions':
        handleInstructionsCommand(projectRoot, parsed, asJson);
        return;
      case 'done':
        handleDoneCommand(projectRoot, parsed, asJson);
        return;
      case 'advance':
        handleAdvanceCommand(projectRoot, parsed, asJson);
        return;
      case 'revert-card':
        handleRevertCardCommand(projectRoot, parsed, asJson);
        return;
      case 'note':
        handleNoteCommand(projectRoot, parsed, asJson);
        return;
      case 'check':
      case 'validate':
        handleCheckCommand(projectRoot, parsed, asJson);
        return;
      case 'list':
        handleListCommand(projectRoot, parsed, asJson);
        return;
      case 'show':
        handleShowCommand(projectRoot, parsed, asJson);
        return;
      case 'sync':
        handleSyncCommand(projectRoot, parsed, asJson);
        return;
      case 'archive':
        handleArchiveCommand(projectRoot, parsed, asJson);
        return;
      default:
        throw new SddCliError(
          'INVALID_COMMAND',
          `Unknown command "${parsed.command}".`,
          {
            target: parsed.command,
            fix: 'sdd --help',
          }
        );
    }
  } catch (err) {
    emitCliError(asJson, err);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
