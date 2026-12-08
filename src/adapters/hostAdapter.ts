/**
 * @file src/adapters/hostAdapter.ts
 * @description Multi-host plugin installer and adapter generator (P4-T01).
 *              Installs all 11 built-in SDD stage skills into `.agents/skills/`
 *              and generates non-intrusive host adapters for Claude Code, Codex, Cursor, and GitHub Copilot.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HostType } from '../core/schema.ts';

export const SDD_MARKER_START = '<!-- SDD-FOUNDATION-START -->';
export const SDD_MARKER_END = '<!-- SDD-FOUNDATION-END -->';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(CURRENT_DIR, '..', '..');

export interface HostAdaptResult {
  installedSkills: string[];
  updatedHostFiles: string[];
}

/**
 * Installs all built-in SDD skills into `<projectRoot>/.agents/skills/`
 * (unless `projectRoot` is the plugin repository itself) and generates host-specific adapter files.
 */
export function installHostAdapters(
  projectRoot: string,
  hosts: HostType[]
): HostAdaptResult {
  const installedSkills: string[] = [];
  const updatedHostFiles: string[] = [];
  const normalizedTarget = resolve(projectRoot);
  const normalizedPlugin = resolve(PLUGIN_ROOT);
  const isSelfRepo = normalizedTarget === normalizedPlugin;

  // 1. Copy all built-in skills from plugin `skills/` into consumer `.agents/skills/`
  const sourceSkillsDir = join(PLUGIN_ROOT, 'skills');
  if (!isSelfRepo && existsSync(sourceSkillsDir)) {
    const skillDirs = readdirSync(sourceSkillsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();

    for (const skillName of skillDirs) {
      const srcSkillFile = join(sourceSkillsDir, skillName, 'SKILL.md');
      if (!existsSync(srcSkillFile)) continue;

      const destSkillDir = join(projectRoot, '.agents', 'skills', skillName);
      mkdirSync(destSkillDir, { recursive: true });
      const destSkillFile = join(destSkillDir, 'SKILL.md');
      writeFileSync(destSkillFile, readFileSync(srcSkillFile, 'utf8'), 'utf8');
      installedSkills.push(`.agents/skills/${skillName}/SKILL.md`);
    }
  }

  // 2. Generate host-specific guidance blocks and slash commands
  const skillBasePrefix = isSelfRepo ? 'skills' : '.agents/skills';
  const guidanceBlock = renderGuidanceBlock(skillBasePrefix);

  for (const host of hosts) {
    if (host === 'codex') {
      const p = join(projectRoot, 'AGENTS.md');
      if (upsertMarkedBlock(p, guidanceBlock)) {
        updatedHostFiles.push('AGENTS.md');
      }
    } else if (host === 'claude') {
      const p = join(projectRoot, 'CLAUDE.md');
      if (upsertMarkedBlock(p, guidanceBlock)) {
        updatedHostFiles.push('CLAUDE.md');
      }
      // Also generate Claude Code slash commands in `.claude/commands/sdd-*.md`
      const claudeCmdDir = join(projectRoot, '.claude', 'commands');
      mkdirSync(claudeCmdDir, { recursive: true });

      const startCmdPath = join(claudeCmdDir, 'sdd-start.md');
      writeFileSync(
        startCmdPath,
        `---\ndescription: 开启一个新的 SDD 规范驱动开发变更并进入 Explore & Clarify 阶段\n---\n\n请先阅读 \`${skillBasePrefix}/sdd-orchestrator/SKILL.md\`，并在终端运行 \`npx sdd start "$ARGUMENTS"\`，然后按返回的 \`ActionPacket\` 加载对应阶段 Skill 执行。\n`,
        'utf8'
      );
      updatedHostFiles.push('.claude/commands/sdd-start.md');

      const nextCmdPath = join(claudeCmdDir, 'sdd-next.md');
      writeFileSync(
        nextCmdPath,
        `---\ndescription: 查询当前 SDD 阶段进度、按需加载当前阶段专属 Skill 并推进下一步\n---\n\n请在终端运行 \`npx sdd next --json\`，仅读取其返回的 \`activeSkillPaths\` 和 \`requiredContextFiles\`，严格按当前阶段或当前任务卡微循环步推进。\n`,
        'utf8'
      );
      updatedHostFiles.push('.claude/commands/sdd-next.md');
    } else if (host === 'cursor') {
      const cursorDir = join(projectRoot, '.cursor', 'rules');
      mkdirSync(cursorDir, { recursive: true });
      const mdcPath = join(cursorDir, 'sdd.mdc');
      const cursorHeader = `---\ndescription: SDD (Spec-Driven Development) Lightweight Harness & Stage Skills\nalwaysApply: true\n---\n\n`;
      if (!existsSync(mdcPath)) {
        writeFileSync(mdcPath, `${cursorHeader}${guidanceBlock}\n`, 'utf8');
      } else {
        upsertMarkedBlock(mdcPath, guidanceBlock);
      }
      updatedHostFiles.push('.cursor/rules/sdd.mdc');
    } else if (host === 'copilot') {
      const ghDir = join(projectRoot, '.github');
      mkdirSync(ghDir, { recursive: true });
      const copilotPath = join(ghDir, 'copilot-instructions.md');
      if (upsertMarkedBlock(copilotPath, guidanceBlock)) {
        updatedHostFiles.push('.github/copilot-instructions.md');
      }
    }
  }

  return { installedSkills, updatedHostFiles };
}

function renderGuidanceBlock(skillBasePrefix: string): string {
  return `${SDD_MARKER_START}
## SDD (Spec-Driven Development) Lightweight Harness
遇到开发需求、功能迭代或代码修改时，请遵循轻量 SDD 导航流转（总控说明见 \`${skillBasePrefix}/sdd-orchestrator/SKILL.md\`）：
1. **感知阶段与切片**：运行 \`npx sdd next\` 查看当前所处阶段、应加载的单一阶段 \`SKILL.md\`（位于 \`${skillBasePrefix}/sdd-*/SKILL.md\`）及最小上下文文件切片。
2. **渐进式加载**：仅按需读取 \`sdd next\` 指定的 Skill 与上下文文件，避免上下文爆炸。
3. **死路记忆（防压缩失忆）**：踩坑发现走不通的方案或拍板关键架构决策时，立即运行 \`npx sdd note --dead-end "..."\` 或 \`--decision "..."\` 固化至 \`context-digest.md\`。
4. **软检核与流转**：阶段产物完成或单卡编码完成后，运行 \`npx sdd check\` 自检并运行 \`npx sdd advance\` 流转（在 \`waiting_human_approval\` 节点请先向用户展示《阶段决策确认卡》待用户确认后再带 \`--approve\` 放行）。
${SDD_MARKER_END}`;
}

function upsertMarkedBlock(filePath: string, block: string): boolean {
  if (!existsSync(filePath)) {
    writeFileSync(filePath, `${block}\n`, 'utf8');
    return true;
  }
  const existing = readFileSync(filePath, 'utf8');
  const startIdx = existing.indexOf(SDD_MARKER_START);
  const endIdx = existing.indexOf(SDD_MARKER_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const updated =
      existing.slice(0, startIdx) +
      block +
      existing.slice(endIdx + SDD_MARKER_END.length);
    writeFileSync(filePath, updated, 'utf8');
    return true;
  }
  if (existing.includes('aicoding-sdd-foundation')) {
    return false;
  }
  const separator = existing.endsWith('\n') ? '\n' : '\n\n';
  writeFileSync(filePath, `${existing}${separator}${block}\n`, 'utf8');
  return true;
}
