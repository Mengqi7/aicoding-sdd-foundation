#!/usr/bin/env node
/**
 * @file src/cli.ts
 * @description `aicoding-sdd-foundation` v3.0 统一 CLI 入口：融合 OpenSpec 极简流式交互、活体规格管理、
 *              21+ 主流 AI 宿主自动探测及单卡 `sha256` 快照与真测试护栏。
 *
 * 退出码约定（Exit Codes）：
 * - `0` (`EXIT_OK`)：命令正常执行通过。
 * - `1` (`EXIT_ERROR`)：非法命令、参数错误、未初始化或文件系统异常。
 * - `2` (`EXIT_ATTENTION`)：等待人类审核确认（`waiting_human_approval`）或触发质量/越界门禁拦截。
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  matchesWriteScope,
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
  getConfigPath,
  getDigestPath,
  initWorkspace,
  listWorkspaceChanges,
  readChangeState,
  readProjectConfig,
  startOrSwitchChange,
  writeChangeState,
} from './core/workspace.ts';
import {
  inspectDigestWaterline,
  renderHandoffCapsule,
  type HandoffDirtySummary,
} from './core/digest.ts';
import {
  archiveCompletedChange,
  listLivingSpecs,
  syncDeltaSpecsToMain,
} from './core/specs.ts';
import { detectNonGitModifiedFiles } from './core/snapshots.ts';
import { installGlobalSkills, installHostAdapters } from './adapters/hostAdapter.ts';
import { AI_TOOL_REGISTRY } from './adapters/toolRegistry.ts';
import {
  advanceWorkflow,
  completeTaskCardOneStep,
  computeActionPacket,
  proposeWorkflow,
} from './core/navigator.ts';
import { inspectGitModifiedFiles, runSoftCheck } from './core/checker.ts';

interface ParsedCliArgs {
  command: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

/** 纯布尔开关旗标白名单（防止布尔开关误吞后续位置参数，同时允许值参数以 `--` 开头） */
const BOOLEAN_FLAGS: Record<string, true> = {
  json: true,
  approve: true,
  'run-verify': true,
  'next-phase': true,
  force: true,
  slice: true,
  finish: true,
  specs: true,
  archived: true,
  all: true,
  help: true,
};

/** 解析命令行参数为结构化命令、位置参数与旗标字典 */
export function parseArgs(argv: string[]): ParsedCliArgs {
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'help';
  const rest = argv[0] && !argv[0].startsWith('-') ? argv.slice(1) : argv;
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token === '--') {
      positionals.push(...rest.slice(i + 1));
      break;
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=');
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const val = token.slice(eqIdx + 1);
        flags[key] = BOOLEAN_FLAGS[key] ? val !== 'false' : val;
      } else {
        const key = token.slice(2);
        if (BOOLEAN_FLAGS[key]) {
          flags[key] = true;
        } else if (i + 1 < rest.length) {
          flags[key] = rest[i + 1];
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === '-h') {
      flags.help = true;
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

/** 将 `ActionPacket` 渲染为清晰易读的终端文本格式 */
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
  if (packet.livingSpecs && packet.livingSpecs.length > 0) {
    lines.push(`[Living Specs] ${packet.livingSpecs.join(', ')}`);
  }
  if (packet.requiredContextFiles.length > 0) {
    lines.push(`[Read Context] ${packet.requiredContextFiles.join(', ')}`);
  }
  if (packet.contextSelectors && packet.contextSelectors.length > 0) {
    lines.push(`[Design Slice Selectors] ${packet.contextSelectors.join('  ')}`);
  }
  if (!packet.activeSkillProtocol && packet.activeSkillPaths.length > 0) {
    lines.push(`[Skill Reference] ${packet.activeSkillPaths.join(', ')}`);
  }
  lines.push(`[Next Action] ${packet.instruction}`);
  if (packet.designSlice) {
    lines.push(
      `\n==================== [02-design.md 当前任务卡契约切片] ====================\n${packet.designSlice}\n===========================================================================`
    );
  }
  if (packet.activeSkillProtocol) {
    lines.push(
      `\n==================== [SDD 内置阶段专家执行规程 (已自动内联，无需重复读取 SKILL.md)] ====================\n${packet.activeSkillProtocol}\n========================================================================================================`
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
    lines.push('  ✓ 所有阶段产物、需求覆盖与修改范围检查通过。');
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
          '[SDD Global Install] SDD v3.0 全局流式技能已安装完毕：',
          ...globalRes.globalSkillDirs.map((d) => `  ✓ 已同步全局目录: ${d}/sdd*/SKILL.md`),
          '  ✓ 支持在任意项目中运行 `sdd init` 自动适配 OMP / Claude / Codex / Cursor / Copilot / CodeBuddy / Trae 等 21+ 工具！',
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
        const toolsRaw = getStringFlag(flags, 'tools');
        const hostsRaw = getStringFlag(flags, 'hosts');
        const hosts = hostsRaw
          ? (hostsRaw
              .split(',')
              .map((s) => s.trim())
              .filter((h) => VALID_HOSTS.includes(h as HostType)) as HostType[])
          : undefined;
        // 若通过 `--hosts` 传入了新增的 21+ 工具 ID（如 `--hosts omp,codebuddy`），同样平滑转发给 tools 解析器
        const effectiveTools =
          toolsRaw ??
          (hostsRaw && (!hosts || hosts.length === 0) ? hostsRaw : undefined);

        const { config, createdNew, hostAdapt } = initWorkspace(projectRoot, {
          projectName,
          defaultTrack: trackRaw,
          hosts,
          tools: effectiveTools,
          artifactLanguage: language as ArtifactLanguage | undefined,
        });

        const initSummary = [
          `[SDD Init] Workspace ${createdNew ? 'initialized' : 'updated'} at ${projectRoot} (project: ${config.projectName}, track: ${config.defaultTrack}, lang: ${config.artifactLanguage ?? 'en'}).`,
          '  ✓ Workspace Layout: .sdd/specs/ (活体系统规格库) + .sdd/changes/ (增量变更流) + .sdd/bin/sdd.mjs (可移植启动器)',
          ...(hostAdapt.configuredTools.length > 0
            ? [`  ✓ Configured AI Tools (${hostAdapt.configuredTools.length}): ${hostAdapt.configuredTools.join(', ')}`]
            : ['  ✓ Zero-Pollution Mode: 未检测到项目内工具目录，仅生成 .sdd/（可随时通过 `sdd init --tools <tool|all>` 生成工具专属命令）']),
          ...hostAdapt.invocationHints,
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

      case 'update': {
        if (!existsSync(getConfigPath(projectRoot))) {
          throw new Error('SDD_NOT_INITIALIZED: Run "sdd init" first.');
        }
        const cfg = readProjectConfig(projectRoot);
        const explicitTools =
          getStringFlag(flags, 'tools') ??
          (cfg.aiTools && cfg.aiTools.length > 0 ? cfg.aiTools.join(',') : undefined);
        const hostAdapt = installHostAdapters(projectRoot, cfg.hosts ?? [], explicitTools);
        const msg = [
          `[SDD Update] 已刷新 ${projectRoot} 的技能与命令配置。`,
          ...(hostAdapt.configuredTools.length > 0
            ? [`  ✓ 已同步工具 (${hostAdapt.configuredTools.length}): ${hostAdapt.configuredTools.join(', ')}`]
            : []),
          ...hostAdapt.invocationHints,
        ].join('\n');
        printOutput(
          asJson,
          {
            ok: true,
            command: 'update',
            configuredTools: hostAdapt.configuredTools,
            updatedHostFiles: hostAdapt.updatedHostFiles,
            globalSkillDirs: hostAdapt.globalSkillDirs,
          },
          msg
        );
        process.exitCode = 0;
        break;
      }

      case 'propose': {
        const finish = Boolean(flags.finish);
        const changeId = getStringFlag(flags, 'id') ?? getStringFlag(flags, 'change');
        const specDomain = getStringFlag(flags, 'spec');
        const force = Boolean(flags.force);
        const reason = getStringFlag(flags, 'reason');
        const trackRaw = getStringFlag(flags, 'track') as TrackType | undefined;
        if (trackRaw && !VALID_TRACKS.includes(trackRaw)) {
          throw new Error(`INVALID_TRACK: "${trackRaw}". Must be fast, standard, or epic.`);
        }
        const title = positionals.join(' ').trim() || getStringFlag(flags, 'title');

        const res = proposeWorkflow(projectRoot, {
          title,
          changeId,
          track: trackRaw,
          specDomain,
          finish,
          force,
          reason,
        });

        printOutput(
          asJson,
          finish ? res : res.packet,
          formatActionPacketHuman(res.packet, res.message)
        );
        process.exitCode = res.exitCode;
        break;
      }

      case 'done': {
        const changeId = getStringFlag(flags, 'change');
        const taskId = positionals[0]?.trim() || getStringFlag(flags, 'task');
        const runVerify = Boolean(flags['run-verify']);
        const force = Boolean(flags.force);
        const reason = getStringFlag(flags, 'reason');

        const res = completeTaskCardOneStep(projectRoot, {
          changeId,
          taskId,
          runVerify,
          force,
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

      case 'list': {
        if (!existsSync(getConfigPath(projectRoot))) {
          throw new Error('SDD_NOT_INITIALIZED: Run "sdd init" first.');
        }
        if (Boolean(flags.specs)) {
          const specs = listLivingSpecs(projectRoot);
          const text =
            specs.length === 0
              ? '[SDD Specs] 当前 .sdd/specs/ 尚无已归档沉淀的领域规格。'
              : [
                  `[SDD Living Specs] 共 ${specs.length} 个领域规格：`,
                  ...specs.map(
                    (s) => `  • ${s.id.padEnd(20, ' ')} (${s.requirementCount} 项需求) — ${s.file}`
                  ),
                ].join('\n');
          printOutput(asJson, { ok: true, specs }, text);
          process.exitCode = 0;
          break;
        }

        const includeArchived = Boolean(flags.archived) || Boolean(flags.all);
        const changes = listWorkspaceChanges(projectRoot, includeArchived);
        const specs = listLivingSpecs(projectRoot);
        const textLines: string[] = [];
        if (changes.length === 0) {
          textLines.push('[SDD Changes] 当前没有进行中的变更（运行 `sdd propose "<标题>"` 开启新变更）。');
        } else {
          textLines.push(`[SDD Changes] 共 ${changes.length} 个变更：`);
          for (const c of changes) {
            const activeMark = c.isActive ? '*' : ' ';
            const archMark = c.archived ? ' [ARCHIVED]' : '';
            textLines.push(
              ` ${activeMark} ${c.id.padEnd(24, ' ')} | ${c.stage.padEnd(15, ' ')} | Tasks ${c.completedTasks}/${c.totalTasks} | ${c.title}${archMark}`
            );
          }
        }
        textLines.push(`[SDD Living Specs] .sdd/specs/ 已沉淀 ${specs.length} 个领域规格（加 --specs 查看详情）。`);
        printOutput(asJson, { ok: true, changes, livingSpecCount: specs.length }, textLines.join('\n'));
        process.exitCode = 0;
        break;
      }

      case 'show': {
        if (!existsSync(getConfigPath(projectRoot))) {
          throw new Error('SDD_NOT_INITIALIZED: Run "sdd init" first.');
        }
        const target = positionals[0]?.trim() || getStringFlag(flags, 'id');
        const specs = listLivingSpecs(projectRoot);
        const matchedSpec = target ? specs.find((s) => s.id === target) : undefined;
        if (matchedSpec) {
          const specContent = readFileSync(join(projectRoot, matchedSpec.file), 'utf8');
          printOutput(
            asJson,
            { ok: true, type: 'spec', spec: matchedSpec, content: specContent },
            specContent.trimEnd()
          );
          process.exitCode = 0;
          break;
        }

        const state = readChangeState(projectRoot, target);
        const packet = computeActionPacket(projectRoot, state);
        printOutput(
          asJson,
          { ok: true, type: 'change', state, packet },
          formatActionPacketHuman(packet, `变更详情 [${state.changeId}: ${state.title}]`)
        );
        process.exitCode = 0;
        break;
      }

      case 'sync': {
        const changeId = positionals[0]?.trim() || getStringFlag(flags, 'change');
        const syncRes = syncDeltaSpecsToMain(projectRoot, changeId);
        const msg = syncRes.specsUpdated
          ? `[SDD Sync] 已将增量规格合并至 .sdd/specs/（新增 ${syncRes.totals.added}，修改 ${syncRes.totals.modified}，移除 ${syncRes.totals.removed}）：\n` +
            syncRes.domains.map((d) => `  ✓ ${d.targetFile} (+${d.added} ~${d.modified} -${d.removed})`).join('\n')
          : '[SDD Sync] 未检测到需要更新的增量规格（specs/<domain>/spec.md）。';
        printOutput(asJson, { ok: true, command: 'sync', ...syncRes }, msg);
        process.exitCode = 0;
        break;
      }

      case 'archive': {
        const changeId = positionals[0]?.trim() || getStringFlag(flags, 'change');
        const force = Boolean(flags.force);
        const archRes = archiveCompletedChange(projectRoot, { changeId, force });
        const msg = [
          `[SDD Archive] 变更 [${archRes.changeId}] 已圆满归档至 ${archRes.archiveRelPath}/`,
          archRes.specSync.specsUpdated
            ? `  ✓ 活体规格库已同步更新：新增 ${archRes.specSync.totals.added}，修改 ${archRes.specSync.totals.modified}，移除 ${archRes.specSync.totals.removed}`
            : '  • 本次无新增领域增量规格合并',
          ...archRes.warnings.map((w) => `  ! 提示: ${w}`),
        ].join('\n');
        printOutput(asJson, { ok: true, command: 'archive', ...archRes }, msg);
        process.exitCode = 0;
        break;
      }

      case 'doctor': {
        const [major, minor] = process.versions.node.split('.').map(Number);
        const nodeOk = major > 22 || (major === 22 && minor >= 16);
        const initialized = existsSync(getConfigPath(projectRoot));
        const gitState = inspectGitModifiedFiles(projectRoot);
        const cfg = initialized ? readProjectConfig(projectRoot) : null;
        const specs = initialized ? listLivingSpecs(projectRoot) : [];
        const changes = initialized ? listWorkspaceChanges(projectRoot, false) : [];
        const healthy = nodeOk && initialized;

        const docPayload = {
          ok: true,
          healthy,
          nodeVersion: process.versions.node,
          nodeSupported: nodeOk,
          initialized,
          gitAvailable: gitState.available,
          configuredTools: cfg?.aiTools ?? [],
          activeChangeId: cfg?.activeChangeId ?? null,
          activeChangeCount: changes.length,
          livingSpecCount: specs.length,
          supportedToolIds: AI_TOOL_REGISTRY.map((t) => t.id),
        };
        const docText = [
          `[SDD Doctor] Status: ${healthy ? 'HEALTHY ✓' : 'NEEDS SETUP !'}`,
          `  • Node.js Runtime : v${process.versions.node} (${nodeOk ? 'OK >=22.16' : 'UNSUPPORTED'})`,
          `  • Workspace .sdd/ : ${initialized ? 'Initialized' : 'Not initialized (run `sdd init`)'}`,
          `  • Git Repository  : ${gitState.available ? 'Available' : 'Absent (using bounded local snapshot fallback)'}`,
          `  • Configured Tools: ${(cfg?.aiTools ?? []).length > 0 ? cfg!.aiTools!.join(', ') : '(global skills / none in repo)'}`,
          `  • Active Changes  : ${changes.length} | Living Specs (.sdd/specs/): ${specs.length}`,
        ].join('\n');
        printOutput(asJson, docPayload, docText);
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
        const includeSlice = Boolean(flags.slice);
        const state = readChangeState(projectRoot, changeId);
        const packet = computeActionPacket(projectRoot, state, { includeSlice });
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

        const digestPath = getDigestPath(projectRoot, state.changeId);
        const waterline = existsSync(digestPath)
          ? inspectDigestWaterline(readFileSync(digestPath, 'utf8'))
          : { exceeded: false, lineCount: 0, charCount: 0 };

        const noteMsg = waterline.exceeded
          ? `[SDD Note] 已追加至 .sdd/changes/${state.changeId}/context-digest.md（提示：当前摘要已达 ${waterline.lineCount} 行/${waterline.charCount} 字，建议后续精简过期条目）。`
          : `[SDD Note] 已将工程记忆追加至 .sdd/changes/${state.changeId}/context-digest.md。`;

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
            waterline,
          },
          noteMsg
        );
        process.exitCode = 0;
        break;
      }

      case 'handoff': {
        const changeId = getStringFlag(flags, 'change');
        const extraNote = getStringFlag(flags, 'note') || positionals.join(' ').trim() || undefined;
        const state = readChangeState(projectRoot, changeId);
        if (extraNote) {
          writeChangeState(projectRoot, state, { handoff: extraNote });
        }

        const packet = computeActionPacket(projectRoot, state);
        const digestPath = getDigestPath(projectRoot, state.changeId);
        const digestContent = existsSync(digestPath) ? readFileSync(digestPath, 'utf8') : '';

        const gitState = inspectGitModifiedFiles(projectRoot);
        const modifiedFiles = gitState.available
          ? gitState.files
          : detectNonGitModifiedFiles(projectRoot, state.changeId).files;

        const activeScopes = packet.activeTask?.writeScope ?? [];
        const doneScopes = state.tasks
          .filter((t) => t.status === 'done')
          .flatMap((t) => t.writeScope);

        const dirty: HandoffDirtySummary = {
          gitAvailable: gitState.available,
          inActiveScope: [],
          inCompletedScope: [],
          outOfScope: [],
        };

        for (const f of modifiedFiles) {
          if (activeScopes.some((s) => matchesWriteScope(f, s))) {
            dirty.inActiveScope.push(f);
          } else if (doneScopes.some((s) => matchesWriteScope(f, s))) {
            dirty.inCompletedScope.push(f);
          } else {
            dirty.outOfScope.push(f);
          }
        }

        const capsule = renderHandoffCapsule(state, packet, digestContent, dirty);
        printOutput(
          asJson,
          {
            ok: true,
            command: 'handoff',
            changeId: state.changeId,
            stage: state.stage,
            activePhase: state.activePhase,
            activeTask: packet.activeTask,
            dirty,
            capsule,
          },
          capsule.trimEnd()
        );
        process.exitCode = 0;
        break;
      }

      case 'advance': {
        const changeId = getStringFlag(flags, 'change');
        const approve = Boolean(flags.approve);
        const runVerify = Boolean(flags['run-verify']);
        const force = Boolean(flags.force);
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
          runVerify,
          force,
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
        const helpText = `SDD Fluid Spec-Driven Development CLI v3.0 (aicoding-sdd-foundation)
Fluid Workflow (OpenSpec-parity + Guardrails):
  sdd init [--tools <omp,claude,codex,cursor,copilot,codebuddy,trae,gemini...|all|none>] [--lang <zh-CN|en>] [--json]
  sdd update [--tools <list|all>] [--json]
  sdd propose "<title>" [--id <slug>] [--spec <domain>] [--finish] [--json]
  sdd done [T01] [--run-verify] [--force --reason "..."] [--json]
  sdd list [--specs] [--archived] [--json]
  sdd show [change-or-spec-id] [--json]
  sdd sync [--change <id>] [--json]
  sdd archive [change-id] [--force] [--json]
  sdd doctor [--json]

Fine-Grained Control & Memory:
  sdd start "<title>" [--id <change-id>] [--track <fast|standard|epic>] [--switch <change-id>] [--json]
  sdd next [--slice] [--change <change-id>] [--json]
  sdd check [--run-verify] [--change <change-id>] [--json]
  sdd note [--decision "..."] [--dead-end "..."] [--handoff "..."] [--change <change-id>] [--json]
  sdd handoff [--note "..."] [--change <change-id>] [--json]
  sdd advance [--approve] [--run-verify] [--next-phase] [--skip-to <stage>] [--back-to <stage>] [--force --reason "..."] [--json]`;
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

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli();
}
