/**
 * @file src/cli/output.ts
 * @description SDD 严苛双模态输出契约（对齐 OpenSpec Agent JSON Contract）：
 *              1. `--json` 模式下，任何成功或异常路径均保证在 `stdout` 上**仅输出唯一合法 JSON 文档**，绝不混入散落文本；
 *              2. 任何错误自动归一化为 `SddDiagnostic` 结构，并在终端与 JSON 中附带可直接粘贴运行的 `fix` 自愈指令；
 *              3. 严格保持 `0`（成功）、`1`（参数/运行时异常）、`2`（等待人工确认门或质量护栏软拦截）三态退出码。
 */

import {
  SddCliError,
                    
                   
                     
} from '../core/schema.js';

export function printOutput(
  asJson         ,
  jsonPayload         ,
  humanText        
)       {
  if (asJson) {
    console.log(JSON.stringify(jsonPayload));
  } else {
    console.log(humanText);
  }
}

/**
 * 将任意未知异常转换为结构化 `SddDiagnostic` 及标准退出码。
 */
export function normalizeCliError(err         )   
                  
               
                  
                            
  {
  if (err instanceof SddCliError) {
    return {
      exitCode: err.exitCode,
      code: err.code,
      message: err.message,
      diagnostic: err.diagnostic,
    };
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  const codeMatch = rawMsg.match(/^([A-Z][A-Z0-9_]{2,}):\s*(.+)$/s);
  const code = codeMatch ? codeMatch[1] : 'SDD_COMMAND_ERROR';

  let inferredFix                    ;
  if (code === 'SDD_NOT_INITIALIZED') inferredFix = 'sdd init';
  else if (code === 'NO_ACTIVE_CHANGE') inferredFix = 'sdd propose "feat-title" --id feat-title';
  else if (code === 'CHANGE_NOT_FOUND') inferredFix = 'sdd list';
  else if (code === 'ARCHIVE_TASKS_INCOMPLETE') inferredFix = 'sdd done --run-verify';

  return {
    exitCode: 1,
    code,
    message: rawMsg,
    diagnostic: {
      severity: 'error',
      code,
      message: rawMsg,
      ...(inferredFix ? { fix: inferredFix } : {}),
    },
  };
}

/**
 * 统一错误输出处理器：在 `--json` 下输出单一合法 JSON 至 `stdout`（便于 Agent 子进程直接 `JSON.parse(stdout)`）。
 */
export function emitCliError(asJson         , err         )       {
  const norm = normalizeCliError(err);
  if (asJson) {
    console.log(
      JSON.stringify({
        ok: false,
        code: norm.code,
        error: norm.message,
        diagnostics: [norm.diagnostic],
      })
    );
  } else {
    console.error(`[SDD Error] ${norm.message}`);
    if (norm.diagnostic.fix) {
      console.error(`  Fix: ${norm.diagnostic.fix}`);
    }
  }
  process.exitCode = norm.exitCode;
}

/**
 * 将 `ActionPacket` 渲染为紧凑清晰的终端人类可读视图。
 */
export function formatActionPacketHuman(packet              , headerNote         )         {
  const lines           = [];
  if (headerNote) {
    lines.push(headerNote, '');
  }
  lines.push(
    `[SDD Status] Change: ${packet.changeId} (${packet.track}) | Stage: ${packet.stage} | Approval: ${packet.approvalStatus} | Lang: ${packet.artifactLanguage}`
  );
  lines.push(
    `  Phase ${packet.activePhase}: ${packet.taskProgress.currentPhase.done}/${packet.taskProgress.currentPhase.registered} done | All Registered: ${packet.taskProgress.allRegistered.done}/${packet.taskProgress.allRegistered.registered} done`
  );
  if (packet.activeTask) {
    const vTag = packet.activeTask.verifiedAt ? ` | verified: ${packet.activeTask.verifiedAt}` : '';
    lines.push(
      `  Active Task : [${packet.activeTask.id}] ${packet.activeTask.title} (sub-step: ${packet.activeTask.currentSubStep}${vTag})`,
      `  Write Scope : ${packet.activeTask.writeScope.join(', ')}`,
      `  Verify Cmd  : ${packet.activeTask.verifyCmd}`
    );
  }
  if (packet.activeScopeWarnings && packet.activeScopeWarnings.length > 0) {
    lines.push('  ⚠️ Active Scope Dead-End Warnings:');
    for (const w of packet.activeScopeWarnings) {
      lines.push(`    - ${w}`);
    }
  }
  if (packet.conflictWarnings && packet.conflictWarnings.length > 0) {
    lines.push('  ⚠️ Parallel Change Conflicts:');
    for (const c of packet.conflictWarnings) {
      lines.push(`    - ${c}`);
    }
  }
  if (packet.relatedSpecs && packet.relatedSpecs.length > 0) {
    lines.push(`  Related Living Specs: ${packet.relatedSpecs.join(', ')}`);
  }
  if (packet.referencedRepos && packet.referencedRepos.length > 0) {
    lines.push(
      `  Cross-Repo Specs    : ${packet.referencedRepos.map((r) => `${r.id}(${r.specs.length})`).join(', ')}`
    );
  }
  if (packet.activeSkillPaths.length > 0) {
    lines.push(`  Stage Protocols     : ${packet.activeSkillPaths.join(', ')}`);
  }
  if (packet.requiredContextFiles.length > 0) {
    lines.push(`  Context Files       : ${packet.requiredContextFiles.join(', ')}`);
  }
  if (packet.contextSelectors && packet.contextSelectors.length > 0) {
    lines.push('  Design Slice Selectors:');
    for (const sel of packet.contextSelectors) {
      lines.push(`    • ${sel}`);
    }
  }
  lines.push(`  Instruction         : ${packet.instruction}`);
  if (packet.humanCheckpointPrompt) {
    lines.push(`\n  >>> HUMAN CHECKPOINT: ${packet.humanCheckpointPrompt}`);
  }
  if (packet.designSlice) {
    lines.push('', '--- SLICED DESIGN CONTRACT ---', packet.designSlice);
  }
  if (packet.activeSkillProtocol) {
    lines.push('', '--- ACTIVE STAGE PROTOCOL ---', packet.activeSkillProtocol);
  }
  return lines.join('\n');
}

export function formatCheckReportHuman(report             )         {
  const lines           = [
    `[SDD Check] Change: ${report.changeId} | Stage: ${report.stage} | Status: ${report.ok ? 'PASS' : 'ATTENTION (Exit 2)'}`,
  ];
  if (report.modifiedFiles.length > 0) {
    lines.push(`  Modified Files (${report.modifiedFiles.length}): ${report.modifiedFiles.join(', ')}`);
  }
  if (report.issues.length === 0) {
    lines.push('  ✓ No artifact, scope, receipt, or fake-test issues detected.');
  } else {
    for (const issue of report.issues) {
      lines.push(
        `  - [${issue.level.toUpperCase()}] ${issue.code}: ${issue.message}`,
        `    Suggestion: ${issue.suggestion}`
      );
    }
  }
  return lines.join('\n');
}
