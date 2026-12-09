/**
 * @file src/adapters/hostAdapter.ts
 * @description 对标 OpenSpec v2.3 的多工具全生态技能/斜杠命令生成器、项目工具自动探测与跨机器可移植启动器。
 *
 * v3.0 核心跃升：
 * 1. 支持 21+ 主流国内外 AI 编程工具（Oh My Pi `omp`、Claude Code、Codex、Cursor、GitHub Copilot、
 *    CodeBuddy、Trae、Cline、Roo Code、Devin/Windsurf、Kiro、Gemini CLI `.toml`、Continue `.prompt`、
 *    Qwen Code、通义灵码 Lingma、Qoder、OpenCode、DeepSeek Harness、Kimi Code、Hermes/xLink、Universal `.agents`）。
 * 2. 引入 OpenSpec 同款丝滑对话动作集：
 *    - `sdd`（万能路由入口：自然语言提问/指派，自动判断状态并路由）
 *    - `sdd-explore`（自由思考搭档：只探索分析与收敛想法，不乱建空壳目录）
 *    - `sdd-propose`（一键提案规划：一步创建变更目录并起草需求+增量规格+精炼设计+原子任务卡，只审 1 次即可开写）
 *    - `sdd-apply`（流式受控实现：逐卡编码并用 `sdd done --run-verify` 一键完成实测+防篡改快照锁卡）
 *    - `sdd-update`（灵动修订：中途任意方向一致性更新规划与契约）
 *    - `sdd-verify` / `sdd-sync` / `sdd-archive`（沙箱实证、活体规格合并与干净迁入 `archive/`）
 * 3. `sdd init` 自动探测仓库已存在的工具目录（空目录仍严格只生成 `.sdd/` 零污染），并打印当前工具专属调用命令提示。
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
import {
  AI_TOOL_REGISTRY,
  detectExistingProjectTools,
  formatToolInvocationGuide,
  parseRequestedTools,
  renderToolCommandFile,
  resolveToolSpec,
  type AiToolSpec,
} from './toolRegistry.ts';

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
  configuredTools: string[];
  invocationHints: string[];
  launcherPath: string | null;
  globalSkillDirs: string[];
}

interface WorkflowActionDef {
  /** 短动作 ID（用于生成 `/sdd:<id>` 或 `/sdd-<id>` 命令，如 `propose`） */
  actionId: string;
  /** 全局/项目公开技能目录名（如 `sdd-propose` 或根路由 `sdd`） */
  skillName: string;
  description: string;
  body: string;
}

/**
 * 融合 OpenSpec 极简流式体验与 SDD 硬核质量护栏的公开工作流动作集。
 */
const WORKFLOW_ACTIONS: readonly WorkflowActionDef[] = [
  {
    actionId: 'router',
    skillName: 'sdd',
    description:
      'SDD 规范驱动开发统一路由入口（对标 /openspec）。不确定用哪个命令、想查询进度或连续执行多步时直接唤醒。',
    body: `# SDD 智能路由总入口（Fluid Spec-Driven Development）

当用户唤醒本技能或直接表达需求时，请先在终端运行 \`sdd list --json\` 与 \`sdd next --json\`（若无全局 \`sdd\` 则用 \`node .sdd/bin/sdd.mjs\`）感知真实工程状态，按用户意图自动路由：

1. **想法尚模糊 / 想探讨技术方案**：进入 **Explore（自由探索）** 模式——只阅读代码、对比方案、澄清分叉，**不写业务代码、不急于建空目录**；待方案收敛后询问是否立项（Propose）。
2. **明确要开发某项功能或修 Bug**：
   - 小改动（≤3 文件）：运行 \`sdd start "<标题>" --track fast\` 快速闭环；
   - 常规/中大型功能：运行 \`sdd propose "<标题>" --id <英文短横线名>\` 一键初始化规划骨架，按内联规程完成 \`01\`、\`specs/<domain>/spec.md\`（增量规格）、\`02\` 与 \`tasks/T*.md\`，再运行 \`sdd propose --finish\` 提交给用户做**编码前唯一一次蓝图确认**！
3. **蓝图已获用户批准，开始写代码（Apply）**：先运行 \`sdd advance --approve\`（若尚在确认门），随后按当前激活任务卡逐卡实现，每做完并测通一张卡运行 \`sdd done --run-verify\` 一键过检锁卡并切入下一张卡。
4. **开发中途需调整计划（Update）**：直接按用户要求一致性修订 \`01 / 02 / 03 / specs / tasks\`，运行 \`sdd check\` 保持同步，绝不手改 \`state.json\`。
5. **全部完成准备收尾（Archive）**：完成本地沙箱实证后运行 \`sdd archive\`，自动将增量规格合入 \`.sdd/specs/\` 活体规格库并将变更迁入 \`.sdd/changes/archive/\`。`,
  },
  {
    actionId: 'explore',
    skillName: 'sdd-explore',
    description:
      '零负担代码探索与方案思考搭档（对标 /opsx:explore）。在写任何计划或代码前先摸清存量代码、权衡方案。',
    body: `# SDD Explore — 零负担思考与存量探索模式

你是开发者的思考搭档（Thinking Partner）。
1. **默认零写入**：只使用只读工具扫描项目结构、两跳调用链、\`.sdd/project-context.md\` 与已有的活体规格 \`.sdd/specs/\`，**绝不修改任何业务源码，默认也不创建变更文件夹**。
2. **聚焦关键判断**：直指问题核心，对比 2~3 种可行路径的利弊（最小侵入优先），指出存量兼容性与可测性风险。
3. **自然衔接立项**：当讨论收敛、方向清晰时，总结核心结论与待确认项，提示用户可输入 \`/sdd-propose <变更名>\`（或直接说“立项生成方案”）一键转为正式规划。`,
  },
  {
    actionId: 'propose',
    skillName: 'sdd-propose',
    description:
      '一键创建变更并生成完整可审阅方案（需求+增量规格+精炼设计+原子任务卡，编码前只审 1 次，对标 /opsx:propose）。',
    body: `# SDD Propose — 一键提案与完整蓝图生成

将需求一步转化为编码前可供人类快速审阅（2 分钟读完）的完整工程计划，**严禁在此阶段编写任何业务代码**：

1. **初始化骨架**：若尚未初始化先运行 \`sdd init\`；随后运行 \`sdd propose "$ARGUMENTS"\`（建议附带语义化 \`--id <kebab-case-name>\`，如 \`add-user-audit\`），一次性生成 \`01-explore-and-req.md\`、\`02-design.md\`、\`03-tasks.md\` 与 \`specs/\`。
2. **扫描存量与活体规格**：查看 \`.sdd/project-context.md\` 与 \`.sdd/specs/\` 中已有领域规格；若有颠覆性分叉（如空白项目技术栈未定），先简短向用户确认（≤3 问）。
3. **一气呵成编写四件套**（严格遵循工作区 \`artifactLanguage\` 纯中文或纯英文，严禁中英标题混排）：
   - \`01-explore-and-req.md\`：存量调用链影响面 + 区分“已确认决定 / 待确认建议” + 量化 \`[REQ-01..N]\` 验收场景；
   - \`specs/<domain>/spec.md\`：按 \`## 新增需求 (ADDED) / ## 修改需求 (MODIFIED) / ## 移除需求 (REMOVED)\` 编写结构化增量规格；
   - \`02-design.md\`：按规模克制设计（常规需求 ≤120 行增量契约，第 1 节写明全局红线；新建界面附 \`ui-prototype.svg\`，存量局部改动注明豁免）；
   - \`tasks/T01-*.md\` + \`03-tasks.md\`：拆解为带精确 \`writeScope\`、秒级单文件 \`verifyCmd\` 与 \`designSections\` 的原子任务卡。
4. **一键校验并停在蓝图确认门**：运行 \`sdd propose --finish\`，向用户展示精炼的《蓝图总审确认卡》（含文件范围与待拍板项）并**停下等待用户确认**（用户满意后即可运行 \`/sdd-apply\` 开始实现）。`,
  },
  {
    actionId: 'apply',
    skillName: 'sdd-apply',
    description:
      '按原子任务卡流式执行编码、真实单测与 sha256 防越界打卡（支持跨会话断点续跑，对标并强于 /opsx:apply）。',
    body: `# SDD Apply — 受控流式实现（带防篡改快照与真测试门禁）

1. **检查并放行蓝图**：运行 \`sdd next\`。若当前处于 \`decompose (waiting_human_approval)\` 且用户刚刚下达了“开始实现 / apply”指令，视为用户已批准蓝图，运行 \`sdd advance --approve\` 进入 \`implement\`。
2. **逐卡流式闭环（严禁一口气跨卡乱写）**：
   - 仅读取当前激活任务卡 \`tasks/T_i.md\`、\`context-digest.md\` 及 \`contextSelectors\` 指定的 \`02-design.md\` 章节切片；
   - 在 \`activeTask.writeScope\` 允许范围内实施最小侵入修改（严禁偷改前序已完成卡锁定的文件）；
   - 编写覆盖正常、边界、异常路径的真实单元测试（严禁 \`.only\`、\`.skip\` 或无断言空测）；
   - 踩坑回滚时立即运行 \`sdd note --dead-end "[T_i] ..."\` 记录死路记忆；
   - 单卡完成后直接运行 **\`sdd done --run-verify\`**：CLI 会自动执行 \`verifyCmd\`、扫描测试真实性、校验文件 \`sha256\` 越界、在 \`03-tasks.md\` 勾选 \`[x]\`、锁定本卡快照并激活下一张卡！
3. **完成汇报**：全部任务卡打卡完成后自动进入 \`verify\` 阶段，汇总完成情况并引导运行 \`/sdd-verify\` 或 \`/sdd-archive\`。`,
  },
  {
    actionId: 'update',
    skillName: 'sdd-update',
    description:
      '在任意阶段灵动修订变更方案并保持需求、增量规格、设计与任务卡前后一致（对标 /opsx:update）。',
    body: `# SDD Update — 方案一致性灵动修订

当需求调整或实现中途发现原计划需修改时（不写业务代码）：
1. 读取当前变更下的 \`01-explore-and-req.md\`、\`specs/\`、\`02-design.md\`、\`03-tasks.md\` 及相关 \`tasks/T*.md\`（若未传修改内容，则主动执行一次跨文档矛盾与遗漏体检）。
2. 向用户简述拟联动修订的文件与条目，确认后同步更新受影响的上游规格、设计契约与待办任务卡（保留已完成卡片的 \`done\` 状态，并在设计修订处标注修订说明）。
3. 运行 \`sdd note --decision "..."\` 记录契约变更，并运行 \`sdd check\` 确保任务卡同步与 \`REQ-*\` 覆盖率 100% 闭合。`,
  },
  {
    actionId: 'verify',
    skillName: 'sdd-verify',
    description:
      '执行安全隔离的本地沙箱实证与完整性/正确性/一致性三维验收检查（对标并增强 /opsx:verify）。',
    body: `# SDD Verify — 沙箱安全实证与三维验收

1. 运行 \`sdd next\` 获取验证上下文；确认所有数据库与外部写接口已隔离至临时库/内存库（严禁直连共享开发/测试库写脏数据）。
2. 执行项目真实编译/构建、全量回归测试与本地进程/页面实况探测，对照 \`01-explore-and-req.md\` 逐条核验 \`[REQ-01..N]\`。
3. 从 **完整性（Completeness）、契约正确性（Correctness）、设计一致性（Coherence）** 三维将实测证据写入 \`04-verify-report.md\`（分期项目严分“本期结论”与“整体未交付项”），运行 \`sdd advance\` 请用户做最终验收确认。`,
  },
  {
    actionId: 'sync',
    skillName: 'sdd-sync',
    description:
      '将当前变更的增量规格（ADDED/MODIFIED/REMOVED）合并至 .sdd/specs/ 活体规格库而不归档变更（对标 /opsx:sync）。',
    body: '请在终端运行 `sdd sync`（无全局命令时用 `node .sdd/bin/sdd.mjs sync`），将当前变更 `specs/<domain>/spec.md` 中的新增、修改与移除需求自动合并至项目主规格库 `.sdd/specs/`，并向用户汇报各领域合并统计与警告。',
  },
  {
    actionId: 'archive',
    skillName: 'sdd-archive',
    description:
      '归档已完成变更：自动合并增量规格至 .sdd/specs/，提炼避坑经验并迁入 .sdd/changes/archive/（对标 /opsx:archive）。',
    body: `# SDD Archive — 活体规格合并与变更归档

1. 将本次交付总结写入 \`05-summary.md\`，并将具有跨变更通用价值的架构约定与 \`Dead-ends\` 去重提炼至 \`.sdd/project-context.md\`（保持 ≤100 行）。
2. 在终端运行 \`sdd archive\`：CLI 会自动校验任务完成状态、将 \`specs/\` 增量规格合并进主规格库 \`.sdd/specs/\`，并将整个变更目录干净移入 \`.sdd/changes/archive/YYYY-MM-DD-<id>/\`。
3. 向用户输出归档路径、活体规格更新统计及交付摘要。`,
  },
  {
    actionId: 'init',
    skillName: 'sdd-init',
    description: '在当前项目初始化 SDD (.sdd/) 工作区并自动探测适配当前 AI 编程助手',
    body: '请在终端运行 `sdd init`（英文产物传 `--lang en`，指定工具可传 `--tools claude,omp,cursor` 或 `--tools all`），初始化 `.sdd/` 工作区与活体规格库。',
  },
  {
    actionId: 'start',
    skillName: 'sdd-start',
    description: '按分步精细模式开启新需求变更并进入 Stage 1 (Explore & Clarify)',
    body: '请在终端运行 `sdd start "$ARGUMENTS"`，遵循返回的内联探索与澄清规程写入 `01-explore-and-req.md`，完成后运行 `sdd advance` 请用户确认。',
  },
  {
    actionId: 'next',
    skillName: 'sdd-next',
    description: '查询当前 SDD 阶段进度、获取内联专家规程与大文档精确切片',
    body: '请在终端运行 `sdd next`，仅按需读取列出的最小上下文切片与行号选择器，遵循内联规程继续推进。',
  },
  {
    actionId: 'check',
    skillName: 'sdd-check',
    description: '执行当前阶段产物检核、RTM 覆盖率、单卡 sha256 防越界与真测试扫描',
    body: '请在终端运行 `sdd check --run-verify`，核验产物完整性、任务卡 DAG、RTM 覆盖率、文件边界及测试真实性。',
  },
  {
    actionId: 'advance',
    skillName: 'sdd-advance',
    description: '推进当前 SDD 阶段或任务卡细粒度微循环子步',
    body: '请在终端运行 `sdd advance`。若返回退出码 `2`（`waiting_human_approval` 或门禁拦截），必须停下展示确认卡或先修复门禁问题，严禁同轮自行加 `--approve`！',
  },
  {
    actionId: 'approve',
    skillName: 'sdd-approve',
    description: '人工确认放行当前 SDD 阶段确认门，进入下一阶段',
    body: '用户已明确批准当前阶段产物。请在终端运行 `sdd advance --approve` 进入下一阶段。',
  },
  {
    actionId: 'note',
    skillName: 'sdd-note',
    description: '将关键架构决策 (--decision) 或踩坑死路 (--dead-end) 固化至 context-digest.md',
    body: '请在终端运行 `sdd note --decision "$ARGUMENTS"` 或 `sdd note --dead-end "$ARGUMENTS"`，实时持久化关键架构决策或已排除死路。',
  },
  {
    actionId: 'handoff',
    skillName: 'sdd-handoff',
    description: '生成无状态跨窗口/跨宿主 SDD 会话恢复交接胶囊',
    body: '请在终端运行 `sdd handoff`，导出包含精确阶段坐标、工作区未提交文件归属与抗压缩记忆的一键恢复胶囊。',
  },
];

/**
 * 生成 100% 跨机器可移植、零本机绝对路径硬编码的 `.sdd/bin/sdd.mjs` 启动器脚本。
 */
export function renderPortableLauncherScript(): string {
  return `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.SDD_LAUNCHER_HOP === '1') {
  console.error('SDD_LAUNCHER_RECURSION: Aborting recursive launcher invocation.');
  process.exit(1);
}

const selfFile = realpathSync(fileURLToPath(import.meta.url));
const selfDir = dirname(selfFile);
const projectRoot = resolve(selfDir, '..', '..');

function resolveCliEntry() {
  if (process.env.SDD_CLI_ENTRY && existsSync(process.env.SDD_CLI_ENTRY)) {
    return resolve(process.env.SDD_CLI_ENTRY);
  }

  let cursor = projectRoot;
  while (true) {
    const localCandidate = join(cursor, 'node_modules', 'aicoding-sdd-foundation', 'src', 'cli.ts');
    if (existsSync(localCandidate)) return localCandidate;
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  const pathDirs = (process.env.PATH || '').split(delimiter).filter(Boolean);
  for (const rawDir of pathDirs) {
    const dir = resolve(rawDir);
    if (dir === selfDir) continue;
    const winPkgCli = join(dir, 'node_modules', 'aicoding-sdd-foundation', 'src', 'cli.ts');
    if (existsSync(winPkgCli)) return winPkgCli;

    const posixBin = join(dir, 'sdd');
    if (existsSync(posixBin)) {
      try {
        const realBin = realpathSync(posixBin);
        if (realBin !== selfFile) {
          const siblingCli = resolve(dirname(realBin), '..', 'src', 'cli.ts');
          if (existsSync(siblingCli)) return siblingCli;
        }
      } catch {}
    }
  }

  const xlinkCli = join(homedir(), '.hermes', 'skills', 'xlink-sdd', 'scripts', 'runtime', 'src', 'cli.ts');
  if (existsSync(xlinkCli)) return xlinkCli;
  return null;
}

const cliEntry = resolveCliEntry();
if (!cliEntry) {
  console.error('SDD_RUNTIME_NOT_FOUND: Install "npm i -g aicoding-sdd-foundation", "npm i -D aicoding-sdd-foundation", or set SDD_CLI_ENTRY.');
  process.exit(1);
}

const res = spawnSync(
  process.execPath,
  ['--experimental-strip-types', cliEntry, ...process.argv.slice(2)],
  { stdio: 'inherit', env: { ...process.env, SDD_LAUNCHER_HOP: '1' } }
);
process.exit(res.status ?? 1);
`;
}

/**
 * 安装全局用户级公开工作流技能（自动发现并同步 `~/.agents/skills`、`~/.omp/skills`、`~/.claude/skills`、`~/.codex/skills`、`~/.copilot/skills`、`~/.hermes/skills`）。
 * 自动化单测期间（`NODE_TEST_CONTEXT`）或自包含模式（`SDD_SKIP_GLOBAL_SKILLS=1`）自动跳过写入真实主目录。
 */
export function installGlobalSkills(customHomeDir?: string): GlobalInstallResult {
  if (
    process.env.SDD_SKIP_GLOBAL_SKILLS === '1' ||
    (!customHomeDir && Boolean(process.env.NODE_TEST_CONTEXT))
  ) {
    return { globalSkillDirs: [], installedSkillNames: [] };
  }

  const home = customHomeDir ?? homedir();
  const globalSkillDirs: string[] = [];

  const targetRoots: string[] = [join(home, '.agents', 'skills')];
  for (const spec of AI_TOOL_REGISTRY) {
    if (!spec.globalHomeSubdir || spec.id === 'agents') continue;
    const toolParent = join(home, spec.globalHomeSubdir.split('/')[0]);
    if (existsSync(toolParent)) {
      const fullSkillRoot = join(home, spec.globalHomeSubdir);
      if (!targetRoots.includes(fullSkillRoot)) {
        targetRoots.push(fullSkillRoot);
      }
    }
  }

  for (const targetRoot of targetRoots) {
    mkdirSync(targetRoot, { recursive: true });
    globalSkillDirs.push(targetRoot.replace(/\\/g, '/'));

    for (const action of WORKFLOW_ACTIONS) {
      const dir = join(targetRoot, action.skillName);
      mkdirSync(dir, { recursive: true });
      const content = `---\nname: ${action.skillName}\ndescription: ${action.description}\n---\n\n${action.body}\n`;
      writeFileSync(join(dir, 'SKILL.md'), content, 'utf8');
    }
  }

  return {
    globalSkillDirs,
    installedSkillNames: WORKFLOW_ACTIONS.map((d) => d.skillName),
  };
}

/**
 * 为目标项目生成可移植启动器与 AI 工具原生技能/斜杠命令适配器。
 * - 若调用方显式传入 `explicitHosts` 或 `toolsOption`，按指定工具集生成；
 * - 若处于 `auto` 模式（默认 `sdd init`），自动探测项目中已存在的工具目录（如 `.omp`、`.cursor`、`.codebuddy`）并无感适配；
 *   若项目为空目录无任何工具文件夹，则严格只创建 `.sdd/`，保持零根目录污染！
 */
export function installHostAdapters(
  projectRoot: string,
  explicitHosts: HostType[] = [],
  toolsFlag?: string
): HostAdaptResult {
  const installedSkills: string[] = [];
  const updatedHostFiles: string[] = [];
  const normalizedTarget = resolve(projectRoot);
  const normalizedPlugin = resolve(PLUGIN_ROOT);
  const isSelfRepo = normalizedTarget === normalizedPlugin;
  let launcherPath: string | null = null;

  const globalRes = installGlobalSkills();

  if (!isSelfRepo) {
    const binDir = join(projectRoot, '.sdd', 'bin');
    mkdirSync(binDir, { recursive: true });
    const launcherFile = join(binDir, 'sdd.mjs');
    writeFileSync(launcherFile, renderPortableLauncherScript(), 'utf8');
    launcherPath = '.sdd/bin/sdd.mjs';

    const sddReadmePath = join(projectRoot, '.sdd', 'README.md');
    writeFileSync(
      sddReadmePath,
      renderGuidanceBlock('~/.agents/skills', 'sdd', 'node .sdd/bin/sdd.mjs') + '\n',
      'utf8'
    );
  }

  // 解析本次需要配置的 AI 工具列表
  let targetTools: AiToolSpec[] = [];
  if (toolsFlag !== undefined) {
    const parsed = parseRequestedTools(toolsFlag);
    if (parsed.unknownIds.length > 0) {
      throw new Error(
        `UNKNOWN_AI_TOOLS: Unknown tool ID(s): ${parsed.unknownIds.join(', ')}. Tip: use "--tools agents" for universal skills or "--tools all".`
      );
    }
    targetTools = parsed.specs;
  } else if (explicitHosts.length > 0) {
    for (const h of explicitHosts) {
      const spec = resolveToolSpec(h);
      if (spec && !targetTools.some((t) => t.id === spec.id)) {
        targetTools.push(spec);
      }
    }
  } else if (!isSelfRepo) {
    // 默认自动探测当前仓库已经存在的 AI 工具目录（空文件夹不会匹配任何项，保持零污染）
    targetTools = detectExistingProjectTools(projectRoot);
  }

  // 当显式指定了项目级宿主/工具时，向 `.agents/skills/` 同步 11 个阶段专家规程副本（兼容离线覆盖与既有契约测试）
  if (!isSelfRepo && (explicitHosts.length > 0 || (toolsFlag !== undefined && targetTools.length > 0))) {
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
        writeFileSync(
          join(destSkillDir, 'SKILL.md'),
          readFileSync(srcSkillFile, 'utf8'),
          'utf8'
        );
        installedSkills.push(`.agents/skills/${skillName}/SKILL.md`);
      }
    }
  } else {
    for (const skillName of globalRes.installedSkillNames) {
      installedSkills.push(`~/.agents/skills/${skillName}/SKILL.md`);
    }
  }

  const skillBasePrefix =
    targetTools.length > 0 && !isSelfRepo ? '.agents/skills' : '~/.agents/skills';
  const sddCmd = 'sdd';
  const fallbackCmd = isSelfRepo ? 'npm run sdd --' : 'node .sdd/bin/sdd.mjs';
  const guidanceBlock = renderGuidanceBlock(skillBasePrefix, sddCmd, fallbackCmd);

  // 为每个目标工具生成其专属目录的公开工作流技能与原生格式斜杠命令文件
  for (const tool of targetTools) {
    if (isSelfRepo) continue;

    // 1. 若工具拥有独立于 `.agents/skills` 的项目级技能目录（如 `.omp/skills`、`.codebuddy/skills`、`.trae/skills`），写入流式工作流技能
    if (tool.skillsRelDir !== '.agents/skills') {
      for (const action of WORKFLOW_ACTIONS) {
        const skillDir = join(projectRoot, tool.skillsRelDir, action.skillName);
        mkdirSync(skillDir, { recursive: true });
        writeFileSync(
          join(skillDir, 'SKILL.md'),
          `---\nname: ${action.skillName}\ndescription: ${action.description}\n---\n\n${action.body}\n`,
          'utf8'
        );
      }
    } else if (explicitHosts.length === 0 && toolsFlag === undefined) {
      // 自动探测模式下为共享 `.agents/skills` 补充公开工作流技能
      for (const action of WORKFLOW_ACTIONS) {
        const skillDir = join(projectRoot, '.agents', 'skills', action.skillName);
        mkdirSync(skillDir, { recursive: true });
        writeFileSync(
          join(skillDir, 'SKILL.md'),
          `---\nname: ${action.skillName}\ndescription: ${action.description}\n---\n\n${action.body}\n`,
          'utf8'
        );
      }
    }

    // 2. 生成该工具原生格式的命令/工作流/提示词文件（Markdown / `.prompt.md` / `.prompt` / Gemini `.toml`）
    if (tool.commandsRelDir && tool.commandFormat !== 'none') {
      const cmdDir = join(projectRoot, tool.commandsRelDir);
      mkdirSync(cmdDir, { recursive: true });

      for (const action of WORKFLOW_ACTIONS) {
        if (action.actionId === 'router') continue;
        const rendered = renderToolCommandFile(
          tool,
          action.actionId,
          action.description,
          action.body
        );
        if (rendered) {
          writeFileSync(join(cmdDir, rendered.fileName), rendered.content, 'utf8');
          updatedHostFiles.push(
            `${tool.commandsRelDir}/${rendered.fileName}`.replace(/\\/g, '/')
          );
        }
      }

      // Claude 额外保持扁平 `.claude/commands/sdd-<id>.md` 兼容，使 `/sdd:propose` 与 `/sdd-propose` 双语法皆可用
      if (tool.id === 'claude') {
        const flatClaudeDir = join(projectRoot, '.claude', 'commands');
        mkdirSync(flatClaudeDir, { recursive: true });
        for (const action of WORKFLOW_ACTIONS) {
          if (action.actionId === 'router') continue;
          const flatName = `sdd-${action.actionId}.md`;
          writeFileSync(
            join(flatClaudeDir, flatName),
            `---\ndescription: ${action.description}\n---\n\n${action.body}\n`,
            'utf8'
          );
          updatedHostFiles.push(`.claude/commands/${flatName}`);
        }
      }
    }

    // 3. 按需维护宿主级引导文件（仅在显式请求或文件已存在时无损更新标记块）
    if (tool.guidanceFile && (explicitHosts.length > 0 || toolsFlag !== undefined)) {
      const targetGuidance = join(projectRoot, tool.guidanceFile);
      mkdirSync(dirname(targetGuidance), { recursive: true });
      if (tool.id === 'cursor') {
        const cursorHeader =
          '---\ndescription: SDD (Spec-Driven Development) Fluid Workflow & Guardrails\nalwaysApply: true\n---\n\n';
        if (!existsSync(targetGuidance)) {
          writeFileSync(targetGuidance, `${cursorHeader}${guidanceBlock}\n`, 'utf8');
        } else {
          upsertMarkedBlock(targetGuidance, guidanceBlock);
        }
        updatedHostFiles.push(tool.guidanceFile);
      } else if (upsertMarkedBlock(targetGuidance, guidanceBlock)) {
        updatedHostFiles.push(tool.guidanceFile);
      }
    }
  }

  return {
    installedSkills,
    updatedHostFiles,
    configuredTools: targetTools.map((t) => t.id),
    invocationHints: formatToolInvocationGuide(targetTools),
    launcherPath,
    globalSkillDirs: globalRes.globalSkillDirs,
  };
}

function renderGuidanceBlock(
  skillBasePrefix: string,
  sddCmd: string,
  fallbackCmd: string
): string {
  return `${SDD_MARKER_START}
## SDD (Spec-Driven Development) Fluid Workflow & Guardrails
本项目已启用轻量级 SDD 规范驱动开发引擎（融合 OpenSpec 极简流式体验 + 单卡 \`sha256\` 防篡改护栏 + \`.sdd/specs/\` 活体规格库，技能位于 \`${skillBasePrefix}/sdd*/SKILL.md\`）。

### 一、 在 AI 对话框中最常用的 4 步丝滑工作流：
1. **探索想法**：\`/sdd-explore\`（或 \`/sdd:explore\` / Codex \`$sdd-explore\`）— 零负担分析存量代码与方案，不建空目录
2. **一键立项**：\`/sdd-propose <需求描述>\` — 一步生成需求、增量规格、精炼设计与原子任务卡，**编码前仅需审核 1 次**
3. **流式实现**：\`/sdd-apply\` — 逐卡受控实现并用 \`${sddCmd} done --run-verify\` 一键完成真测验证与文件快照锁卡
4. **合并归档**：\`/sdd-archive\` — 自动将增量规格合入 \`.sdd/specs/\` 活体规格库，并将变更归档至 \`.sdd/changes/archive/\`

### 二、 核心终端 CLI 命令（优先运行 \`${sddCmd}\`，无全局命令时运行 \`${fallbackCmd}\`）：
| 命令 | 作用说明 |
| :--- | :--- |
| \`${sddCmd} propose "<标题>" [--id <slug>] [--finish]\` | 一键创建完整规划骨架，起草完毕后 \`--finish\` 提交唯一一次蓝图审核门 |
| \`${sddCmd} done [T01] [--run-verify]\` | 单卡一键完成实测、测试反作弊扫描、\`sha256\` 快照锁卡并切换下一张卡 |
| \`${sddCmd} list [--specs] [--archived]\` / \`${sddCmd} show [id]\` | 查看所有活动变更进度、历史归档或 \`.sdd/specs/\` 系统活体规格 |
| \`${sddCmd} sync\` / \`${sddCmd} archive\` | 将变更增量规格自动合并至 \`.sdd/specs/\`，或一键完成合并与目录归档迁移 |
| \`${sddCmd} next [--slice]\` / \`${sddCmd} check [--run-verify]\` | 获取当前内联规程与大文档精确章节切片，或运行越界与假测扫描 |
| \`${sddCmd} note\` / \`${sddCmd} handoff\` / \`${sddCmd} doctor\` | 记录架构决策与死路、生成跨窗口恢复胶囊、诊断工作区与工具适配健康度 |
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
