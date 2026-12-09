/**
 * @file src/adapters/hostAdapter.ts
 * @description Global Skill Installer & Zero-Pollution Project Adapter (P4-T01).
 *              1. Installs all 11 built-in SDD stage skills globally into `~/.agents/skills/`,
 *                 `~/.codex/skills/`, and `~/.copilot/skills/` so all AI hosts auto-discover them.
 *              2. Keeps consumer projects 100% clean: `sdd init` ONLY creates `.sdd/` in the target
 *                 project by default (unless `--hosts` is explicitly requested).
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HostType } from '../core/schema.ts';

export const SDD_MARKER_START = '<!-- SDD-FOUNDATION-START -->';
export const SDD_MARKER_END = '<!-- SDD-FOUNDATION-END -->';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(CURRENT_DIR, '..', '..');

export interface GlobalInstallResult {
  globalSkillDirs: string[];
  installedSkillNames: string[];
}

export interface HostAdaptResult {
  installedSkills: string[];
  updatedHostFiles: string[];
  launcherPath: string | null;
  globalSkillDirs: string[];
}

interface PublicSkillDef {
  name: string;
  description: string;
  body: string;
}

const PUBLIC_SDD_SKILLS: PublicSkillDef[] = [
  {
    name: 'sdd',
    description:
      'SDD (Spec-Driven Development) 规范驱动开发引擎总入口。当用户希望安装/初始化 SDD 插件、开启新需求开发、修复 Bug 或查询/推进 SDD 阶段时触发。',
    body: `# SDD (Spec-Driven Development) 规范驱动开发公开入口

> **黑盒封装说明**：本插件的 10 个内部阶段专家协议（探索、澄清、架构、UI、拆卡、实现、测试、审查、沙箱验证、归档）已全部封装在 \`sdd\` CLI 引擎内部，**随命令返回结果动态下发**，无需也不允许手动跳步调用内部子技能。
> **零污染原则**：在业务项目中只需运行 \`sdd init\`，只会在项目根目录下生成唯一一个 \`.sdd/\` 文件夹，绝不生成 \`.sdd-tools\` 或污染项目根目录！

## 标准公开命令（直接在终端运行 \`sdd\` 命令）
- \`sdd init\` — 在当前项目初始化 \`.sdd/\` 工作区
- \`sdd start "<需求标题>"\` — 开启新需求并进入 Stage 1（探索与需求澄清）
- \`sdd next\` — 查询当前阶段、最小上下文切片与内置专家规程
- \`sdd check [--run-verify]\` — 执行阶段产物软检核、RTM 需求覆盖率与 Git 越界雷达扫描
- \`sdd note --decision "..." / --dead-end "..."\` — 将关键架构决策或踩坑死路写入 \`context-digest.md\`
- \`sdd advance [--approve]\` — 推进当前阶段或任务卡微循环（到达 \`waiting_human_approval\` 时必须停下等待用户确认！）`,
  },
  {
    name: 'sdd-init',
    description: '在当前项目初始化 SDD (.sdd/) 规范驱动开发工作区（零外部文件污染）',
    body: `请在终端运行 \`sdd init\` 初始化当前项目的 \`.sdd/\` 工作区（注意：严禁从旧仓库复制 \`.sdd-tools\`，直接使用全局 \`sdd\` CLI 命令！）。`,
  },
  {
    name: 'sdd-start',
    description: '开启一个新的 SDD 规范驱动开发需求变更并进入 Stage 1 (Explore & Clarify)',
    body: `请在终端运行 \`sdd start "$ARGUMENTS"\`（若尚未初始化则先运行 \`sdd init\`）。严格按照终端返回的 \`[SDD 内置阶段专家执行规程]\` 执行存量探索与需求澄清提问，完成后写入 \`.sdd/changes/<id>/01-explore-and-req.md\` 并运行 \`sdd advance\` 请用户确认。`,
  },
  {
    name: 'sdd-next',
    description: '查询当前 SDD 阶段进度、获取当前阶段内置专家规程并推进下一步',
    body: `请在终端运行 \`sdd next\`，仅读取其指定的 \`[Read Context]\` 上下文切片文件，并严格按照终端内联输出的 \`[SDD 内置阶段专家执行规程]\` 执行当前阶段或当前任务卡子步（\`code -> test -> review\`）。`,
  },
  {
    name: 'sdd-check',
    description: '执行当前 SDD 阶段产物完整性软检核、RTM 需求覆盖率与 Git 越界雷达扫描',
    body: `请在终端运行 \`sdd check --run-verify\`，检查当前阶段产物完整性、任务卡 DAG、RTM 需求覆盖率及 Git 修改是否越界。`,
  },
  {
    name: 'sdd-advance',
    description: '推进当前 SDD 阶段或任务卡子步（到达人工确认门时生成阶段决策确认卡）',
    body: `请在终端运行 \`sdd advance\`。若返回退出码 \`2\`（\`waiting_human_approval\`），**必须立即向用户展示《阶段决策确认卡》并结束当前回复回合等待用户确认**，严禁在同一轮对话中自行加 \`--approve\`！`,
  },
  {
    name: 'sdd-approve',
    description: '人工确认放行当前 SDD 阶段（Human Checkpoint Approved），进入下一阶段',
    body: `用户已确认通过当前阶段产物。请在终端运行 \`sdd advance --approve\` 进入下一阶段，并按新输出的内置阶段专家规程继续执行。`,
  },
  {
    name: 'sdd-note',
    description: '将关键架构决策 (--decision) 或踩坑死路 (--dead-end) 固化至 context-digest.md',
    body: `请在终端运行 \`sdd note --decision "$ARGUMENTS"\` 或 \`sdd note --dead-end "$ARGUMENTS"\`，将关键决策或死路实时写入 \`context-digest.md\`。`,
  },
];

/**
 * Installs ONLY the public user-invocable SDD command skills (`/sdd`, `/sdd-init`, `/sdd-start`,
 * `/sdd-next`, `/sdd-check`, `/sdd-advance`, `/sdd-approve`, `/sdd-note`) into global skill directories,
 * while keeping the 10 internal stage sub-skills (`sdd-explore`, `sdd-clarify`, `sdd-design-arch`, etc.)
 * encapsulated inside the CLI package.
 */
export function installGlobalSkills(customHomeDir?: string): GlobalInstallResult {
  // Self-contained distributions must not register or overwrite user-global skills.
  if (process.env.SDD_SKIP_GLOBAL_SKILLS === '1') {
    return { globalSkillDirs: [], installedSkillNames: [] };
  }
  const home = customHomeDir ?? homedir();
  const globalSkillDirs: string[] = [];

  const targetRoots: string[] = [join(home, '.agents', 'skills')];
  if (existsSync(join(home, '.codex'))) {
    targetRoots.push(join(home, '.codex', 'skills'));
  }
  if (existsSync(join(home, '.copilot'))) {
    targetRoots.push(join(home, '.copilot', 'skills'));
  }

  for (const targetRoot of targetRoots) {
    mkdirSync(targetRoot, { recursive: true });
    globalSkillDirs.push(targetRoot.replace(/\\/g, '/'));

    for (const def of PUBLIC_SDD_SKILLS) {
      const dir = join(targetRoot, def.name);
      mkdirSync(dir, { recursive: true });
      const content = `---\nname: ${def.name}\ndescription: ${def.description}\n---\n\n${def.body}\n`;
      writeFileSync(join(dir, 'SKILL.md'), content, 'utf8');
    }
  }

  return {
    globalSkillDirs,
    installedSkillNames: PUBLIC_SDD_SKILLS.map((d) => d.name),
  };
}

/**
 * Initializes `.sdd/bin/sdd.mjs` and `.sdd/README.md` inside `<projectRoot>/.sdd/`,
 * ensures global skills are installed in `~/.agents/skills/`, and ONLY generates
 * project-level host files (`AGENTS.md`, `.claude/`, `.cursor/`, `.github/`, `.agents/`)
 * when `explicitHosts` is non-empty.
 */
export function installHostAdapters(
  projectRoot: string,
  explicitHosts: HostType[] = []
): HostAdaptResult {
  const installedSkills: string[] = [];
  const updatedHostFiles: string[] = [];
  const normalizedTarget = resolve(projectRoot);
  const normalizedPlugin = resolve(PLUGIN_ROOT);
  const isSelfRepo = normalizedTarget === normalizedPlugin;
  const srcCliEntry = join(PLUGIN_ROOT, 'src', 'cli.ts').replace(/\\/g, '/');
  let launcherPath: string | null = null;

  // 0. Always install/sync 11 built-in SDD skills into global `~/.agents/skills/` (and `~/.codex/skills`, `~/.copilot/skills`)
  const globalRes = installGlobalSkills();

  // 1. Inside target project, ONLY write inside `.sdd/` by default (zero root directory pollution!)
  if (!isSelfRepo) {
    const binDir = join(projectRoot, '.sdd', 'bin');
    mkdirSync(binDir, { recursive: true });
    const launcherFile = join(binDir, 'sdd.mjs');
    const launcherCode = `#!/usr/bin/env node\nimport { spawnSync } from 'node:child_process';\nconst srcEntry = ${JSON.stringify(srcCliEntry)};\nconst res = spawnSync(process.execPath, ['--experimental-strip-types', srcEntry, ...process.argv.slice(2)], { stdio: 'inherit' });\nprocess.exit(res.status ?? 1);\n`;
    writeFileSync(launcherFile, launcherCode, 'utf8');
    launcherPath = '.sdd/bin/sdd.mjs';

    const sddReadmePath = join(projectRoot, '.sdd', 'README.md');
    writeFileSync(
      sddReadmePath,
      renderGuidanceBlock('~/.agents/skills', 'sdd', 'node .sdd/bin/sdd.mjs') + '\n',
      'utf8'
    );
  }

  // 2. If the caller explicitly requested project-level host adapters (`--hosts ...`), install project-local copies
  if (!isSelfRepo && explicitHosts.length > 0) {
    const sourceSkillsDir = join(PLUGIN_ROOT, 'skills');
    if (existsSync(sourceSkillsDir)) {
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
  } else {
    for (const skillName of globalRes.installedSkillNames) {
      installedSkills.push(`~/.agents/skills/${skillName}/SKILL.md`);
    }
  }

  const skillBasePrefix =
    explicitHosts.length > 0 && !isSelfRepo ? '.agents/skills' : '~/.agents/skills';
  const sddCmd = 'sdd';
  const fallbackCmd = isSelfRepo ? 'npm run sdd --' : 'node .sdd/bin/sdd.mjs';
  const guidanceBlock = renderGuidanceBlock(skillBasePrefix, sddCmd, fallbackCmd);
  const commandSpecs = buildCommandSpecs(skillBasePrefix, sddCmd);

  for (const host of explicitHosts) {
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
      const claudeCmdDir = join(projectRoot, '.claude', 'commands');
      mkdirSync(claudeCmdDir, { recursive: true });

      for (const spec of commandSpecs) {
        const cmdPath = join(claudeCmdDir, `${spec.name}.md`);
        writeFileSync(
          cmdPath,
          `---\ndescription: ${spec.description}\n---\n\n${spec.body}\n`,
          'utf8'
        );
        updatedHostFiles.push(`.claude/commands/${spec.name}.md`);
      }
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
      const promptsDir = join(ghDir, 'prompts');
      mkdirSync(promptsDir, { recursive: true });
      for (const spec of commandSpecs) {
        const promptPath = join(promptsDir, `${spec.name}.prompt.md`);
        writeFileSync(
          promptPath,
          `---\nmode: agent\ndescription: ${spec.description}\n---\n\n${spec.body}\n`,
          'utf8'
        );
        updatedHostFiles.push(`.github/prompts/${spec.name}.prompt.md`);
      }
    }
  }

  return {
    installedSkills,
    updatedHostFiles,
    launcherPath,
    globalSkillDirs: globalRes.globalSkillDirs,
  };
}

interface CommandSpec {
  name: string;
  description: string;
  body: string;
}

function buildCommandSpecs(skillBasePrefix: string, cliRunner: string): CommandSpec[] {
  return [
    {
      name: 'sdd-start',
      description: '开启一个新的 SDD 规范驱动开发变更并进入 Explore & Clarify 阶段',
      body: `请先阅读 \`${skillBasePrefix}/sdd-orchestrator/SKILL.md\`，并在终端运行 \`${cliRunner} start "$ARGUMENTS"\`，然后按返回的 \`ActionPacket\` 加载 \`activeSkillPaths\` 中的阶段 Skill（\`sdd-explore\` 与 \`sdd-clarify\`）执行探索与需求澄清。`,
    },
    {
      name: 'sdd-next',
      description: '查询当前 SDD 阶段进度、按需加载当前阶段专属 Skill 并推进下一步',
      body: `请在终端运行 \`${cliRunner} next --json\`，仅读取其返回的 \`activeSkillPaths\` 和 \`requiredContextFiles\`，严格按当前阶段或当前任务卡微循环步（code -> test -> review）推进。`,
    },
    {
      name: 'sdd-check',
      description: '执行当前 SDD 阶段产物完整性检核与 Git 修改越界雷达扫描',
      body: `请在终端运行 \`${cliRunner} check --run-verify\`，检查当前阶段文档完整性、任务卡 Frontmatter/DAG、RTM 需求覆盖率以及 Git 修改是否越出当前任务卡的 \`writeScope\`。`,
    },
    {
      name: 'sdd-advance',
      description: '推进当前 SDD 阶段或任务卡子步（到达人工确认门时生成阶段决策确认卡）',
      body: `请在终端运行 \`${cliRunner} advance\`。若返回退出码 2（\`waiting_human_approval\`），请立即向用户展示《阶段决策确认卡》并等待用户确认，严禁未经用户同意自行加 \`--approve\`！`,
    },
    {
      name: 'sdd-approve',
      description: '人工确认放行当前 SDD 阶段（Human Checkpoint Approved），进入下一阶段',
      body: `用户已确认当前阶段产物。请在终端运行 \`${cliRunner} advance --approve\` 进入下一阶段，并按新返回的 \`ActionPacket\` 加载下一阶段专属 Skill。`,
    },
    {
      name: 'sdd-note',
      description: '将关键架构决策 (--decision) 或踩坑死路 (--dead-end) 固化至 context-digest.md 防压缩失忆',
      body: `请在终端运行 \`${cliRunner} note --decision "$ARGUMENTS"\` 或 \`${cliRunner} note --dead-end "$ARGUMENTS"\`，将关键决策或不可行死路实时写入 \`context-digest.md\`。`,
    },
  ];
}

function renderGuidanceBlock(
  skillBasePrefix: string,
  sddCmd: string,
  fallbackCmd: string
): string {
  return `${SDD_MARKER_START}
## SDD (Spec-Driven Development) Lightweight Harness & Commands
本项目已启用轻量级 SDD 规范驱动开发导航流转（全局技能库位于 \`${skillBasePrefix}/sdd-*/SKILL.md\`，项目状态与文档全部收敛于 \`.sdd/\` 目录）。

### 可直接执行的 6 个核心 CLI 命令（直接运行 \`${sddCmd}\` 或 \`${fallbackCmd}\`）：
| 命令 | 作用说明 |
| :--- | :--- |
| \`${sddCmd} start "<需求标题>"\` | 开启新需求变更（自动初始化 \`.sdd/changes/<id>/\` 并进入 Stage 1 探索与澄清） |
| \`${sddCmd} next\` | 查看当前所处阶段、应加载的单一阶段 \`SKILL.md\` 及最小上下文文件切片 |
| \`${sddCmd} check [--run-verify]\` | 执行阶段产物完整性软检核、RTM 需求覆盖检查与 Git 修改范围越界雷达扫描 |
| \`${sddCmd} note --decision "..." / --dead-end "..."\` | 实时将关键架构拍板或踩坑死路固化至 \`context-digest.md\`（防上下文压缩失忆） |
| \`${sddCmd} advance\` | 完成当前阶段产物或单卡子步（\`code -> test -> review\`）后推进流转；到达关键节点自动进入 \`waiting_human_approval\` |
| \`${sddCmd} advance --approve\` | **仅在用户审核通过《阶段决策确认卡》后执行**，放行进入下一阶段 |

### AI Agent 协同铁律：
1. **先看路再干活**：收到开发任务先运行 \`${sddCmd} next\`（或 \`${sddCmd} start "<标题>"\`），仅按需读取其指定的 \`activeSkillPaths\` 与 \`requiredContextFiles\`。
2. **4 个人工确认门严禁自批**：在 \`explore_clarify\`（需求规划确认）、\`design\`（架构选型与UI原型确认）、\`decompose\`（拆卡确认）、\`verify\`（沙箱实测验收）四个节点运行 \`advance\` 进入 \`waiting_human_approval\` 后，**必须停下来向用户展示确认卡并等待用户回复**，严禁在同一轮对话里自己连调 \`--approve\`！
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
