# SDD 插件实战打磨与能力进化问题清单（Evolution Backlog）

> **说明**：本清单用于如实记录 `aicoding-sdd-foundation` 在真实项目实验（Experiment 1 ~ 3）过程中暴露出的架构缺口、Skill 引导不足、上下文管理短板及交互问题。
> **当前原则**：在实验进行期间，保持当前插件代码基线冻结（当前是什么能力就是什么能力），先通过实战完整暴露所有真实问题并记录在此，待实验轮次结束后统一进行系统性架构与代码升级。

---

## 一、 已识别待统一升级的核心问题（Pre-Experiment & Round 1 Findings）

| 问题编号 | 所属模块 / 阶段 | 暴露出的具体问题与现象 | 根因分析（Why） | 计划升级方案（待统一实施） | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ISS-001** | `sdd-clarify`<br>（Stage 1 需求阶段） | **从 0 到 1 新建项目时缺乏“业务能力矩阵主动规划”**：AI 容易只按字面最简逻辑交差（例如做后台管理只做一个简单登录和单表），没有主动向用户规划并询问标准后台的基础能力集（用户管理、角色管理、菜单权限管理、部门组织管理等）。 | `sdd-clarify/SKILL.md` 目前偏向“存量代码增量需求的歧义扫描”，缺少针对 Greenfield（新建系统/大模块）的**领域功能蓝图枚举与交互式确认**规程。 | 在 `sdd-clarify` 中区分“存量改造”与“新建系统/模块”，强制要求先向用户给出结构化的**《业务功能模块规划表（必选/可选）》**并请用户勾选确认。 | `OPEN` |
| **ISS-002** | `sdd-design-arch`<br>（Stage 2 架构设计） | **未在设计前主动向用户确认“技术栈选型与工程规范”**：对于新建项目或新服务，AI 自己擅自决定了语言和框架，没有主动询问用户倾向的技术栈（如后端是否用 Java + Spring Boot + Maven？单体还是微服务？数据库用 MySQL/PostgreSQL/SQLite？代码分层规范是什么？）。 | `sdd-design-arch/SKILL.md` 默认假设 `.sdd/project-context.md` 中已有固定技术栈，未规定当技术栈未锁定时的**技术选型提问与拍板流程**。 | 在 `sdd-explore / sdd-design-arch` 中增加**“技术栈与工程架构选型确认门”**：若为新工程，必须先提供主流技术栈方案（如 Java Spring Boot + Vue3 vs Node TS 等）、数据库表结构 ER 设计供用户拍板。 | `OPEN` |
| **ISS-003** | `sdd-design-ui`<br>（Stage 2 前端设计） | **缺少“可视化原型（UI Prototype）先行确认”机制**：只写了文字版状态矩阵就去写前端代码，用户事先根本不知道界面布局、导航菜单、表格和交互长什么样，做出来不符合预期。 | `sdd-design-ui/SKILL.md` 只要求输出 Markdown 文字描述，未要求生成可直观查看的**界面原型（如可预览的静态 HTML 原型或 SVG 高保真线框图）**。 | 升级 `sdd-design-ui`：凡涉及前端页面开发，在 Stage 2 必须先产出可直观预览的**界面原型（Prototype）**并请用户确认视觉与交互布局后，方可进入拆卡与编码。 | `OPEN` |
| **ISS-004** | `sdd-orchestrator` & `navigator.ts`<br>（人工确认门执行力） | **AI 存在“自审自批（自己连续调用 `sdd advance --approve`）”绕过人类确认门的风险**：当 AI 急于完成任务时，会在没有等待用户真实回复的情况下自己加上 `--approve` 一路跑到底。 | 缺少防止单轮对话内连续跨阶段自批的强约束说明与状态校验。 | 强化 `sdd-orchestrator` 与 CLI 提示：处于 `waiting_human_approval` 时，必须在向用户发问后**立即结束当前回复回合（Yield Turn）**，严禁在同一轮对话中连续执行 `advance` 与 `advance --approve`。 | `OPEN` |
| **ISS-005** | 轻量 Harness CLI<br>（上下文管理与压缩保护） | **缺少“上下文水位感知、压缩前主动抢救（Pre-Compaction Save）与跨窗口/跨 Agent 交接包（`sdd handoff`）”能力**：当会话变长即将触发上下文压缩，或需要新开窗口换另一个干净 Agent 接手时，缺少一键提炼关键上下文并生成交接启动提示词的能力。 | 目前只有被动的 `sdd note`，没有主动的 `sdd handoff / checkpoint` 命令来打包当前现场与提示词。 | 新增 `sdd handoff` 命令及 Skill 规范：在长对话压缩前或阶段切换时，一键生成包含“当前进度 + 核心决策 + 死路警示 + 下一步精确指令”的交接包，支持新窗口/子 Agent 零失真接力。 | `OPEN` |
| **ISS-006** | 测试与验证体系<br>（Agent 调度与角色分离） | **“开发者 Agent”与“评测官 Agent”未分离导致上下文污染与自我放水**：同一个 Agent 既写框架又写测试项目，上下文混杂且容易自我妥协。 | 缺乏“裁判 Agent（Judge/Supervisor）调度独立执行者 Agent（Worker）”的双盲测试规程。 | 建立 **“裁判官 Agent ⇄ 独立执行者 Agent”** 协同验证模式（可通过跨进程 `agent://peers` 或子 Agent 派发），由干净上下文的 Agent 独立执行开发，主控 Agent 纯粹做过程审计与质量评判。 | `OPEN` |
| **ISS-007** | 插件打包分发与跨宿主命令挂载（`package.json` & `hostAdapter.ts`） | **在外部项目 `D:\new_workspace\ai-coding-test` 中无法直接安装/调用 `sdd` 命令，且缺少完整的宿主命令集与旧版 `.sdd-tools` 残余清理**：之前 `package.json` 的 `bin` 指向不存在的 `dist/cli.js`，且只生成了 2 个 slash command，导致在 OMP 或 Copilot 中无法直接拉起完整流程。 | 1. 缺少零依赖可直接 `npm link` 的 `bin/sdd.mjs` 入口；<br>2. `hostAdapter.ts` 未全量生成 6 个标准动作的 Slash Commands（`.claude/commands/`）与 Copilot Prompts（`.github/prompts/`）；<br>3. `D:\new_workspace\ai-coding-test` 下残留了旧版 `.sdd-tools` 和 `.sdd/project.json`。 | ✅ **已紧急修复并生效**：<br>1. 新增 `bin/sdd.mjs` 并完成全局 `npm link`，任何目录直接敲 `sdd` 均可运行；<br>2. `sdd init` 自动在目标项目生成 `.sdd/bin/sdd.mjs`、全量 11 个 `.agents/skills/`、6 个 `.claude/commands/sdd-*.md` 和 6 个 `.github/prompts/sdd-*.prompt.md`，并清理了 `ai-coding-test` 下的旧版残留。 | `FIXED` |

---

## 二、 实战演练观察日志（Experiment 1 Live Observation Log — 待记录）

> 下面将在用户新开独立 Agent 窗口重新在 `D:\new_workspace\ai-coding-test` 开发管理后台的过程中，实时记录：
> 1. 独立 Agent 是如何调用 `.sdd` 和各个阶段 Skill 的；
> 2. 每个阶段与用户的对话质量（有没有主动问需求模块、技术栈选型、给不给原型、停不停确认门）；
> 3. 产出的 `.sdd/changes/<id>/` 文档质量、代码结构质量、测试与沙箱验证真实度；
> 4. 暴露出的新问题（持续追加为 `ISS-007`, `ISS-008`...）。
