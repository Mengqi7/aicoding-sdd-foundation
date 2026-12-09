/**
 * @file src/commands/specsAndCheck.ts
 * @description 质量雷达、净室验收包、CI 零信任门禁、规格校验、跨仓规格查看与原子归档命令编排
 *              （`check` / `validate` / `list` / `show` / `sync` / `archive`）。
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getStringFlag,                    } from '../cli/args.js';
import { formatCheckReportHuman, printOutput } from '../cli/output.js';
import {
  generateCleanRoomVerifyPacket,
  runCiGateCheck,
  runSoftCheck,
} from '../core/checker.js';
import { SddCliError } from '../core/schema.js';
import {
  archiveChangesBulk,
  archiveCompletedChange,
  detectParallelChangeConflicts,
  getSpecsRoot,
  listLivingSpecs,
  readReferencedDomainSpec,
  syncDeltaSpecsToMain,
  validateSpecsAndChanges,
} from '../core/specs.js';
import {
  listWorkspaceChanges,
  readChangeState,
} from '../core/workspace.js';

export function handleCheckCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  if (parsed.command === 'validate') {
    handleValidateCommand(projectRoot, parsed, asJson);
    return;
  }

  const changeId = getStringFlag(parsed.flags, 'change');

  // 模式 1：`sdd check --packet` 导出 <=32KB 净室双盲验收数据包（闭环 ISS-006）
  if (Boolean(parsed.flags.packet)) {
    const baseRef = getStringFlag(parsed.flags, 'base');
    const pkt = generateCleanRoomVerifyPacket(projectRoot, { changeId, baseRef });
    printOutput(
      asJson,
      pkt,
      [
        `[SDD Clean-Room Verify Packet] Wrote ${pkt.byteLength} bytes to ${pkt.packetRelPath}`,
        `  • Files Changed: ${pkt.filesChangedCount} | Static Findings: ${pkt.issueCount}`,
        `  • Next Step    : ${pkt.judgeInstruction}`,
      ].join('\n')
    );
    process.exitCode = 0;
    return;
  }

  // 模式 2：`sdd check --ci [--base <ref>] [--strict] [--skip-tests]` 零信任流水线硬门禁
  if (Boolean(parsed.flags.ci)) {
    const baseRef = getStringFlag(parsed.flags, 'base');
    const strict = Boolean(parsed.flags.strict);
    const skipTests = Boolean(parsed.flags['skip-tests']);
    const ciRes = runCiGateCheck(projectRoot, {
      changeId,
      baseRef,
      strict,
      skipTests,
    });
    printOutput(asJson, ciRes.report, ciRes.report.markdownSummary);
    process.exitCode = ciRes.exitCode;
    return;
  }

  // 模式 3：常规单卡/阶段自检（支持 `--run-verify`）
  const runVerify = Boolean(parsed.flags['run-verify']);
  const { report, exitCode } = runSoftCheck(projectRoot, { changeId, runVerify });
  printOutput(asJson, report, formatCheckReportHuman(report));
  process.exitCode = exitCode;
}

export function handleValidateCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  const target = parsed.positionals[0]?.trim() || getStringFlag(parsed.flags, 'change');
  const strict = Boolean(parsed.flags.strict);
  const all = Boolean(parsed.flags.all);

  const report = validateSpecsAndChanges(projectRoot, { target, strict, all });
  const lines = [
    `[SDD Validate${strict ? ' (STRICT)' : ''}] Status: ${report.ok ? 'VALID ✓' : 'INVALID ✗'} (${report.summary.passed}/${report.summary.total} passed)`,
  ];
  for (const item of report.items) {
    lines.push(`  • [${item.valid ? 'OK' : 'FAIL'}] (${item.type}) ${item.id}`);
    for (const iss of item.issues) {
      lines.push(
        `      [${iss.level}] ${iss.path}${iss.line ? `:${iss.line}` : ''} — ${iss.message}`
      );
    }
  }

  printOutput(asJson, report, lines.join('\n'));
  process.exitCode = report.ok ? 0 : 2;
}

export function handleListCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  if (Boolean(parsed.flags.specs)) {
    const specs = listLivingSpecs(projectRoot);
    const lines =
      specs.length === 0
        ? ['[SDD Specs] 暂无已沉淀的活体规格（完成变更归档 `sdd archive` 或运行 `sdd sync` 后自动生成于 `.sdd/specs/`）。']
        : [
            `[SDD Living Specs] 共 ${specs.length} 个领域规格:`,
            ...specs.map((s) => `  • ${s.id.padEnd(22)} (${s.requirementCount} 项需求) — ${s.file}`),
          ];
    printOutput(asJson, { ok: true, specs }, lines.join('\n'));
    process.exitCode = 0;
    return;
  }

  const includeArchived = Boolean(parsed.flags.archived);
  const changes = listWorkspaceChanges(projectRoot, includeArchived);
  const conflicts = detectParallelChangeConflicts(projectRoot);

  const lines =
    changes.length === 0
      ? ['[SDD List] 当前没有活跃变更。运行 `sdd propose "<标题>"` 一键开启新需求。']
      : [
          `[SDD Changes] 共 ${changes.length} 个变更:`,
          ...changes.map((c) => {
            const mark = c.isActive ? '*' : ' ';
            const arch = c.archived ? ' [archived]' : '';
            const prog = c.totalTasks > 0 ? `${c.completedTasks}/${c.totalTasks} tasks` : 'planning';
            return ` ${mark} ${c.id.padEnd(26)} | ${c.stage.padEnd(16)} | ${prog.padEnd(11)} | ${c.title}${arch}`;
          }),
          ...(conflicts.length > 0
            ? ['', '  ⚠️ Parallel Change Conflicts:', ...conflicts.map((c) => `    - ${c.detail}`)]
            : []),
        ];

  printOutput(asJson, { ok: true, changes, conflicts }, lines.join('\n'));
  process.exitCode = 0;
}

export function handleShowCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  const target = parsed.positionals[0]?.trim();
  const typeFlag = getStringFlag(parsed.flags, 'type');
  const refId = getStringFlag(parsed.flags, 'ref');

  // 跨仓只读引用规格读取：`sdd show <domain> --ref <repoId>`
  if (refId) {
    if (!target) {
      throw new SddCliError(
        'MISSING_SPEC_DOMAIN',
        'Please specify the domain name when using --ref, e.g. `sdd show auth --ref backend`.',
        { fix: `sdd show core --ref ${refId}` }
      );
    }
    const refSpec = readReferencedDomainSpec(projectRoot, refId, target);
    printOutput(
      asJson,
      { ok: true, type: 'referenced_spec', ...refSpec },
      refSpec.content
    );
    process.exitCode = 0;
    return;
  }

  const specs = listLivingSpecs(projectRoot);
  const matchedSpec = target ? specs.find((s) => s.id === target) : undefined;

  if (typeFlag === 'spec' || (matchedSpec && typeFlag !== 'change')) {
    if (!matchedSpec) {
      throw new SddCliError('SPEC_NOT_FOUND', `Living spec "${target ?? ''}" not found.`, {
        target: target ?? '.sdd/specs',
        fix: 'sdd list --specs',
      });
    }
    const content = readFileSync(join(getSpecsRoot(projectRoot), matchedSpec.id, 'spec.md'), 'utf8');
    printOutput(
      asJson,
      { ok: true, type: 'spec', spec: matchedSpec, content },
      content
    );
    process.exitCode = 0;
    return;
  }

  const state = readChangeState(projectRoot, target);
  const doneCount = state.tasks.filter((t) => t.status === 'done').length;
  const humanLines = [
    `[SDD Change: ${state.changeId}] ${state.title}`,
    `  Track: ${state.track} | Stage: ${state.stage} (${state.approvalStatus}) | Tasks: ${doneCount}/${state.tasks.length} done`,
    ...state.tasks.map(
      (t) => `  - [${t.status === 'done' ? 'x' : ' '}] ${t.id}: ${t.title} (${t.writeScope.join(', ')})`
    ),
  ];
  printOutput(asJson, { ok: true, type: 'change', state }, humanLines.join('\n'));
  process.exitCode = 0;
}

export function handleSyncCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  const changeId = getStringFlag(parsed.flags, 'change');
  const res = syncDeltaSpecsToMain(projectRoot, changeId);
  const summary = res.domains
    .map(
      (d) =>
        `  • ${d.domain} -> ${d.targetFile} (+${d.added} ~${d.modified} -${d.removed}${d.renamed ? ` R${d.renamed}` : ''})`
    )
    .join('\n');
  printOutput(
    asJson,
    { ok: true, ...res },
    res.specsUpdated
      ? `[SDD Sync] 已将增量规格同步至 .sdd/specs/ 活体规格库：\n${summary}`
      : `[SDD Sync] 未检测到待同步的增量规格变更。${res.warnings.length > 0 ? '\n  ' + res.warnings.join('\n  ') : ''}`
  );
  process.exitCode = 0;
}

export function handleArchiveCommand(
  projectRoot        ,
  parsed               ,
  asJson         
)       {
  const force = Boolean(parsed.flags.force);

  if (Boolean(parsed.flags.bulk)) {
    const requestedIds =
      parsed.positionals.length > 0
        ? parsed.positionals
        : getStringFlag(parsed.flags, 'change')
          ? [getStringFlag(parsed.flags, 'change') ]
          : undefined;

    const bulkRes = archiveChangesBulk(projectRoot, {
      changeIds: requestedIds,
      force,
    });
    const lines = [
      `[SDD Bulk Archive] 已原子预检并成功归档 ${bulkRes.archived.length} 个变更：`,
      ...bulkRes.archived.map(
        (r) =>
          `  • ${r.changeId} -> ${r.archiveRelPath} (+${r.specSync.totals.added} ~${r.specSync.totals.modified} -${r.specSync.totals.removed})`
      ),
      ...bulkRes.warnings.map((w) => `  • [WARN] ${w}`),
    ];
    printOutput(asJson, { ok: true, bulk: true, ...bulkRes }, lines.join('\n'));
    process.exitCode = 0;
    return;
  }

  const changeId = getStringFlag(parsed.flags, 'change') ?? parsed.positionals[0]?.trim();
  const res = archiveCompletedChange(projectRoot, { changeId, force });
  const lines = [
    `[SDD Archive] 变更 [${res.changeId}] 已归档至 ${res.archiveRelPath}`,
    ...(res.specSync.specsUpdated
      ? [
          `  • 活体规格更新: +${res.specSync.totals.added} 新增, ~${res.specSync.totals.modified} 修改, -${res.specSync.totals.removed} 移除`,
        ]
      : ['  • 活体规格库: 无增量规格变更']),
    ...res.warnings.map((w) => `  • [WARN] ${w}`),
  ];
  printOutput(asJson, { ok: true, ...res }, lines.join('\n'));
  process.exitCode = 0;
}
