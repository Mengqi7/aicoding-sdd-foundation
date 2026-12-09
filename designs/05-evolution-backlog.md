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
| **ISS-005** | 轻量 Harness CLI<br>（上下文管理与压缩保护） | **缺少“上下文水位感知、压缩前主动抢救与跨窗口交接包（`sdd handoff`）”能力**，且原 `context-digest.md` 在多卡完成后自动区过长。 | 缺少独立 `handoff` 导出命令；自动区拼接了全部已完成卡片长标题。 | ✅ **已在 v2.0 修复**：新增无状态 `sdd handoff` 恢复胶囊与 `Handoff` 滚动窗口；下一阶段升级为路径标签化死路自动召回（见 `CAP-008`）。 | `FIXED (v2.0)` |
| **ISS-006** | 测试与验证体系<br>（Agent 调度与角色分离） | **“开发者 Agent”与“评测官 Agent”未分离导致上下文污染与自我放水**：同一个 Agent 既写框架又写测试项目，上下文混杂且容易自我妥协。 | 缺乏“裁判 Agent（Judge/Supervisor）调度独立执行者 Agent（Worker）”的双盲测试规程与净室审计数据包。 | ✅ **已在 v4.0.0 闭环（`CAP-010`）**：上线 `sdd check --packet` 有界净室审计包 + `sdd-judge` 独立只读子代理 + `sdd check --ci` 零信任门禁。 | `FIXED (v4.0.0)` |
| **ISS-007** | 插件打包分发与跨宿主命令挂载（`package.json` & `hostAdapter.ts`） | **在外部项目 `D:\new_workspace\ai-coding-test` 中无法直接安装/调用 `sdd` 命令，且缺少完整的宿主命令集与旧版 `.sdd-tools` 残余清理**：之前 `package.json` 的 `bin` 指向不存在的 `dist/cli.js`，且只生成了 2 个 slash command，导致在 OMP 或 Copilot 中无法直接拉起完整流程。 | 1. 缺少零依赖可直接 `npm link` 的 `bin/sdd.mjs` 入口；<br>2. `hostAdapter.ts` 未全量生成 6 个标准动作的 Slash Commands（`.claude/commands/`）与 Copilot Prompts（`.github/prompts/`）；<br>3. `D:\new_workspace\ai-coding-test` 下残留了旧版 `.sdd-tools` 和 `.sdd/project.json`。 | ✅ **已紧急修复并生效**：<br>1. 新增 `bin/sdd.mjs` 并完成全局 `npm link`，任何目录直接敲 `sdd` 均可运行；<br>2. `sdd init` 自动在目标项目生成 `.sdd/bin/sdd.mjs`、全量 11 个 `.agents/skills/`、6 个 `.claude/commands/sdd-*.md` 和 6 个 `.github/prompts/sdd-*.prompt.md`，并清理了 `ai-coding-test` 下的旧版残留。 | `FIXED` |

---

## 二、 Round 1 实战演练复盘结论（`ai-coding-test / change-vxvkgh`）

- 实战项目：`D:\new_workspace\ai-coding-test`（全栈后台管理脚手架：Vue 3 + NestJS + SQLite，共 3 期 14 张任务卡，41 项单元/HTTP/Playwright 浏览器验证全部通过并归档）。
- 完整证据链、8 项实战问题（`DF-01` 产物国际化混排、`DF-02` 假 Q&A、`DF-03` 原型滞后与契约变更标注、`DF-04` 分期升轨与 RTM 精确覆盖、`DF-05` 分期验收防误读与跨期门禁、`DF-06` 非 Git 目录越界检查虚绿、`DF-07` 摘要膨胀、`DF-08` 归档与配置一致性）及 v1.1.0 修复闭环详见 **[`designs/07-dogfood-issues.md`](07-dogfood-issues.md)**。

---

## 三、 v4.0 产品级工程化升级待开发能力清单（Rev.2 — 经三方专家评审收敛定稿版）

> **评审与立项说明**：对标 `D:\new_workspace\OpenSpec`（v2.3.0）源码后，经 **首席系统架构师 + AI Harness 可靠性专家 + VP 产品/DX 专家** 三视角盲审，砍除了初版中偏离 `AGENTS.md` 红线或低 ROI 的膨胀项（全局 CAS 锁 Store 注册表、零 AST 五语言正则 `sdd impact`、4-Shell 补全安装器、三级 Schema Fork 与 TUI `view`），增补了漏诊的 **P0-0 双内核归一与重名覆盖 Bug 修复**，并修正了 `revert-card` 丢代码、Windows 软链 `EPERM`、配置级 Shell RCE 与 CI `git status` 虚绿等 7 项关键工程缺陷。详见 **[`designs/08-productization-and-openspec-fusion-design.md` (Rev.2)](08-productization-and-openspec-fusion-design.md)**。

### 3.1 内核清债与吸收自 OpenSpec 的产品级底座能力（底座重构层）

| 能力编号 | 优先级 | 所属工程域 | 待开发产品能力名称 | 解决的核心工程痛点与评审修正要点 | 核心交付物与验收指标 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **CAP-000** | **P0-Blocker** | 内核归一与命令瘦身 | **双工作流内核合一（`navigator` + `artifactGraph`）、阶段规程物理隔离与 7 技能极简表面** | **评审新抓现网内伤**：激活悬空的 786 行 `artifactGraph.ts` 并消除与 `navigator.ts` 瀑布流的冲突；将内部规程内嵌至 `assets.ts` 修复 `sdd-explore` 重名覆盖 Bug；堵住手动勾选 `[x]` 绕过验证漏洞；顶层 CLI 收敛至 ≤12 个核心动词，默认 `core` 模式精简表面。 | 0 未接线死代码；`sdd status` 与 `sdd instructions` 正式打通；单宿主默认仅生成核心技能无菜单污染；手动改 `[x]` 触发未验证提醒。 | `DONE (v4.0.0)` |
| **CAP-001** | **P0** | 构建分发与运行时 | **内存态资产内嵌（`assets.ts`）、零依赖标准 ESM `dist/` 构建与跨版本 Node 兼容** | 消除对 `node >=22.16 --experimental-strip-types` 的硬依赖；构建期将 `skills/` 与 `templates/` 编译入内存模块（彻底解决 `bun build --compile` 虚拟盘 `ENOENT` 崩溃），升级 `.sdd/bin/sdd.mjs` 与 `package-xlink.mjs`。 | 兼容 Node >=18/20 LTS 毫秒级启动；运行时 0 第三方依赖；`npm pack` 与 xLink 包在无源码 `src/` 下独立运行全绿。 | `DONE (v4.0.0)` |
| **CAP-002** | **P0** | CLI 架构与自愈契约 | **模块化 CLI、单 JSON 报错铁律与可粘贴 `Diagnostic.fix`** | 拆分 750 行单体 `src/cli.ts` 为高内聚子模块；任何报错在 `--json` 下保证 stdout 唯一合法 JSON 且携带平台安全转义的 `fix` 修复命令，严格保持 `0/1/2` 三态退出码。 | `src/cli/` + `src/commands/*` 落地；所有异常路径单测验证 stdout 100% 纯净单 JSON + 非空 `fix` 提示。 | `DONE (v4.0.0)` |
| **CAP-003** | **P0** | 插件安全生命周期 | **虚拟文件系统（`UpdatePlan --dry-run`）、自校验指纹防覆盖对账与 Win32 安全安装器** | 借鉴 OpenSpec `FileView` 实现 `--dry-run` 同构预览与 `--uninstall`；修正 Win32 软链 `EPERM` 陷阱；用内嵌 `sdd-content-sha256` 保护用户手改文件（`keep_user_modified`）。 | 用户手改过的 Skill/Command 在 `sdd update` 与 `--uninstall` 时 100% 保留不丢；Windows 普通权限下零 `EPERM` 报错。 | `DONE (v4.0.0)` |
| **CAP-004** | **P0** | 寻址与并发隔离 | **遇 `.git` 封顶的向上自动寻根与按分支索引的 `.sdd/.local/session.json`** | 支持子目录无感运行 `sdd`，遇 `.git` 边界封顶防止嵌套 `.worktrees/` 穿透污染父仓；将 `activeChangeId` 迁至按分支名索引的 `byBranch[branch]`，自动维护 `.sdd/.gitignore`。 | 子目录执行、单工作树来回 `git switch`、双 Git Worktree 并行开发均零串号、零配置冲突。 | `DONE (v4.0.0)` |
| **CAP-005** | **P2** | 轻量跨仓规格协同 | **无状态跨仓只读规格引用索引（Config `references`，零全局锁）** | 砍掉违反 `AGENTS.md` 红线 1 的 CAS 文件锁与重型全局 Store/Workset 注册表；通过配置声明相对路径 `"references": [{ "id": "api", "path": "../backend" }]`，注入 `<=4KB` 只读领域摘要与 `sdd show --ref`。 | 零文件锁打通 UI + Backend + Algorithm 多仓活体规格感知与按需查询。 | `DONE (v4.0.0)` |
| **CAP-006** | **P1** | 多变更治理与安全钩子 | **并行变更冲突内联预警、预检原子批量归档（`--bulk`）与纯声明式 `lifecycle` 钩子** | 在 `status/check/doctor` 内联提示跨变更 `writeScope` 与同领域规格冲突；`sdd archive --bulk` 预演碰撞零脏写；严禁在入库 `config.json` 执行自动 Shell 命令（拦截 `LIFECYCLE_SHELL_FORBIDDEN`），仅支持纯声明式 Agent 指令钩子。 | 同需求冲突批量归档 100% 预检拦截不写脏 `.sdd/specs/`；零 RCE 攻击面。 | `DONE (v4.0.0)` |
| **CAP-007** | **P0** | 工程自洽门禁 | **模板单一真源化与文档-技能-代码声明自检门禁（`docs-and-skills-claims.test.ts`）** | 建立自动化治理单测，扫描全部 `SKILL.md`、`WORKFLOW_ACTIONS`、`README.md` 中的命令与参数，确保与真实 CLI 注册表 100% 对齐，并校验 `assets.ts` 与磁盘模板同步。 | 任何未接线命令或拼写错误的参数在 `npm test` 阶段 100% 拦截报错。 | `DONE (v4.0.0)` |

### 3.2 本产品独创核心优势的“去 Demo 化”硬核强化能力（护城河升维层）

| 能力编号 | 优先级 | 强化核心壁垒 | 待开发产品能力名称 | 评审修正后的核心工程机制与验收指标 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **CAP-008** | **P0** | 单卡无损防越界沙箱 | **基于 `git hash-object` 的开工基线差分沙箱与字节级无损 `sdd revert-card`** | 合并入单一 `.sdd/.local/sandbox/<id>.json`；开工前用 `git hash-object -w`（非 Git 用有界备份）保存脏文件实体字节；真增量归因消除存量脏文件误报，探索失败一键无损恢复并强制追加死路记忆；附 `win32` 原子 `renameSync` 重试。 | 开工前已脏工作区跑 `sdd done` 零误报；`sdd revert-card` 100% 还原卡前脏文件内容不丢一行手写代码。 | `DONE (v4.0.0)` |
| **CAP-009** | **P0** | 零误杀反假测与回执 | **校准版反假测守卫（`testGuard`）与 LF 归一化最新持有者实测回执** | 修复正则字面量词法 Bug 与等长字符串恒真误报；保留字面量检测常量/纯变量恒真断言与假 `verifyCmd`（`echo/true`）；回执直接存入 `state.json`（LF 归一化 + 后序合法修改卡片自动覆盖继承），本地过期仅 `warn` 不死锁。 | 正常等长字符串断言、清理空 `catch`、多卡共改共享文件零误报；Win 开发推 Linux CI 哈希 100% 一致。 | `DONE (v4.0.0)` |
| **CAP-010** | **P1** | 净室双盲验收与 CI | **有界净室评审包（`sdd check --packet` + `sdd-judge` 子代理）与 `git diff` 驱动的 `sdd check --ci`** | 输出 `<=32KB` 净室文件 `.sdd/.local/verify-packet-<id>.md`（剥离过程辩解），由 `/sdd-verify` 调度独立只读 `sdd-judge` 子代理盲审；`sdd check --ci [--base]` 基于 `git diff <merge-base>...HEAD` 校验全量提交边界、规格、RTM 与真实单测执行。 | 跨宿主独立子代理盲审跑通；干净 CI 工作树检出下含越界偷改提交时 `sdd check --ci` 100% 非零拦截。 | `DONE (v4.0.0)` |
| **CAP-011** | **P1** | 零负担抗失忆记忆 | **零参数自动作用域死路打标、跨归档精准召回与关联规格反向提示** | `sdd note --dead-end` 自动提取当前卡 `writeScope` 与脏文件打标；零依赖双向路径匹配当前 + 最近 20 个归档变更，置顶最多 5 条高危死路（`<=600` 字）及关联 `.sdd/specs/` 领域提示。 | 无需手传 `--scope` 即可自动完成路径标注并在后续触碰同模块的卡片中自动置顶预警。 | `DONE (v4.0.0)` |
