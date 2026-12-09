/**
 * @file src/commands/workflow.ts
 * @description 规划与单卡执行微循环命令编排（`propose` / `start` / `status` / `next` / `instructions` / `done` / `advance` / `revert-card` / `note` / `handoff`）。
 */

import { existsSync, readFileSync } from 'node:fs';
import { getStringFlag, type ParsedCliArgs } from '../cli/args.ts';
import { formatActionPacketHuman, printOutput } from '../cli/output.ts';
import {
  compileApplyInstructions,
  compileArtifactInstructions,
  computeChangeGraphStatus,
} from '../core/artifactGraph.ts';
import { inspectGitModifiedFiles } from '../core/checker.ts';
import {
  inspectDigestWaterline,
  renderHandoffCapsule,
  type HandoffDirtySummary,
} from '../core/digest.ts';
import { formatAutoScopedDeadEnd } from '../core/memory.ts';
import {
  advanceWorkflow,
  completeTaskCardOneStep,
  computeActionPacket,
  proposeWorkflow,
  revertCardWorkflow,
} from '../core/navigator.ts';
import {
  matchesWriteScope,
  SddCliError,
  VALID_TRACKS,
  type StageName,
  type TrackType,
} from '../core/schema.ts';
import { detectNonGitModifiedFiles } from '../core/snapshots.ts';
import {
  getDigestPath,
  readChangeState,
  startOrSwitchChange,
  writeChangeState,
} from '../core/workspace.ts';

export function handleProposeCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'id') ?? getStringFlag(parsed.flags, 'change');
  const specDomain = getStringFlag(parsed.flags, 'spec');
  const trackRaw = getStringFlag(parsed.flags, 'track') as TrackType | undefined;
  if (trackRaw && !VALID_TRACKS.includes(trackRaw)) {
    throw new SddCliError('INVALID_TRACK', `Invalid track "${trackRaw}".`, {
      target: trackRaw,
      fix: 'sdd propose "title" --track standard',
    });
  }
  const finish = Boolean(parsed.flags.finish);
  const force = Boolean(parsed.flags.force);
  const reason = getStringFlag(parsed.flags, 'reason');
  const title = parsed.positionals.join(' ').trim() || getStringFlag(parsed.flags, 'title');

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
    {
      ...res,
      ...(res.packet.livingSpecs ? { livingSpecs: res.packet.livingSpecs } : {}),
    },
    formatActionPacketHuman(
      res.packet,
      `[SDD Propose: ${res.fromStage} -> ${res.toStage}] ${res.message}`
    )
  );
  process.exitCode = res.exitCode;
}

export function handleStartCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const switchTo = getStringFlag(parsed.flags, 'switch');
  const changeId = getStringFlag(parsed.flags, 'id');
  const trackRaw = getStringFlag(parsed.flags, 'track') as TrackType | undefined;
  if (trackRaw && !VALID_TRACKS.includes(trackRaw)) {
    throw new SddCliError(
      'INVALID_TRACK',
      `Invalid track "${trackRaw}". Must be fast, standard, or epic.`,
      { target: trackRaw, fix: 'sdd start "title" --track standard' }
    );
  }
  const title = parsed.positionals.join(' ').trim() || getStringFlag(parsed.flags, 'title');

  const state = startOrSwitchChange(projectRoot, {
    title,
    changeId,
    track: trackRaw,
    switchTo,
  });
  const packet = computeActionPacket(projectRoot, state);
  const header = switchTo
    ? `[SDD Switch] Active change switched to "${state.changeId}".`
    : `[SDD Start] Started change "${state.changeId}" (${state.track}).`;

  printOutput(asJson, packet, formatActionPacketHuman(packet, header));
  process.exitCode = 0;
}

export function handleStatusOrNextCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  if (parsed.command === 'handoff' || Boolean(parsed.flags.handoff)) {
    handleHandoffCommand(projectRoot, parsed, asJson);
    return;
  }

  const changeId = getStringFlag(parsed.flags, 'change');
  if (Boolean(parsed.flags.graph)) {
    const graphReport = computeChangeGraphStatus(projectRoot, changeId);
    const humanLines = [
      `[SDD Artifact Graph] Change: ${graphReport.changeId} (${graphReport.schemaName}) | Stage: ${graphReport.stage} | Ready for Apply: ${graphReport.isPlanningComplete ? 'YES' : 'NO'}`,
      `  Tasks: ${graphReport.taskProgress.completed}/${graphReport.taskProgress.total} done`,
      ...graphReport.artifacts.map(
        (a) =>
          `  • [${a.status.toUpperCase()}] ${a.id} -> ${a.outputPath}${a.missingDeps?.length ? ` (waiting: ${a.missingDeps.join(', ')})` : ''}`
      ),
      ...(graphReport.conflictWarnings?.map((c) => `  ⚠️ ${c}`) ?? []),
    ];
    printOutput(asJson, graphReport, humanLines.join('\n'));
    process.exitCode = 0;
    return;
  }

  const includeSlice = Boolean(parsed.flags.slice);
  const state = readChangeState(projectRoot, changeId);
  const packet = computeActionPacket(projectRoot, state, { includeSlice });
  printOutput(asJson, packet, formatActionPacketHuman(packet));
  process.exitCode = 0;
}

export function handleInstructionsCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'change');
  const targetArtifact = (parsed.positionals[0] ?? 'apply').trim().toLowerCase();

  if (targetArtifact === 'apply') {
    const applyInst = compileApplyInstructions(projectRoot, changeId);
    const humanLines = [
      `[SDD Apply Instructions] Change: ${applyInst.changeId} | State: ${applyInst.state} | Progress: ${applyInst.progress.complete}/${applyInst.progress.total}`,
      ...(applyInst.activeTaskCard
        ? [
            `  Active Task : [${applyInst.activeTaskCard.id}] ${applyInst.activeTaskCard.title} (${applyInst.activeTaskCard.subStep})`,
            `  Write Scope : ${applyInst.activeTaskCard.writeScope.join(', ')}`,
            `  Verify Cmd  : ${applyInst.activeTaskCard.verifyCmd}`,
          ]
        : []),
      ...(applyInst.activeScopeWarnings?.map((w) => `  ⚠️ Scope Warning: ${w}`) ?? []),
      `  Instruction : ${applyInst.instruction}`,
    ];
    printOutput(asJson, applyInst, humanLines.join('\n'));
    process.exitCode = applyInst.state === 'blocked' ? 2 : 0;
    return;
  }

  const artInst = compileArtifactInstructions(projectRoot, targetArtifact, changeId);
  const humanLines = [
    `[SDD Artifact Instructions] Change: ${artInst.changeId} | Artifact: ${artInst.artifactId} -> ${artInst.resolvedOutputPath}`,
    `  Description : ${artInst.description}`,
    `  Dependencies: ${artInst.dependencies.map((d) => `${d.id}(${d.done ? 'done' : 'pending'})`).join(', ') || '(none)'}`,
    `  Instruction : ${artInst.instruction}`,
    '',
    '--- TEMPLATE ---',
    artInst.template,
  ];
  printOutput(asJson, artInst, humanLines.join('\n'));
  process.exitCode = 0;
}

export function handleDoneCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'change');
  const taskId = parsed.positionals[0]?.trim();
  const runVerify = Boolean(parsed.flags['run-verify']);
  const force = Boolean(parsed.flags.force);
  const reason = getStringFlag(parsed.flags, 'reason');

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
    formatActionPacketHuman(
      res.packet,
      `[SDD Done: ${res.fromStage} -> ${res.toStage}] ${res.message}`
    )
  );
  process.exitCode = res.exitCode;
}

export function handleAdvanceCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'change');
  const approve = Boolean(parsed.flags.approve);
  const runVerify = Boolean(parsed.flags['run-verify']);
  const force = Boolean(parsed.flags.force);
  const nextPhase = Boolean(parsed.flags['next-phase']);
  const skipTo = getStringFlag(parsed.flags, 'skip-to') as StageName | undefined;
  const backTo = getStringFlag(parsed.flags, 'back-to') as StageName | undefined;
  const reason = getStringFlag(parsed.flags, 'reason');

  const result = advanceWorkflow(projectRoot, {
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
    result,
    formatActionPacketHuman(
      result.packet,
      `[SDD Advance: ${result.fromStage} -> ${result.toStage}] ${result.message}`
    )
  );
  process.exitCode = result.exitCode;
}

export function handleRevertCardCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'change');
  const deadEndNote =
    getStringFlag(parsed.flags, 'note') ??
    getStringFlag(parsed.flags, 'reason') ??
    (parsed.positionals.join(' ').trim() || undefined);
  const explicitScope = getStringFlag(parsed.flags, 'scope');

  const res = revertCardWorkflow(projectRoot, {
    changeId,
    deadEndNote,
    explicitScope,
  });

  const humanText = [
    `[SDD Revert-Card] Losslessly reverted task [${res.revert.taskId}] to pre-card baseline!`,
    `  • Restored Files (${res.revert.restoredFiles.length}): ${res.revert.restoredFiles.join(', ') || '(none)'}`,
    `  • Deleted New Files (${res.revert.deletedFiles.length}): ${res.revert.deletedFiles.join(', ') || '(none)'}`,
    ...(res.revert.exemptedPreDirtyFiles.length > 0
      ? [`  • Protected Untouched Pre-Dirty Files (${res.revert.exemptedPreDirtyFiles.length}): ${res.revert.exemptedPreDirtyFiles.join(', ')}`]
      : []),
    `  • Recorded Auto-Scoped Dead-End: ${res.recordedDeadEnd}`,
  ].join('\n');

  printOutput(asJson, res, humanText);
  process.exitCode = 0;
}

export function handleNoteCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'change');
  const decision = getStringFlag(parsed.flags, 'decision');
  const rawDeadEnd = getStringFlag(parsed.flags, 'dead-end');
  const handoff = getStringFlag(parsed.flags, 'handoff');
  const explicitScope = getStringFlag(parsed.flags, 'scope');

  if (!decision?.trim() && !rawDeadEnd?.trim() && !handoff?.trim()) {
    throw new SddCliError(
      'MISSING_NOTE_CONTENT',
      'Provide at least one of --decision "...", --dead-end "...", or --handoff "...".',
      { fix: 'sdd note --dead-end "avoid approach X"' }
    );
  }

  const state = readChangeState(projectRoot, changeId);
  let formattedDeadEnd = rawDeadEnd;
  if (rawDeadEnd?.trim()) {
    const gitState = inspectGitModifiedFiles(projectRoot);
    const dirtyFiles = gitState.available
      ? gitState.files
      : detectNonGitModifiedFiles(projectRoot, state.changeId).files;
    formattedDeadEnd = formatAutoScopedDeadEnd(rawDeadEnd, state, dirtyFiles, explicitScope);
  }

  writeChangeState(projectRoot, state, {
    decision,
    deadEnd: formattedDeadEnd,
    handoff,
  });
  const digestRel = `.sdd/changes/${state.changeId}/context-digest.md`;
  const digestText = readFileSync(getDigestPath(projectRoot, state.changeId), 'utf8');
  const waterline = inspectDigestWaterline(digestText);

  const warnSuffix = waterline.exceeded
    ? `\n  [WARN] context-digest.md has reached ${waterline.lineCount} lines / ${waterline.charCount} chars; consider pruning obsolete notes.`
    : '';

  printOutput(
    asJson,
    {
      ok: true,
      changeId: state.changeId,
      digestPath: digestRel,
      recorded: {
        decision: Boolean(decision?.trim()),
        deadEnd: Boolean(rawDeadEnd?.trim()),
        handoff: Boolean(handoff?.trim()),
      },
      recordedDeadEnd: formattedDeadEnd ?? null,
      waterline,
    },
    `[SDD Note] Appended note to ${digestRel}.${formattedDeadEnd ? `\n  Dead-End Entry: ${formattedDeadEnd}` : ''}${warnSuffix}`
  );
  process.exitCode = 0;
}

export function handleHandoffCommand(
  projectRoot: string,
  parsed: ParsedCliArgs,
  asJson: boolean
): void {
  const changeId = getStringFlag(parsed.flags, 'change');
  const extraHandoffNote = getStringFlag(parsed.flags, 'note') ?? getStringFlag(parsed.flags, 'handoff');
  const state = readChangeState(projectRoot, changeId);
  if (extraHandoffNote?.trim()) {
    writeChangeState(projectRoot, state, { handoff: extraHandoffNote.trim() });
  }
  const packet = computeActionPacket(projectRoot, state);
  const digestPath = getDigestPath(projectRoot, state.changeId);
  const digestContent = existsSync(digestPath) ? readFileSync(digestPath, 'utf8') : '';

  const gitState = inspectGitModifiedFiles(projectRoot);
  let dirtyFiles = gitState.files;
  if (!gitState.available) {
    dirtyFiles = detectNonGitModifiedFiles(projectRoot, state.changeId).files;
  }

  const inActiveScope: string[] = [];
  const inCompletedScope: string[] = [];
  const outOfScope: string[] = [];
  const activeScopes = packet.activeTask?.writeScope ?? [];
  const doneScopes = state.tasks.filter((t) => t.status === 'done').flatMap((t) => t.writeScope);

  for (const f of dirtyFiles) {
    if (activeScopes.some((s) => matchesWriteScope(f, s))) {
      inActiveScope.push(f);
    } else if (doneScopes.some((s) => matchesWriteScope(f, s))) {
      inCompletedScope.push(f);
    } else {
      outOfScope.push(f);
    }
  }

  const dirtySummary: HandoffDirtySummary = {
    gitAvailable: gitState.available,
    inActiveScope,
    inCompletedScope,
    outOfScope,
  };
  const capsuleMarkdown = renderHandoffCapsule(state, packet, digestContent, dirtySummary);

  printOutput(
    asJson,
    {
      ok: true,
      command: 'handoff',
      changeId: state.changeId,
      stage: state.stage,
      activeTaskId: state.activeTaskId,
      dirtySummary,
      capsule: capsuleMarkdown,
      capsuleMarkdown,
    },
    capsuleMarkdown
  );
  process.exitCode = 0;
}
