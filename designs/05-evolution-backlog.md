# SDD 插件实战打磨与能力进化问题清单（Evolution Backlog）

> **说明**：本清单用于如实记录 `aicoding-sdd-foundation` 在真实项目实验（Experiment 1 ~ 3）过程中暴露出的架构缺口、Skill 引导不足、上下文管理短板及交互问题。
> **当前原则**：在实验进行期间，保持当前插件代码基线冻结（当前是什么能力就是什么能力），先通过实战完整暴露所有真实问题并记录在此，待实验轮次结束后统一进行系统性架构与代码升级。

---

## 一、 已识别待统一升级的核心问题（Pre-Experiment & Round 1 Findings）

| 问题编号 | 所属模块 / 阶段 | 暴露出的具体问题与现象 | 根因分析（Why） | 计划升级方案（待统一实施） | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ISS-001** | `sdd-clarify`<br>（Stage 1 需求阶段） | **从 0 到 1 新建项目时缺乏“业务能力矩阵主动规划”与假 Q&A 问题**：AI 容易在未询问用户的情况下直接把默认假设写成已问完的 Q&A 决定。 | `sdd-clarify/SKILL.md` 缺少 Greenfield（新建系统/模块）的模块边界枚举规程，且未区分“用户已确认决定”与“待确认建议”。 | ✅ **已在 v1.1.0 修复（见 `07-dogfood-issues.md` DF-02）**：升级 `sdd-clarify` 强制区分 Greenfield 与存量改造，严格分列“用户已确认决定”与“待用户确认建议”。 | `FIXED (v1.1.0)` |
| **ISS-002** | `sdd-explore` & `sdd-clarify`<br>（技术栈选型） | **新建工程未主动向用户确认技术栈与持久化选型**：在 `ai-coding-test` 中未经独立提问先定下 Vue 3 + NestJS + SQLite。 | 默认假设 `.sdd/project-context.md` 已有固定技术栈，缺少空白工程技术栈待确认规程。 | ✅ **已在 v1.1.0 修复（见 `07-dogfood-issues.md` DF-02）**：空白工程在探索与澄清阶段必须将未锁定的框架与数据库列为待拍板建议并交确认卡 1 审核。 | `FIXED (v1.1.0)` |
| **ISS-003** | `sdd-design-ui`<br>（Stage 2 前端设计） | **缺少“可视化原型（UI Prototype）先行确认”机制**：在 `ai-coding-test` 中用户两次追问才补出 `ui-prototype.svg`。 | `sdd-design-ui/SKILL.md` 原仅要求文字状态矩阵，未强制要求在确认卡 2 附上可预览原型或写明豁免理由。 | ✅ **已在 v1.1.0 修复（见 `07-dogfood-issues.md` DF-03）**：升级 `sdd-design-ui` 与 `navigator.ts` 确认门提示，新建界面必须产出可预览原型或显式注明豁免原因。 | `FIXED (v1.1.0)` |
| **ISS-004** | `sdd-orchestrator` & `navigator.ts`<br>（人工确认门执行力） | **AI 存在未开确认门直接 `--approve` 或自审自批风险**。 | 原 `advanceWorkflow` 允许在 `working` 状态直接传 `--approve` 跳过 `waiting_human_approval`。 | ✅ **已在 v1.1.0 修复**：`navigator.ts` 禁止在开启 `waiting_human_approval` 前执行 `--approve`（返回 Exit 2 拦截），等待确认门时省略内联执行规程防止抢跑。 | `FIXED (v1.1.0)` |
| **ISS-005** | 轻量 Harness CLI<br>（上下文管理与压缩保护） | **缺少“上下文水位感知、压缩前主动抢救与跨窗口交接包（`sdd handoff`）”能力**，且原 `context-digest.md` 在多卡完成后自动区过长。 | 缺少独立 `handoff` 导出命令；自动区拼接了全部已完成卡片长标题。 | `PARTIAL (v1.1.0)`：已压缩 `digest.ts` 自动头部为本期/全量计数（DF-07）；独立 `sdd handoff` 导出命令留待后续迭代。 | `OPEN` |
| **ISS-006** | 测试与验证体系<br>（Agent 调度与角色分离） | **“开发者 Agent”与“评测官 Agent”未分离导致上下文污染与自我放水**：同一个 Agent 既写框架又写测试项目，上下文混杂且容易自我妥协。 | 缺乏“裁判 Agent（Judge/Supervisor）调度独立执行者 Agent（Worker）”的双盲测试规程。 | 建立 **“裁判官 Agent ⇄ 独立执行者 Agent”** 协同验证模式（可通过跨进程 `agent://peers` 或子 Agent 派发），由干净上下文的 Agent 独立执行开发，主控 Agent 纯粹做过程审计与质量评判。 | `OPEN` |
| **ISS-007** | 插件打包分发与跨宿主命令挂载（`package.json` & `hostAdapter.ts`） | **在外部项目 `D:\new_workspace\ai-coding-test` 中无法直接安装/调用 `sdd` 命令，且缺少完整的宿主命令集与旧版 `.sdd-tools` 残余清理**：之前 `package.json` 的 `bin` 指向不存在的 `dist/cli.js`，且只生成了 2 个 slash command，导致在 OMP 或 Copilot 中无法直接拉起完整流程。 | 1. 缺少零依赖可直接 `npm link` 的 `bin/sdd.mjs` 入口；<br>2. `hostAdapter.ts` 未全量生成 6 个标准动作的 Slash Commands（`.claude/commands/`）与 Copilot Prompts（`.github/prompts/`）；<br>3. `D:\new_workspace\ai-coding-test` 下残留了旧版 `.sdd-tools` 和 `.sdd/project.json`。 | ✅ **已紧急修复并生效**：<br>1. 新增 `bin/sdd.mjs` 并完成全局 `npm link`，任何目录直接敲 `sdd` 均可运行；<br>2. `sdd init` 自动在目标项目生成 `.sdd/bin/sdd.mjs`、全量 11 个 `.agents/skills/`、6 个 `.claude/commands/sdd-*.md` 和 6 个 `.github/prompts/sdd-*.prompt.md`，并清理了 `ai-coding-test` 下的旧版残留。 | `FIXED` |

---

## 二、 Round 1 实战演练复盘结论（`ai-coding-test / change-vxvkgh`）

- 实战项目：`D:\new_workspace\ai-coding-test`（全栈后台管理脚手架：Vue 3 + NestJS + SQLite，共 3 期 14 张任务卡，41 项单元/HTTP/Playwright 浏览器验证全部通过并归档）。
- 完整证据链、8 项实战问题（`DF-01` 产物国际化混排、`DF-02` 假 Q&A、`DF-03` 原型滞后与契约变更标注、`DF-04` 分期升轨与 RTM 精确覆盖、`DF-05` 分期验收防误读与跨期门禁、`DF-06` 非 Git 目录越界检查虚绿、`DF-07` 摘要膨胀、`DF-08` 归档与配置一致性）及 v1.1.0 修复闭环详见 **[`designs/07-dogfood-issues.md`](07-dogfood-issues.md)**。
