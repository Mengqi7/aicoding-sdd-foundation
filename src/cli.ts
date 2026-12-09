#!/usr/bin/env node
/**
 * @file src/cli.ts
 * @description Unified CLI entry point for `aicoding-sdd-foundation` (`sdd init / start / next / check / note / advance`).
 *              Supports both human-friendly terminal output and `--json` structured output.
 *              Exit codes: 0 = OK, 1 = Error, 2 = Attention (waiting human approval or soft check warning).
 */

import { resolve } from 'node:path';
import {
  VALID_HOSTS,
  VALID_STAGES,
  VALID_TRACKS,
  type ActionPacket,
  type ArtifactLanguage,
  type CheckReport,
  type HostType,
  type StageName,
  type TrackType,
} from './core/schema.ts';
import {
  initWorkspace,
  readChangeState,
  startOrSwitchChange,
  writeChangeState,
} from './core/workspace.ts';
import { installGlobalSkills } from './adapters/hostAdapter.ts';
import { advanceWorkflow, computeActionPacket } from './core/navigator.ts';
import { runSoftCheck } from './core/checker.ts';

interface ParsedCliArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedCliArgs {
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'help';
  const rest = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        flags[key] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const nextVal = rest[i + 1];
        if (nextVal !== undefined && !nextVal.startsWith('--')) {
          flags[key] = nextVal;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return { command, positionals, flags };
}

function getStringFlag(
  flags: Record<string, string | boolean>,
  name: string
): string | undefined {
  const val = flags[name];
  return typeof val === 'string' ? val : undefined;
}


function formatActionPacketHuman(packet: ActionPacket, headerNote?: string): string {
  const lines: string[] = [];
  if (headerNote) {
    lines.push(`==> ${headerNote}`);
  }
  lines.push(
    `[SDD] Change: ${packet.changeId} | Track: ${packet.track} | Phase: ${packet.activePhase} | Stage: ${packet.stage} (${packet.approvalStatus})`
  );
  const { currentPhase, allRegistered } = packet.taskProgress;
  lines.push(
    `[Progress] 本期 ${currentPhase.done}/${currentPhase.registered} | 全部已登记 ${allRegistered.done}/${allRegistered.registered} | 产物语言 ${packet.artifactLanguage}`
  );
  if (packet.activeTask) {
    lines.push(
      `[Task] ${packet.activeTask.id}: ${packet.activeTask.title} | Step: ${packet.activeTask.currentSubStep} | Scope: ${packet.activeTask.writeScope.join(', ')}`
    );
  }
  if (packet.activeSkillPaths.length > 0) {
    lines.push(`[Load Skills] ${packet.activeSkillPaths.join(', ')}`);
  }
  if (packet.requiredContextFiles.length > 0) {
    lines.push(`[Read Context] ${packet.requiredContextFiles.join(', ')}`);
  }
  lines.push(`[Next Action] ${packet.instruction}`);
  if (packet.activeSkillProtocol) {
    lines.push(
      `\n==================== [SDD 内置阶段专家执行规程 (自动注入)] ====================\n${packet.activeSkillProtocol}\n===============================================================================`
    );
  }
  return lines.join('\n');
}

function formatCheckReportHuman(report: CheckReport): string {
  const lines: string[] = [];
  lines.push(
    `[SDD Check] Change: ${report.changeId} | Stage: ${report.stage} | Status: ${report.ok ? 'PASS' : 'ATTENTION'}`
  );
  if (report.issues.length === 0) {
    lines.push('  ✓ 所有阶段产物与修改范围检查通过。');
  } else {
    for (const issue of report.issues) {
      lines.push(
        `  [${issue.level.toUpperCase()}: ${issue.code}] ${issue.message}\n    -> 建议: ${issue.suggestion}`
      );
    }
  }
  return lines.join('\n');
}

function printOutput(
  asJson: boolean,
  jsonPayload: unknown,
  humanText: string
): void {
  if (asJson) {
    process.stdout.write(JSON.stringify(jsonPayload) + '\n');
  } else {
    process.stdout.write(humanText + '\n');
  }
}

function runCli(): void {
  const { command, positionals, flags } = parseArgs(process.argv.slice(2));
  const asJson = Boolean(flags.json);
  const projectRoot = resolve(getStringFlag(flags, 'root') ?? process.cwd());

  try {
    switch (command) {
      case 'install': {
        const globalRes = installGlobalSkills();
        const installMsg = [
          `[SDD Global Install] 插件已封装安装完毕（黑盒模式：10 个内部阶段专家协议已封装在 CLI 内部，对用户只暴露唯一公开入口）：`,
          ...globalRes.globalSkillDirs.map((d) => `  ✓ 全局唯一公开入口 Skill: ${d}/sdd/SKILL.md`),
          `  ✓ 在任意业务项目中只需运行 \`sdd init\`，只会在该项目下生成唯一目录 \`.sdd/\`！`,
        ].join('\n');
        printOutput(
          asJson,
          {
            ok: true,
            command: 'install',
            globalSkillDirs: globalRes.globalSkillDirs,
            installedSkills: globalRes.installedSkillNames,
          },
          installMsg
        );
        process.exitCode = 0;
        break;
      }

      case 'init': {
        const projectName = getStringFlag(flags, 'project');
        const language = getStringFlag(flags, 'lang');
        if (flags.lang !== undefined && language !== 'zh-CN' && language !== 'en') {
          throw new Error('INVALID_ARTIFACT_LANGUAGE: --lang must be zh-CN or en.');
        }
        const trackRaw = getStringFlag(flags, 'track') as TrackType | undefined;
        if (trackRaw && !VALID_TRACKS.includes(trackRaw)) {
          throw new Error(`INVALID_TRACK: "${trackRaw}". Must be fast, standard, or epic.`);
        }
        const hostsRaw = getStringFlag(flags, 'hosts');
        const hosts = hostsRaw
          ? (hostsRaw
              .split(',')
              .map((s) => s.trim())
              .filter((h) => VALID_HOSTS.includes(h as HostType)) as HostType[])
          : undefined;

        const { config, createdNew, hostAdapt } = initWorkspace(projectRoot, {
          projectName,
          defaultTrack: trackRaw,
          hosts,
          artifactLanguage: language as ArtifactLanguage | undefined,
        });

        const initSummary = [
          `[SDD Init] Workspace ${createdNew ? 'initialized' : 'updated'} at ${projectRoot} (project: ${config.projectName}, track: ${config.defaultTrack}).`,
          `  ✓ Project Directory Created: .sdd/ (零污染模式：项目根目录仅生成唯一一个 .sdd/ 文件夹)`,
          `  ✓ Public Entry Skill Registered: ${hostAdapt.globalSkillDirs.map((d) => `${d}/sdd/SKILL.md`).join(', ')} (内部 10 个阶段子 Skill 已黑盒封装在 CLI 内，按阶段动态下发)`,
          ...(hostAdapt.updatedHostFiles.length > 0
            ? [`  ✓ Optional Host Adapters: ${hostAdapt.updatedHostFiles.join(', ')}`]
            : []),
          `  ✓ Ready-to-run SDD Commands in this project:`,
          `      1. sdd start "<需求标题>"        (开启新需求变更并生成 .sdd/changes/<id>/01-explore-and-req.md)`,
          `      2. sdd next                     (查询当前阶段、需加载的全局 Skill 与最小上下文切片)`,
          `      3. sdd check [--run-verify]     (检查阶段产物完整性、RTM 需求覆盖率与 Git 越界雷达)`,
          `      4. sdd note --decision "..."    (记录架构决策或 --dead-end 踩坑死路到 context-digest.md)`,
          `      5. sdd advance [--approve]      (推进阶段或任务卡微循环 code -> test -> review)`,
        ].join('\n');

        printOutput(
          asJson,
          {
            ok: true,
            command: 'init',
            code: createdNew ? 'INITIALIZED' : 'UPDATED',
            root: projectRoot,
            config,
            hostAdapt,
          },
          initSummary
        );
        process.exitCode = 0;
        break;
      }

      case 'start': {
        const switchTo = getStringFlag(flags, 'switch');
        const changeId = getStringFlag(flags, 'id');
        const trackRaw = getStringFlag(flags, 'track') as TrackType | undefined;
        if (trackRaw && !VALID_TRACKS.includes(trackRaw)) {
          throw new Error(`INVALID_TRACK: "${trackRaw}". Must be fast, standard, or epic.`);
        }
        const title = positionals.join(' ').trim() || getStringFlag(flags, 'title');

        const state = startOrSwitchChange(projectRoot, {
          title,
          changeId,
          track: trackRaw,
          switchTo,
        });
        const packet = computeActionPacket(projectRoot, state);

        printOutput(
          asJson,
          packet,
          formatActionPacketHuman(
            packet,
            switchTo
              ? `已切换活动变更至 [${state.changeId}]`
              : `已开启变更 [${state.changeId}: ${state.title}]`
          )
        );
        process.exitCode = 0;
        break;
      }

      case 'next':
      case 'status': {
        const changeId = getStringFlag(flags, 'change');
        const state = readChangeState(projectRoot, changeId);
        const packet = computeActionPacket(projectRoot, state);
        printOutput(asJson, packet, formatActionPacketHuman(packet));
        process.exitCode = 0;
        break;
      }

      case 'check': {
        const changeId = getStringFlag(flags, 'change');
        const runVerify = Boolean(flags['run-verify']);
        const { report, exitCode } = runSoftCheck(projectRoot, {
          changeId,
          runVerify,
        });
        printOutput(asJson, report, formatCheckReportHuman(report));
        process.exitCode = exitCode;
        break;
      }

      case 'note': {
        const changeId = getStringFlag(flags, 'change');
        const decision = getStringFlag(flags, 'decision');
        const deadEnd = getStringFlag(flags, 'dead-end');
        const handoff = getStringFlag(flags, 'handoff');

        if (!decision && !deadEnd && !handoff) {
          throw new Error(
            'MISSING_NOTE_CONTENT: Provide at least one of --decision, --dead-end, or --handoff.'
          );
        }

        const state = readChangeState(projectRoot, changeId);
        writeChangeState(projectRoot, state, { decision, deadEnd, handoff });

        printOutput(
          asJson,
          {
            ok: true,
            command: 'note',
            changeId: state.changeId,
            recorded: {
              decision: Boolean(decision),
              deadEnd: Boolean(deadEnd),
              handoff: Boolean(handoff),
            },
          },
          `[SDD Note] 已将工程记忆追加至 .sdd/changes/${state.changeId}/context-digest.md。`
        );
        process.exitCode = 0;
        break;
      }

      case 'advance': {
        const changeId = getStringFlag(flags, 'change');
        const approve = Boolean(flags.approve);
        const nextPhase = Boolean(flags['next-phase']);
        const skipTo = getStringFlag(flags, 'skip-to') as StageName | undefined;
        const backTo = getStringFlag(flags, 'back-to') as StageName | undefined;
        const reason = getStringFlag(flags, 'reason');

        if (skipTo && !VALID_STAGES.includes(skipTo)) {
          throw new Error(`INVALID_STAGE: "${skipTo}".`);
        }
        if (backTo && !VALID_STAGES.includes(backTo)) {
          throw new Error(`INVALID_STAGE: "${backTo}".`);
        }

        const res = advanceWorkflow(projectRoot, {
          changeId,
          approve,
          nextPhase,
          skipTo,
          backTo,
          reason,
        });

        printOutput(
          asJson,
          res,
          formatActionPacketHuman(res.packet, res.message)
        );
        process.exitCode = res.exitCode;
        break;
      }

      case 'help':
      case '--help':
      case '-h': {
        const helpText = `SDD Lightweight Harness CLI (aicoding-sdd-foundation)
Usage:
  sdd init [--project <name>] [--track <fast|standard|epic>] [--lang <zh-CN|en>] [--hosts <claude,codex,cursor,copilot>] [--json]
  sdd start "<title>" [--id <change-id>] [--track <fast|standard|epic>] [--switch <change-id>] [--json]
  sdd next [--change <change-id>] [--json]
  sdd check [--run-verify] [--change <change-id>] [--json]
  sdd note [--decision "..."] [--dead-end "..."] [--handoff "..."] [--change <change-id>] [--json]
  sdd advance [--approve] [--next-phase] [--skip-to <stage>] [--back-to <stage>] [--reason "..."] [--change <change-id>] [--json]`;
        printOutput(asJson, { ok: true, command: 'help', usage: helpText }, helpText);
        process.exitCode = 0;
        break;
      }

      default: {
        printOutput(
          asJson,
          { ok: false, command, code: 'INVALID_COMMAND', message: `Unknown command: ${command}` },
          `[SDD Error] Unknown command "${command}". Run "sdd help" for usage.`
        );
        process.exitCode = 1;
        break;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = message.includes(':') ? message.split(':')[0].trim() : 'CLI_ERROR';
    printOutput(
      asJson,
      { ok: false, command, code, message },
      `[SDD Error] ${message}`
    );
    process.exitCode = 1;
  }
}

runCli();
