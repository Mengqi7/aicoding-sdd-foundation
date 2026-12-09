/**
 * @file src/adapters/hostAdapter.ts
 * @description 产品级多宿主安全适配器（融合 OpenSpec `FileView` / `UpdatePlan` / `core` 极简档位 / 自校验指纹防覆盖 / Win32 安全拷贝 / `sdd-judge` 净室评审代理）。
 *
 * v4.0 核心工程升级（落实 `CAP-000`、`CAP-001`、`CAP-003`、`CAP-010` 评审定稿要求）：
 * 1. 解决同名覆盖 Bug：内部 11 个阶段专家规程直接从内存 `EMBEDDED_STAGE_PROTOCOLS` 读取（项目自定义覆盖置于 `.sdd/protocols/`），
 *    与公开工作流技能 `.agents/skills/sdd-*` 彻底解耦，永不互相覆盖。
 * 2. 默认 `profile: 'core'` 极简表面瘦身：默认仅安装 `sdd` 路由 + 7 个流式动作 + `sdd-judge` 独立盲审代理（告别 30+ 杂乱命令污染菜单）；
 *    同时完整支持 `--profile full` 及旧版 `hosts: [...]` 100% 向后兼容。
 * 3. `FileView` + `sdd-content-sha256` 用户修改保护：支持 `--dry-run` 零磁盘写入预览、`--uninstall` 安全卸载；
 *    任何被用户手工改过的技能或命令文件自动归入 `keep_user_modified` 绝不静默覆写（除非显式 `--force`）。
 * 4. 跨版本 Node >=18/20 可移植启动器：优先寻址编译后的零依赖 `dist/cli/index.js`（无需 `--experimental-strip-types`），
 *    彻底兼容企业 Node 18/20 LTS 环境。
 * 5. Windows 零 `EPERM` 安全投递：在 `win32` 平台绝不调用需要特权的 `fs.symlinkSync`，统一采用带指纹对账的安全文件投递。
 */

import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EMBEDDED_STAGE_SKILLS } from '../generated/assets.ts';
import {
  SddCliError,
  type DeliveryMode,
  type HostType,
  type ProfileType,
} from '../core/schema.ts';
import {
  createReconcileFileOps,
  type ReconcileFileOps,
  type ReconcilePlanEntry,
} from '../core/fileView.ts';
import {
  reconcileRemoveManagedFile,
  reconcileWriteManagedFile,
} from '../core/reconcile.ts';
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
  planEntries: ReconcilePlanEntry[];
}

export interface HostAdaptOptions {
  profile?: ProfileType;
  delivery?: DeliveryMode;
  scope?: 'project' | 'global';
  dryRun?: boolean;
  force?: boolean;
  uninstall?: boolean;
  /** 显式要求在业务项目内生成 `.sdd/bin/sdd.mjs` 便携转发脚本（默认关闭，保持业务项目 100% 零运行代码污染） */
  portableLauncher?: boolean;
}

export interface HostAdaptResult {
  installedSkills: string[];
  updatedHostFiles: string[];
  keptUserModifiedFiles: string[];
  planEntries: ReconcilePlanEntry[];
  configuredTools: string[];
  invocationHints: string[];
  launcherPath: string | null;
  globalSkillDirs: string[];
  dryRun: boolean;
}

export interface WorkflowActionDef {
  /** 短动作 ID（用于生成 `/sdd:<id>` 或 `/sdd-<id>` 命令，如 `propose`） */
  actionId: string;
  /** 公开技能目录名（如 `sdd-propose` 或根路由 `sdd`） */
  skillName: string;
  /** 是否属于默认 `core` 精简档位 */
  inCoreProfile: boolean;
  description: string;
  body: string;
}

/**
 * 公开工作流动作注册表（区分 `inCoreProfile: true` 核心黄金流与 `full` 细粒度扩展动作）。
 * 注意：其中引用的每一条 `sdd <cmd> --<flag>` 均受 `tests/governance/docs-and-skills-claims.test.ts` 自动化门禁校验！
 */
export const WORKFLOW_ACTIONS: readonly WorkflowActionDef[] = [
  {
    actionId: 'router',
    skillName: 'sdd',
    inCoreProfile: true,
    description:
      'SDD 规范驱动开发统一路由入口（对标 /openspec）。不确定用哪个命令、想查询进度或连续执行多步时直接唤醒。',
    body: `# SDD 智能路由总入口（Fluid Spec-Driven Development）

当用户唤醒本技能或直接表达需求时，请先在终端运行 \`sdd list --json\` 与 \`sdd status --json\` 感知真实工程状态，按用户意图自动路由：

1. **想法尚模糊 / 想探讨技术方案**：进入 **Explore（自由探索）** 模式——使用宿主原生 \`lsp\` 与只读工具扫描代码、查看 \`.sdd/specs/\` 活体规格，**不写业务代码、不建空目录**；待方案收敛后询问是否立项（Propose）。
2. **明确要开发某项功能或修 Bug**：
   - 小改动（≤3 文件）：运行 \`sdd start "<标题>" --track fast\` 快速闭环；
   - 常规/中大型功能：运行 \`sdd propose "<标题>" --id <英文短横线名>\` 一键初始化规划骨架，完成 \`01\`、\`specs/<domain>/spec.md\`、\`02\` 与 \`tasks/T*.md\`，再运行 \`sdd propose --finish\` 提交**编码前唯一一次蓝图确认**！
3. **蓝图已获用户批准，开始写代码（Apply）**：若尚在确认门先运行 \`sdd advance --approve\`，随后逐卡受控实现；每完成并测通一张卡运行 \`sdd done --run-verify\` 一键完成验证回执与快照锁卡；探索走入死路时运行 \`sdd revert-card --note "..."\` 字节级无损回滚本卡增量并自动打标死路。
4. **开发中途需调整计划（Update）**：一致性修订 \`01 / 02 / 03 / specs / tasks\`，运行 \`sdd check\` 保持同步，绝不手改 \`state.json\`。
5. **独立验收与合并归档（Verify & Archive）**：运行 \`sdd check --packet\` 派发独立只读 \`sdd-judge\` 子代理完成净室双盲验收，随后运行 \`sdd archive\` 自动合并活体规格并迁入 \`.sdd/changes/archive/\`。`,
  },
  {
    actionId: 'explore',
    skillName: 'sdd-explore',
    inCoreProfile: true,
    description:
      '零负担代码探索与方案思考搭档（对标 /opsx:explore）。在写任何计划或代码前先摸清存量调用链与权衡方案。',
    body: `# SDD Explore — 零负担思考与存量探索模式

你是开发者的思考搭档（Thinking Partner）。
1. **默认零写入**：优先使用宿主原生 \`lsp\`（查找引用/实现）与 \`grep\` 扫描两跳调用链、\`.sdd/project-context.md\` 与已有的活体规格 \`.sdd/specs/\`，**绝不修改任何业务源码，默认不创建变更目录**。
2. **聚焦关键判断**：直指问题核心，对比 2~3 种可行路径的利弊（外科手术最小侵入优先），指出存量兼容性与可测性风险。
3. **自然衔接立项**：当讨论收敛后，总结核心结论与待确认项，提示用户可输入 \`/sdd-propose <变更名>\` 一键转为正式规划。`,
  },
  {
    actionId: 'propose',
    skillName: 'sdd-propose',
    inCoreProfile: true,
    description:
      '一键创建变更并生成完整可审阅方案（需求+增量规格+精炼设计+原子任务卡，编码前只审 1 次，对标 /opsx:propose）。',
    body: `# SDD Propose — 一键提案与完整蓝图生成

将需求一步转化为编码前可供人类快速审阅的完整工程计划，**严禁在此阶段编写任何业务代码**：

1. **初始化骨架**：若尚未初始化先运行 \`sdd init\`；随后运行 \`sdd propose "$ARGUMENTS"\`（建议附带语义化 \`--id <kebab-case-name>\`），一次性生成 \`01-explore-and-req.md\`、\`02-design.md\`、\`03-tasks.md\` 与 \`specs/\`。
2. **扫描存量与活体规格**：查看 \`.sdd/project-context.md\` 与 \`.sdd/specs/\` 中已有领域规格；若有颠覆性分叉（≤3 问），先向用户确认。
3. **一气呵成编写四件套**（严格遵循工作区 \`artifactLanguage\` 纯中文或纯英文）：
   - \`01-explore-and-req.md\`：两跳影响面 + 区分“已确认决定 / 待确认建议” + 量化 \`[REQ-01..N]\` 验收场景；
   - \`specs/<domain>/spec.md\`：按 \`ADDED / MODIFIED / REMOVED / RENAMED\` 编写结构化增量规格；
   - \`02-design.md\`：第 1 节写明全局红线（常规需求 ≤120 行增量契约；新建界面附 \`ui-prototype.svg\`）；
   - \`tasks/T01-*.md\` + \`03-tasks.md\`：拆解为带精确 \`writeScope\`、真实 \`verifyCmd\` 与 \`designSections\` 的原子任务卡。
4. **一键校验并停在蓝图确认门**：运行 \`sdd propose --finish\`，向用户展示精炼《蓝图总审确认卡》并**停下等待确认**。`,
  },
  {
    actionId: 'apply',
    skillName: 'sdd-apply',
    inCoreProfile: true,
    description:
      '按原子任务卡流式执行编码、真实单测、基线差分防越界与无损回滚打卡（对标并强于 /opsx:apply）。',
    body: `# SDD Apply — 受控流式实现（带无损基线沙箱与防假测回执）

1. **检查并放行蓝图**：运行 \`sdd status\`。若处于 \`decompose (waiting_human_approval)\` 且用户刚下达开始实现指令，运行 \`sdd advance --approve\` 进入 \`implement\`。
2. **逐卡流式闭环（严禁跨卡乱写）**：
   - 仅读取当前激活任务卡 \`tasks/T_i.md\`、置顶的 \`activeScopeWarnings\` 死路预警及 \`contextSelectors\` 指定的 \`02-design.md\` 章节切片；
   - 在 \`activeTask.writeScope\` 允许范围内实施最小侵入修改（严禁偷改前序已锁卡片文件）；
   - 编写覆盖正常、边界、异常路径的真实单元测试（严禁 \`.only\`、\`.skip\`、恒真伪断言或空壳命令）；
   - 若方案走不通需推倒本卡重来，直接运行 **\`sdd revert-card --note "原因"\`**（自动字节级无损恢复本卡增量且不伤卡前未提交代码，并自动绑定作用域记录死路！）；
   - 单卡完成后运行 **\`sdd done --run-verify\`**：自动执行 \`verifyCmd\`、签发 LF 归一化回执、校验文件边界、勾选 \`[x]\` 并切入下一张卡！`,
  },
  {
    actionId: 'update',
    skillName: 'sdd-update',
    inCoreProfile: true,
    description:
      '在任意阶段灵动修订变更方案并保持需求、增量规格、设计与任务卡前后一致（对标 /opsx:update）。',
    body: `# SDD Update — 方案一致性灵动修订

当需求调整或实现中途需修订计划时（不写业务代码）：
1. 读取当前变更下的 \`01-explore-and-req.md\`、\`specs/\`、\`02-design.md\`、\`03-tasks.md\` 及相关 \`tasks/T*.md\`。
2. 同步更新受影响的规格、设计契约与待办任务卡（保留已完成卡片的 \`done\` 状态）。
3. 运行 \`sdd note --decision "..."\` 记录契约变更，并运行 \`sdd check\` 与 \`sdd validate\` 确保覆盖率与规格语法 100% 闭合。`,
  },
  {
    actionId: 'verify',
    skillName: 'sdd-verify',
    inCoreProfile: true,
    description:
      '生成有界净室审计包并调度独立只读裁判代理（sdd-judge）执行双盲沙箱实证验收（闭环运动员兼裁判员问题）。',
    body: `# SDD Verify — 净室双盲沙箱实证与三维验收

1. 在终端运行 **\`sdd check --packet\`** 生成剥离编码过程主观辩解的净室审计包 \`.sdd/.local/verify-packet-<id>.md\`。
2. **优先净室双盲评审**：若当前宿主支持派发子 Agent（如 \`task\` / \`reviewer\` / \`sdd-judge\`），请立即启动一个**全新上下文的只读子 Agent**，令其仅凭该净室审计包、隔离沙箱真实探测与测试命令运行结果核验每一条 \`[REQ-*]\`；若当前宿主不支持子 Agent，请按审计包客观核验并提示用户可在新窗口调用 \`/sdd-judge\` 复核。
3. 从 **完整性（Completeness）、契约正确性（Correctness）、设计一致性（Coherence）** 三维将实证结果写入 \`04-verify-report.md\`，运行 \`sdd advance\` 请用户做最终验收确认。`,
  },
  {
    actionId: 'judge',
    skillName: 'sdd-judge',
    inCoreProfile: true,
    description:
      '独立净室只读验收裁判官（Clean-Room Blind Verifier）。在新会话或独立子 Agent 中对已完成代码执行零偏见契约审计。',
    body: `# SDD Judge — 独立净室双盲验收官规程

你是完全独立的**净室质量裁判官（Clean-Room Verifier）**，你没有参与前序代码编写，绝不轻信任何主观完成声明：
1. 运行 \`sdd check --packet --json\` 获取最新净室审计包路径 \`.sdd/.local/verify-packet-<id>.md\` 并完整读取。
2. 核查所有数据库/外部副作用已隔离至临时库或沙箱环境后，亲自运行项目测试套件与真实命令/接口探测。
3. 逐条核对 \`[REQ-01..N]\` 与增量规格场景是否均有真实代码逻辑与有效测试断言支撑（对 \`REMOVED\` 需求反向确认旧行为已彻底移除）。
4. 如实将发现的 \`CRITICAL / WARNING / SUGGESTION\` 证据写入 \`04-verify-report.md\`。`,
  },
  {
    actionId: 'sync',
    skillName: 'sdd-sync',
    inCoreProfile: true,
    description:
      '将当前变更的四向增量规格（ADDED/MODIFIED/REMOVED/RENAMED）合并至 .sdd/specs/ 活体规格库（对标 /opsx:sync）。',
    body: '请在终端运行 `sdd sync`（无全局命令时用 `node .sdd/bin/sdd.mjs sync`），将当前变更 `specs/<domain>/spec.md` 中的四向增量规格合并至主规格库 `.sdd/specs/`，并汇报统计结果。',
  },
  {
    actionId: 'archive',
    skillName: 'sdd-archive',
    inCoreProfile: true,
    description:
      '归档已完成变更：自动合并增量规格至 .sdd/specs/，提炼避坑经验并迁入 .sdd/changes/archive/（支持 --bulk 批量归档）。',
    body: `# SDD Archive — 活体规格合并与变更归档

1. 将本次交付总结写入 \`05-summary.md\`，审慎评估是否有跨变更通用红线需补充至 \`.sdd/project-context.md\`（保持 ≤100 行）。
2. 在终端运行 \`sdd archive\`（多变更批量归档可运行 \`sdd archive --bulk\`）：CLI 会自动预检任务与规格冲突、合并增量规格进 \`.sdd/specs/\`，并将变更目录迁入 \`.sdd/changes/archive/YYYY-MM-DD-<id>/\`。
3. 向用户输出归档路径、活体规格更新统计及交付摘要。`,
  },
  // === 以下为 `full` 档位扩展细粒度动作（默认 `core` 档位不重复铺满 IDE 菜单，终端 CLI 随时可用） ===
  {
    actionId: 'init',
    skillName: 'sdd-init',
    inCoreProfile: false,
    description: '在当前项目初始化 SDD (.sdd/) 工作区并自动探测适配当前 AI 编程助手',
    body: '请在终端运行 `sdd init`（预览传 `--dry-run`，英文产物传 `--lang en`，指定工具传 `--tools claude,omp`），初始化 `.sdd/` 工作区。',
  },
  {
    actionId: 'start',
    skillName: 'sdd-start',
    inCoreProfile: false,
    description: '按分步精细模式开启新需求变更并进入 Stage 1 (Explore & Clarify)',
    body: '请在终端运行 `sdd start "$ARGUMENTS"`，遵循返回的内联探索与澄清规程写入 `01-explore-and-req.md`，完成后运行 `sdd advance` 请用户确认。',
  },
  {
    actionId: 'next',
    skillName: 'sdd-next',
    inCoreProfile: false,
    description: '查询当前 SDD 阶段进度、获取内联专家规程、作用域死路预警与大文档精确切片',
    body: '请在终端运行 `sdd status`（或兼容别名 `sdd next`），按需读取列出的最小上下文切片与行号选择器继续推进。',
  },
  {
    actionId: 'check',
    skillName: 'sdd-check',
    inCoreProfile: false,
    description: '执行当前阶段产物检核、RTM 覆盖率、基线差分防越界、反假测扫描或 CI 零信任门禁',
    body: '请在终端运行 `sdd check --run-verify`（CI 模式运行 `sdd check --ci`），核验产物完整性、任务卡 DAG、RTM 覆盖率、文件边界及测试真实性。',
  },
  {
    actionId: 'advance',
    skillName: 'sdd-advance',
    inCoreProfile: false,
    description: '推进当前 SDD 阶段或任务卡细粒度微循环子步',
    body: '请在终端运行 `sdd advance`。若返回退出码 `2`（`waiting_human_approval` 或门禁拦截），必须停下展示确认卡或先修复门禁问题，严禁同轮自行加 `--approve`！',
  },
  {
    actionId: 'approve',
    skillName: 'sdd-approve',
    inCoreProfile: false,
    description: '人工确认放行当前 SDD 阶段确认门，进入下一阶段',
    body: '用户已明确批准当前阶段产物。请在终端运行 `sdd advance --approve` 进入下一阶段。',
  },
  {
    actionId: 'note',
    skillName: 'sdd-note',
    inCoreProfile: false,
    description: '将关键架构决策 (--decision) 或自动绑定作用域的踩坑死路 (--dead-end) 固化至 context-digest.md',
    body: '请在终端运行 `sdd note --decision "$ARGUMENTS"` 或 `sdd note --dead-end "$ARGUMENTS"`（CLI 会自动提取当前卡作用域打标）。',
  },
  {
    actionId: 'handoff',
    skillName: 'sdd-handoff',
    inCoreProfile: false,
    description: '生成无状态跨窗口/跨宿主 SDD 会话恢复交接胶囊',
    body: '请在终端运行 `sdd handoff`，导出包含精确阶段坐标、工作区未提交文件归属与抗压缩记忆的一键恢复胶囊。',
  },
];

/**
 * 按档位筛选需要安装的公开工作流动作集合（`core` 档位仅 9 个高内聚入口，砍除冗余菜单噪音）。
 */
export function selectActionsForProfile(profile: ProfileType = 'core'): readonly WorkflowActionDef[] {
  if (profile === 'full') return WORKFLOW_ACTIONS;
  return WORKFLOW_ACTIONS.filter((a) => a.inCoreProfile);
}

/**
 * 生成 100% 跨机器可移植、零本机路径硬编码且兼容 Node >=18/20 LTS 的 `.sdd/bin/sdd.mjs` 启动器脚本：
 * - 优先解析预编译的零依赖 `dist/cli/index.js`（直接 `node dist/cli/index.js`，不带 `--experimental-strip-types`！）；
 * - 仅在未构建的源码开发仓回退使用 `['--experimental-strip-types', srcCliTs]`。
 */
export function renderPortableLauncherScript(): string {
  return `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const selfFile = realpathSync(fileURLToPath(import.meta.url));
const selfDir = dirname(selfFile);
const projectRoot = resolve(selfDir, '..', '..');

const hopStack = (process.env.SDD_LAUNCHER_STACK || '').split(delimiter).filter(Boolean);
if (hopStack.includes(selfFile)) {
  console.error('SDD_LAUNCHER_RECURSION: Aborting recursive launcher invocation.');
  process.exit(1);
}

function probePackageRoot(pkgRoot) {
  const distCli = join(pkgRoot, 'dist', 'cli', 'index.js');
  if (existsSync(distCli)) return { entry: distCli, stripTypes: false };
  const srcCli = join(pkgRoot, 'src', 'cli.ts');
  if (existsSync(srcCli)) return { entry: srcCli, stripTypes: true };
  return null;
}

function resolveCliTarget() {
  if (process.env.SDD_CLI_ENTRY && existsSync(process.env.SDD_CLI_ENTRY)) {
    const p = resolve(process.env.SDD_CLI_ENTRY);
    return { entry: p, stripTypes: p.endsWith('.ts') };
  }

  let cursor = projectRoot;
  while (true) {
    const found = probePackageRoot(join(cursor, 'node_modules', 'aicoding-sdd-foundation'));
    if (found) return found;
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  const pathDirs = (process.env.PATH || '')
    .split(delimiter)
    .map((p) => p.trim().replace(/^"+|"+$/g, ''))
    .filter(Boolean);
  for (const rawDir of pathDirs) {
    const dir = resolve(rawDir);
    if (dir.toLowerCase() === selfDir.toLowerCase()) continue;
    for (const candidate of [
      join(dir, 'node_modules', 'aicoding-sdd-foundation'),
      join(dir, '..', 'lib', 'node_modules', 'aicoding-sdd-foundation'),
    ]) {
      const found = probePackageRoot(candidate);
      if (found) return found;
    }

    const posixBin = join(dir, 'sdd');
    if (existsSync(posixBin)) {
      try {
        const realBin = realpathSync(posixBin);
        if (realBin !== selfFile) {
          for (const relUp of ['..', join('..', '..')]) {
            const sibFound = probePackageRoot(resolve(dirname(realBin), relUp));
            if (sibFound) return sibFound;
          }
        }
      } catch {}
    }
  }

  if (process.platform === 'win32' && process.env.APPDATA) {
    const appDataNpm = probePackageRoot(
      join(process.env.APPDATA, 'npm', 'node_modules', 'aicoding-sdd-foundation')
    );
    if (appDataNpm) return appDataNpm;
  }

  const xlinkFound = probePackageRoot(join(homedir(), '.hermes', 'skills', 'xlink-sdd', 'scripts', 'runtime'));
  if (xlinkFound) return xlinkFound;
  return null;
}

const target = resolveCliTarget();
if (!target) {
  console.error('SDD_RUNTIME_NOT_FOUND: Install "npm i -g aicoding-sdd-foundation", "npm i -D aicoding-sdd-foundation", or set SDD_CLI_ENTRY.');
  process.exit(1);
}

const nodeArgs = target.stripTypes
  ? ['--experimental-strip-types', target.entry, ...process.argv.slice(2)]
  : [target.entry, ...process.argv.slice(2)];

const res = spawnSync(process.execPath, nodeArgs, {
  stdio: 'inherit',
  env: { ...process.env, SDD_LAUNCHER_STACK: [...hopStack, selfFile].join(delimiter) },
});
process.exit(res.status ?? 1);
`;
}

/**
 * 安装全局用户级公开工作流技能（支持 `profile` 档位、自校验指纹防覆盖与 `--dry-run`）。
 */
export function installGlobalSkills(
  customHomeDir?: string,
  options: { profile?: ProfileType; dryRun?: boolean; force?: boolean; uninstall?: boolean } = {}
): GlobalInstallResult {
  if (
    process.env.SDD_SKIP_GLOBAL_SKILLS === '1' ||
    (!customHomeDir && Boolean(process.env.NODE_TEST_CONTEXT))
  ) {
    return { globalSkillDirs: [], installedSkillNames: [], planEntries: [] };
  }

  const home = customHomeDir ?? homedir();
  const ops = createReconcileFileOps(home, options.dryRun ?? false);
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

  const activeActions = selectActionsForProfile(options.profile ?? 'core');
  const activeNames = new Set(activeActions.map((a) => a.skillName));

  for (const targetRoot of targetRoots) {
    if (!options.dryRun && !options.uninstall) {
      mkdirSync(targetRoot, { recursive: true });
    }
    globalSkillDirs.push(targetRoot.replace(/\\/g, '/'));

    if (options.uninstall) {
      for (const action of WORKFLOW_ACTIONS) {
        reconcileRemoveManagedFile(ops, join(targetRoot, action.skillName, 'SKILL.md'), 'global', {
          force: options.force,
        });
      }
      continue;
    }

    for (const action of activeActions) {
      const targetFile = join(targetRoot, action.skillName, 'SKILL.md');
      const raw = `---\nname: ${action.skillName}\ndescription: ${action.description}\n---\n\n${action.body}\n`;
      reconcileWriteManagedFile(ops, targetFile, raw, 'global', { force: options.force });
    }

    // 清理从 full 切换到 core 时多出的未手改旧技能
    for (const action of WORKFLOW_ACTIONS) {
      if (!activeNames.has(action.skillName)) {
        reconcileRemoveManagedFile(ops, join(targetRoot, action.skillName, 'SKILL.md'), 'global');
      }
    }
  }

  return {
    globalSkillDirs,
    installedSkillNames: options.uninstall ? [] : activeActions.map((d) => d.skillName),
    planEntries: ops.getPlanEntries(),
  };
}

function renderSubagentJudgeFile(toolId: 'claude' | 'github-copilot'): string {
  const judgeAction = WORKFLOW_ACTIONS.find((a) => a.actionId === 'judge')!;
  if (toolId === 'claude') {
    return `---\nname: sdd-judge\ndescription: "${judgeAction.description}"\ntools: Read, Grep, Glob, Bash\n---\n\n${judgeAction.body}\n`;
  }
  return `---\nname: sdd-judge\ndescription: "${judgeAction.description}"\n---\n\n${judgeAction.body}\n`;
}

/**
 * 为目标项目安装、更新或卸载 AI 工具适配器（完整支持 `--dry-run`、用户手改文件保护、`core(7+)` 极简档位与 `sdd-judge` 净室评审代理）。
 */
export function installHostAdapters(
  projectRoot: string,
  explicitHosts: HostType[] = [],
  toolsFlag?: string,
  options: HostAdaptOptions = {}
): HostAdaptResult {
  const dryRun = options.dryRun === true;
  const force = options.force === true;
  const uninstall = options.uninstall === true;
  const profile: ProfileType = options.profile ?? 'core';
  const delivery: DeliveryMode = options.delivery ?? 'both';

  const ops = createReconcileFileOps(projectRoot, dryRun);
  const installedSkills: string[] = [];
  const updatedHostFiles: string[] = [];
  const normalizedTarget = resolve(projectRoot);
  const normalizedPlugin = resolve(PLUGIN_ROOT);
  const isSelfRepo = normalizedTarget === normalizedPlugin;
  let launcherPath: string | null = null;

  // 若显式要求 `--scope global`，仅同步全局目录后返回
  if (options.scope === 'global') {
    const globalOnly = installGlobalSkills(undefined, { profile, dryRun, force, uninstall });
    return {
      installedSkills: globalOnly.installedSkillNames.map((n) => `~/.agents/skills/${n}/SKILL.md`),
      updatedHostFiles: [],
      keptUserModifiedFiles: globalOnly.planEntries
        .filter((e) => e.action === 'keep_user_modified')
        .map((e) => e.path),
      planEntries: globalOnly.planEntries,
      configuredTools: [],
      invocationHints: [],
      launcherPath: null,
      globalSkillDirs: globalOnly.globalSkillDirs,
      dryRun,
    };
  }

  const globalRes = uninstall
    ? { globalSkillDirs: [], installedSkillNames: [], planEntries: [] }
    : installGlobalSkills(undefined, { profile, dryRun, force });

  if (!isSelfRepo) {
    const launcherFile = join(projectRoot, '.sdd', 'bin', 'sdd.mjs');
    const sddReadmePath = join(projectRoot, '.sdd', 'README.md');
    if (uninstall || !options.portableLauncher) {
      // 默认不在用户业务工程内生成任何 `.mjs` 代码（真实引擎位于 C 盘 `~/.sdd/bin`），若存在旧版残留则自动清理！
      if (ops.view.exists(launcherFile)) ops.removeFile(launcherFile, 'sdd');
      if (ops.view.exists(sddReadmePath)) ops.removeFile(sddReadmePath, 'sdd');
    } else {
      ops.writeFile(
        launcherFile,
        renderPortableLauncherScript(),
        'sdd',
        !ops.view.exists(launcherFile)
      );
      launcherPath = '.sdd/bin/sdd.mjs';
      reconcileWriteManagedFile(
        ops,
        sddReadmePath,
        renderGuidanceBlock('~/.agents/skills', 'sdd', 'node .sdd/bin/sdd.mjs') + '\n',
        'sdd',
        { force: true }
      );
    }
  }

  // 解析目标工具列表
  let targetTools: AiToolSpec[] = [];
  const isLegacyExplicitHosts = explicitHosts.length > 0 && toolsFlag === undefined;

  if (toolsFlag !== undefined) {
    const parsed = parseRequestedTools(toolsFlag);
    if (parsed.unknownIds.length > 0) {
      throw new SddCliError(
        'UNKNOWN_AI_TOOLS',
        `Unknown tool ID(s): ${parsed.unknownIds.join(', ')}.`,
        {
          target: parsed.unknownIds.join(','),
          fix: 'sdd init --tools claude,omp,cursor',
        }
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
    targetTools = detectExistingProjectTools(projectRoot);
  }

  // 向后兼容旧版 `hosts: ['claude', ...]` 契约（`adapter-phase4.test.ts` 校验 `.agents/skills/` 下的 11 个内置技能）
  if (!isSelfRepo && isLegacyExplicitHosts && !uninstall) {
    const stageNames = Object.keys(EMBEDDED_STAGE_SKILLS).sort();
    for (const skillName of stageNames) {
      const destFile = join(projectRoot, '.agents', 'skills', skillName, 'SKILL.md');
      reconcileWriteManagedFile(ops, destFile, EMBEDDED_STAGE_SKILLS[skillName], 'agents', {
        force,
      });
      installedSkills.push(`.agents/skills/${skillName}/SKILL.md`);
    }
  } else if (!uninstall) {
    for (const skillName of globalRes.installedSkillNames) {
      installedSkills.push(`~/.agents/skills/${skillName}/SKILL.md`);
    }
  }

  // 选择本次激活的工作流动作集合（legacy hosts 保持包含 start/next 以兼容旧测试；其余默认使用精炼 core 档位）
  const activeActions = isLegacyExplicitHosts
    ? WORKFLOW_ACTIONS
    : selectActionsForProfile(profile);
  const activeSkillSet = new Set(activeActions.map((a) => a.skillName));
  const activeActionIdSet = new Set(activeActions.map((a) => a.actionId));

  const includeSkills = delivery === 'skills' || delivery === 'both';
  const includeCommands = delivery === 'commands' || delivery === 'both';

  const skillBasePrefix =
    targetTools.length > 0 && !isSelfRepo ? '.agents/skills' : '~/.agents/skills';
  const fallbackCmd = isSelfRepo
    ? 'npm run sdd --'
    : options.portableLauncher
      ? 'node .sdd/bin/sdd.mjs'
      : '~/.sdd/bin/sdd';
  const guidanceBlock = renderGuidanceBlock(skillBasePrefix, 'sdd', fallbackCmd);

  let wroteSharedAgentsSkills = false;

  for (const tool of targetTools) {
    if (isSelfRepo) continue;

    // 1. 投递工作流技能（在 win32 下绝不创建易抛 EPERM 的目录软链；共享 `.agents/skills` 的多工具只写一次防重复！）
    if (includeSkills || tool.commandFormat === 'none') {
      const isSharedAgentsDir = tool.skillsRelDir === '.agents/skills';
      if (!(isSharedAgentsDir && (wroteSharedAgentsSkills || isLegacyExplicitHosts))) {
        if (isSharedAgentsDir) wroteSharedAgentsSkills = true;

        if (uninstall) {
          for (const action of WORKFLOW_ACTIONS) {
            reconcileRemoveManagedFile(
              ops,
              join(projectRoot, tool.skillsRelDir, action.skillName, 'SKILL.md'),
              tool.id,
              { force }
            );
          }
        } else {
          for (const action of activeActions) {
            const skillPath = join(projectRoot, tool.skillsRelDir, action.skillName, 'SKILL.md');
            const rawSkill = `---\nname: ${action.skillName}\ndescription: ${JSON.stringify(action.description)}\n---\n\n${action.body}\n`;
            reconcileWriteManagedFile(ops, skillPath, rawSkill, tool.id, { force });
            if (!isLegacyExplicitHosts) {
              const rel = `${tool.skillsRelDir}/${action.skillName}/SKILL.md`.replace(/\\/g, '/');
              if (!installedSkills.includes(rel)) installedSkills.push(rel);
            }
          }
          // 清理从 full 切回 core 时多余的未手改技能文件
          for (const action of WORKFLOW_ACTIONS) {
            if (!activeSkillSet.has(action.skillName)) {
              reconcileRemoveManagedFile(
                ops,
                join(projectRoot, tool.skillsRelDir, action.skillName, 'SKILL.md'),
                tool.id
              );
            }
          }
        }
      }
    }

    // 2. 投递原生斜杠命令/提示词文件（支持 `--delivery skills` 干净跳过或回收旧命令文件）
    if (tool.commandsRelDir && tool.commandFormat !== 'none') {
      const cmdDir = join(projectRoot, tool.commandsRelDir);
      const fileFormat =
        tool.commandFormat === 'gemini-toml'
          ? 'toml'
          : tool.commandFormat === 'continue-prompt'
            ? 'continue-prompt'
            : 'markdown';

      if (uninstall || !includeCommands) {
        for (const action of WORKFLOW_ACTIONS) {
          if (action.actionId === 'router') continue;
          const rendered = renderToolCommandFile(tool, action.actionId, action.description, action.body);
          if (rendered) {
            reconcileRemoveManagedFile(ops, join(cmdDir, rendered.fileName), tool.id, { force });
          }
          if (tool.id === 'claude') {
            reconcileRemoveManagedFile(
              ops,
              join(projectRoot, '.claude', 'commands', `sdd-${action.actionId}.md`),
              tool.id,
              { force }
            );
          }
        }
      } else {
        for (const action of activeActions) {
          if (action.actionId === 'router') continue;
          const rendered = renderToolCommandFile(
            tool,
            action.actionId,
            action.description,
            action.body
          );
          if (rendered) {
            reconcileWriteManagedFile(ops, join(cmdDir, rendered.fileName), rendered.content, tool.id, {
              format: fileFormat,
              force,
            });
            updatedHostFiles.push(`${tool.commandsRelDir}/${rendered.fileName}`.replace(/\\/g, '/'));
          }
        }

        // 清理非当前档位的冗余命令文件
        for (const action of WORKFLOW_ACTIONS) {
          if (action.actionId === 'router' || activeActionIdSet.has(action.actionId)) continue;
          const rendered = renderToolCommandFile(tool, action.actionId, action.description, action.body);
          if (rendered) {
            reconcileRemoveManagedFile(ops, join(cmdDir, rendered.fileName), tool.id);
          }
        }

        // 仅在 legacy explicitHosts 模式下生成旧版扁平 `.claude/commands/sdd-*.md`，常规模式消除 Claude 双份重复菜单！
        if (tool.id === 'claude' && isLegacyExplicitHosts) {
          const flatClaudeDir = join(projectRoot, '.claude', 'commands');
          for (const action of activeActions) {
            if (action.actionId === 'router') continue;
            const flatName = `sdd-${action.actionId}.md`;
            reconcileWriteManagedFile(
              ops,
              join(flatClaudeDir, flatName),
              `---\ndescription: ${JSON.stringify(action.description)}\n---\n\n${action.body}\n`,
              tool.id,
              { force }
            );
            updatedHostFiles.push(`.claude/commands/${flatName}`);
          }
        }
      }
    }

    // 3. 为支持原生自定义子 Agent 的宿主（Claude / GitHub Copilot）投递只读净室裁判代理 `sdd-judge`
    if (tool.id === 'claude' || tool.id === 'github-copilot') {
      const agentRelPath =
        tool.id === 'claude'
          ? '.claude/agents/sdd-judge.md'
          : '.github/agents/sdd-judge.agent.md';
      const agentAbsPath = join(projectRoot, agentRelPath);
      if (uninstall) {
        reconcileRemoveManagedFile(ops, agentAbsPath, tool.id, { force });
      } else {
        reconcileWriteManagedFile(ops, agentAbsPath, renderSubagentJudgeFile(tool.id), tool.id, {
          force,
        });
        updatedHostFiles.push(agentRelPath);
      }
    }

    // 4. 维护宿主引导标记块（严格保留用户原有内容）
    // 4. 维护宿主引导标记块：
    //    - Cursor 使用独立专属规则文件 `.cursor/rules/sdd.mdc`；
    //    - 现代 `--tools` 模式下，仅当项目原本已存在 `CLAUDE.md` / `AGENTS.md` / `.github/copilot-instructions.md` 时才无侵入更新标记块，
    //      保持像 GitHub Copilot 项目仅生成干净的 `.sdd/` + `.github/prompts/` + `.github/skills/`（对齐 OpenSpec 零多余文件体验）；
    //    - 旧版 `--hosts` 显式兼容模式继续按原契约生成。
    if (tool.guidanceFile && (explicitHosts.length > 0 || toolsFlag !== undefined || uninstall)) {
      const targetGuidance = join(projectRoot, tool.guidanceFile);
      if (uninstall) {
        removeMarkedBlockInOps(ops, targetGuidance, tool.id);
      } else if (tool.id === 'cursor') {
        const cursorHeader =
          '---\ndescription: SDD (Spec-Driven Development) Fluid Workflow & Guardrails\nalwaysApply: true\n---\n\n';
        if (!ops.view.exists(targetGuidance)) {
          ops.writeFile(targetGuidance, `${cursorHeader}${guidanceBlock}\n`, tool.id, true);
        } else {
          upsertMarkedBlockInOps(ops, targetGuidance, guidanceBlock, tool.id);
        }
        updatedHostFiles.push(tool.guidanceFile);
      } else if (isLegacyExplicitHosts || ops.view.exists(targetGuidance)) {
        if (upsertMarkedBlockInOps(ops, targetGuidance, guidanceBlock, tool.id)) {
          updatedHostFiles.push(tool.guidanceFile);
        }
      }
    }
  }

  const planEntries = ops.getPlanEntries();
  const keptUserModifiedFiles = planEntries
    .filter((e) => e.action === 'keep_user_modified')
    .map((e) => e.path);

  return {
    installedSkills,
    updatedHostFiles,
    keptUserModifiedFiles,
    planEntries,
    configuredTools: uninstall ? [] : targetTools.map((t) => t.id),
    invocationHints: uninstall ? [] : formatToolInvocationGuide(targetTools),
    launcherPath,
    globalSkillDirs: globalRes.globalSkillDirs,
    dryRun,
  };
}

function renderGuidanceBlock(
  skillBasePrefix: string,
  sddCmd: string,
  fallbackCmd: string
): string {
  return `${SDD_MARKER_START}
## SDD (Spec-Driven Development) Fluid Workflow & Guardrails
本项目已启用工业级 SDD 规范驱动开发引擎（融合极简流式提案 + 单卡基线差分无损沙箱 + \`.sdd/specs/\` 活体规格库 + \`sdd-judge\` 净室双盲验收，技能位于 \`${skillBasePrefix}/sdd*/SKILL.md\`）。

### 一、 在 AI 对话框中最常用的丝滑工作流：
1. **探索想法**：\`/sdd-explore\`（或 \`/sdd:explore\` / Codex \`$sdd-explore\`）— 零负担分析存量调用链与方案，不建空目录
2. **一键立项**：\`/sdd-propose <需求描述>\` — 一步生成需求、增量规格、精炼设计与原子任务卡，**编码前仅需审核 1 次**
3. **受控实现**：\`/sdd-apply\` — 逐卡受控编码，用 \`${sddCmd} done --run-verify\` 签发回执锁卡，走入死胡同时用 \`${sddCmd} revert-card\` 无损回滚
4. **双盲验收与归档**：\`/sdd-verify\`（调度只读 \`sdd-judge\` 净室验收）$\rightarrow$ \`/sdd-archive\`（合并活体规格并迁入 \`archive/\`）

### 二、 核心终端 CLI 命令（任意子目录可直接运行 \`${sddCmd}\`，无全局命令时运行 \`${fallbackCmd}\`）：
| 命令 | 作用说明 |
| :--- | :--- |
| \`${sddCmd} propose "<标题>" [--id <slug>] [--finish]\` | 一键创建完整规划骨架，起草完毕后 \`--finish\` 提交蓝图审核门 |
| \`${sddCmd} status [--slice]\` / \`${sddCmd} instructions [id]\` | 查看产物依赖图、激活卡片、作用域死路预警及大设计文档精确切片 |
| \`${sddCmd} done [T01] [--run-verify]\` / \`${sddCmd} revert-card\` | 单卡一键实测锁卡推进，或探索失败时字节级无损回滚本卡增量并记录死路 |
| \`${sddCmd} check [--run-verify] [--packet] [--ci]\` | 运行基线越界与反假测扫描、导出净室双盲评审包或执行 CI 零信任门禁 |
| \`${sddCmd} list [--specs] [--archived]\` / \`${sddCmd} show [id] [--ref <repo>]\` | 查看变更进度、\`.sdd/specs/\` 活体规格或跨仓只读引用规格 |
| \`${sddCmd} sync\` / \`${sddCmd} archive [--bulk]\` | 四向合并增量规格至主规格库，或完成原子预检归档 |
${SDD_MARKER_END}`;
}

function upsertMarkedBlockInOps(
  ops: ReconcileFileOps,
  filePath: string,
  block: string,
  ownerTool: string
): boolean {
  if (!ops.view.exists(filePath)) {
    ops.writeFile(filePath, `${block}\n`, ownerTool, true);
    return true;
  }
  const existing = ops.view.readText(filePath);
  const startIdx = existing.indexOf(SDD_MARKER_START);
  const endIdx = existing.indexOf(SDD_MARKER_END);
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const updated =
      existing.slice(0, startIdx) +
      block +
      existing.slice(endIdx + SDD_MARKER_END.length);
    if (updated === existing) {
      ops.recordUnchanged(filePath, ownerTool);
    } else {
      ops.writeFile(filePath, updated, ownerTool, false);
    }
    return true;
  }
  if (existing.includes('aicoding-sdd-foundation')) {
    return false;
  }
  const separator = existing.endsWith('\n') ? '\n' : '\n\n';
  ops.writeFile(filePath, `${existing}${separator}${block}\n`, ownerTool, false);
  return true;
}

function removeMarkedBlockInOps(
  ops: ReconcileFileOps,
  filePath: string,
  ownerTool: string
): void {
  if (!ops.view.exists(filePath)) return;
  const existing = ops.view.readText(filePath);
  const startIdx = existing.indexOf(SDD_MARKER_START);
  const endIdx = existing.indexOf(SDD_MARKER_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return;

  const before = existing.slice(0, startIdx).trimEnd();
  const after = existing.slice(endIdx + SDD_MARKER_END.length).trimStart();
  const rest = [before, after].filter(Boolean).join('\n\n');
  const isEmptyCursorStub =
    /^---\ndescription:\s*SDD \(Spec-Driven Development\)[^\n]*\nalwaysApply:\s*true\n---$/s.test(
      rest.trim()
    );
  if (!rest || isEmptyCursorStub) {
    ops.removeFile(filePath, ownerTool);
  } else {
    ops.writeFile(filePath, `${rest}\n`, ownerTool, false);
  }
}
