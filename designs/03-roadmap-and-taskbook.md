# 03. 分阶段研发路线图与任务书（Implementation Roadmap & Task Book）

> **状态**：权威实施计划
> **指导原则**：我们自己开发 `aicoding-sdd-foundation` 时，首先践行“分阶段、小步快跑、每阶段独立闭环验证”的原则。绝不一口气摊大饼，先把轻量 Harness 骨骼搭起来，再逐批注入核心阶段 Skill，最后完成多宿主插件打包与真实案例实测。

---

## 一、 四大研发阶段总览（Phased Roadmap）

```mermaid
flowchart LR
    P1["Phase 1: 骨骼筑基<br/>(Lightweight Harness CLI)<br/>• .sdd/ 极简目录与 state.json<br/>• context-digest 记忆胶囊<br/>• 6条核心命令 (init/start/next/check/note/advance)<br/>• Git 越界雷达 (Scope Check)"]
    
    P2["Phase 2: 前半程规划与拆解 Skill<br/>(Planning & Decomposition Skills)<br/>• sdd-orchestrator (总控路由)<br/>• sdd-explore & sdd-clarify<br/>• sdd-design-arch & sdd-design-ui<br/>• sdd-task-decompose (核心颗粒度拆解)"]
    
    P3["Phase 3: 后半程微循环与验证 Skill<br/>(Execution & Verification Skills)<br/>• sdd-implement (单卡受控编码)<br/>• sdd-test (防假测试生成)<br/>• sdd-code-review (契约对齐审查)<br/>• sdd-sandbox-verify & sdd-archive"]
    
    P4["Phase 4: 多宿主插件化与实战打磨<br/>(Multi-Host Plugin & Dogfooding)<br/>• Claude Code / Codex / Cursor / Copilot 适配器<br/>• 端到端真实需求实测 (Fast/Standard/Epic)<br/>• 插件市场发布包封装"]

    P1 --> P2 --> P3 --> P4
```

---

## 二、 开源优秀 Skill 吸收与融合映射表

在研发 Phase 2 和 Phase 3 的内置 Skill 时，我们遵循 **“站在开源巨人肩膀上，按 SDD 统一契约重写提炼”** 的策略：

| 我们的内置 Skill | 借鉴吸收的业界/开源方法论 | 我们独创的核心增强点（防止直接照搬水土不服） |
| :--- | :--- | :--- |
| **`sdd-explore`** | Scout / Codebase Explorer 模式 | 强制输出 **两跳调用链（Consumers/Providers）** 与 **存量可复用资产清单**，并自动评估复杂度推荐轨道 |
| **`sdd-clarify`** | Superpowers `brainstorming` / DoR 清单 | 限制最多 3~5 个架构级关键问题（附推荐选项），代码能查到的严禁问用户，直接转化为 Given/When/Then 验收场景 |
| **`sdd-design-arch`** | OpenSpec `design.md` / ADR 轻量决策记录 | 强制锁定前后端接口契约（路径/字段/错误码）与数据模型 Schema，防止编码时自由发挥 |
| **`sdd-design-ui`** | `frontend-design` / `vue-pinia` / `vue-router` | 对齐项目存量 UI 库与主题变量，强制显式设计 **5 大界面状态（Initial/Loading/Empty/Success/Error）** |
| **`sdd-task-decompose`** | Superpowers `writing-plans` | **核心杀手锏**：引入“单卡 1~4 文件半径标尺”+“单卡独立验证命令”+“超长任务 Phase 分期机制” |
| **`sdd-implement`** | Superpowers `executing-plans` | 绑定轻量 Harness 的 `Write Scope` 与 `context-digest.md` 中的 `Dead-ends` 死路记忆，严禁顺手重构无关文件 |
| **`sdd-test`** | `test-driven-development` (TDD) | 内置 **AI 四大假测试反作弊红线**（禁无断言、禁 Mock 被测体本身、禁篡改契约、禁 skip） |
| **`sdd-code-review`** | `requesting-code-review` / `codecheck-fix` | 结合 `sdd check` 的 Git 越界雷达，执行“设计契约一致性 + 测试真实性 + 安全规范”三维审查 |
| **`sdd-sandbox-verify`** | `verification-before-completion` | 针对 CLI/API/前端三类形态提供标准本地沙箱实证脚本模式，要求真实进程输出证据 |

---

## 三、 分阶段任务书（Task Book — 后续按阶段逐一执行）

### 📌 Phase 1：轻量级导航 Harness 骨骼开发（Lightweight Harness CLI）
**阶段目标**：清理历史冗余代码，严格依据 [`designs/04-engineering-contracts.md`](04-engineering-contracts.md) 的接口契约，用 TypeScript (Node >= 20/22，零重型依赖) 实现极简、稳定、非严格阻断的 `sdd` CLI 与 `.sdd/` 文件管理内核。

| 任务卡 ID | 任务名称 | 核心产出与修改文件 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- |
| **P1-T00** | **历史遗留残余清理与工程底座规整** | 清理 `scripts/`、`sdd.config.json`、`src/core/eligibility.ts`、`tests/eligibility.test.ts` | 仓库无旧版 Python 与 v4.2 残余文件干扰，`package.json` 与 `tsconfig.json` 脚本干净可用。 |
| **P1-T01** | **核心状态、配置与 Frontmatter 解析器** | `src/core/schema.ts`<br>`src/core/frontmatter.ts`<br>`tests/schema.test.ts` | 严格按 `04-engineering-contracts.md` 实现 `SddProjectConfig`、`ChangeState`、`ActionPacket`、`CheckReport` 接口校验及任务卡 YAML Frontmatter 解析器（自动同步 `tasks/T*.md` 到 `state.json`）。 |
| **P1-T02** | **工作区存储、`project-context` 与 `context-digest` 引擎** | `src/core/workspace.ts`<br>`src/core/digest.ts`<br>`tests/digest.test.ts` | 实现 `.sdd/config.json` (`activeChangeId`)、`.sdd/project-context.md` 与 `.sdd/changes/<id>/` 的创建读写；实现 `context-digest.md` 两区（GENERATED 头部自动刷新 + Decisions/Dead-ends/Handoff 尾部无损追加）渲染器。 |
| **P1-T03** | **导航与流转状态机（`start` / `next` / `advance`）** | `src/core/navigator.ts`<br>`tests/navigator.test.ts` | 实现渐进式加载计算（返回精确的 `activeSkillPaths` 与 `requiredContextFiles`）；实现单卡微循环 (`code -> test -> review -> next card`)、`--approve` 人工确认放行、`--skip-to` 弹性跳步及 `--back-to` 回退重规划。 |
| **P1-T04** | **非严格质量自检与 Git 越界雷达（`check`）** | `src/core/checker.ts`<br>`tests/checker.test.ts` | 实现阶段产物章节检查与任务卡 Frontmatter 自动入库；实现调用 `git status --porcelain` 与当前任务卡 `writeScope` 比对，精确返回 `OUT_OF_SCOPE_EDIT` 越界文件预警（Exit 2 提醒，不死锁崩溃）。 |
| **P1-T05** | **CLI 统一入口封装与子进程端到端测试** | `src/cli.ts`<br>`tests/cli.test.ts` | 组装 `init / start / next / check / note / advance` 6 条命令，严格对齐 `04` 文档的参数、JSON 输出与退出码（`0 / 1 / 2`）；在临时 Git 目录通过真实子进程测试完整正向流转与 `--back-to` 回退流转。 |
> **🛑 Phase 1 人工验收门**：`npm test` 全部通过，且在命令行实测运行 `node src/cli.ts init -> start -> next -> note -> check -> advance` 流程丝滑、输出清晰。

---

### 📌 Phase 2：前半程规划、设计与智能拆解 Skill 研发（Planning & Decomposition Skills）
**阶段目标**：完成从“需求进入”到“拆出高质量可执行任务卡”的 6 个核心 Skill 及配套 Markdown 产物模板。

| 任务卡 ID | 任务名称 | 核心产出文件 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- |
| **P2-T01** | **总控路由 Skill 与阶段产物标准模板** | `skills/sdd-orchestrator/SKILL.md`<br>`templates/01-explore-and-req.md`<br>`templates/02-design.md`<br>`templates/03-tasks.md`<br>`templates/task-card.md` | 编写极简总控路由协议（引导 AI 调 `sdd next`、按需加载子 Skill、展示《阶段决策确认卡》）；完成各阶段高可读性的标准 Markdown 模板。 |
| **P2-T02** | **存量探索与需求澄清 Skill (`sdd-explore` + `sdd-clarify`)** | `skills/sdd-explore/SKILL.md`<br>`skills/sdd-clarify/SKILL.md` | 明确规定两跳调用链探索法、存量可复用组件盘点、轨道复杂度评估标准，以及“最多 3~5 个架构级追问 + Given/When/Then 转化”的完整操作规程。 |
| **P2-T03** | **架构/接口/数据设计与前端 UI 设计 Skill (`sdd-design-arch` + `sdd-design-ui`)** | `skills/sdd-design-arch/SKILL.md`<br>`skills/sdd-design-ui/SKILL.md` | 明确 API/Schema 契约定义规范；融合前端美学与组件工程规范，强制包含组件树、状态流及 5 大界面状态（Initial/Loading/Empty/Success/Error）矩阵。 |
| **P2-T04** | **智能任务拆解与分期 Skill (`sdd-task-decompose`)** | `skills/sdd-task-decompose/SKILL.md` | 制定颗粒度黄金标尺（单卡 1~4 文件、必须含独立验证命令、单向依赖无环、RTM 全覆盖）及长任务分 Phase 滚动拆解规程。 |

> **🛑 Phase 2 人工验收门**：拿一个真实的跨前后端功能需求，让 AI 按照 Phase 1 的 CLI + Phase 2 的 Skill 走完 `Explore -> Clarify -> Design -> Decompose`，检验产出的设计文档和任务卡是否专业、颗粒度是否恰当。

---

### 📌 Phase 3：后半程单卡微循环与沙箱验证 Skill 研发（Execution & Verification Skills）
**阶段目标**：完成编码实现、防假单测、Code Review、本地沙箱实证与归档的 5 个核心 Skill，实现开发质量闭环。

| 任务卡 ID | 任务名称 | 核心产出文件 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- |
| **P3-T01** | **单卡受控编码与防假测试 Skill (`sdd-implement` + `sdd-test`)** | `skills/sdd-implement/SKILL.md`<br>`skills/sdd-test/SKILL.md` | 规定极简上下文读取纪律、文件范围守卫、死路即时记录（`sdd note --dead-end`），以及三类核心测试覆盖与四大假测试反作弊红线。 |
| **P3-T02** | **契约对齐审查 Skill (`sdd-code-review`)** | `skills/sdd-code-review/SKILL.md` | 规定结合 `sdd check` 输出与 `git diff`，从“设计契约一致性、测试真实性、安全与健壮性、代码整洁度”四维进行单卡及整体审查的规程。 |
| **P3-T03** | **本地沙箱验证与归档总结 Skill (`sdd-sandbox-verify` + `sdd-archive`)** | `skills/sdd-sandbox-verify/SKILL.md`<br>`skills/sdd-archive/SKILL.md`<br>`templates/04-verify-report.md`<br>`templates/05-summary.md` | 规定 CLI/API/前端三类项目的本地真环境拉起与探测步骤、验证报告如实记录原则，以及变更归档与全局避坑经验提炼规程。 |

> **🛑 Phase 3 人工验收门**：接着 Phase 2 拆出的任务卡，让 AI 走完单卡微循环（编码 → 测试 → Review）及最终沙箱验证，验证越界提醒、`Dead-ends` 死路记忆与防假测试机制真实生效。

---

### 📌 Phase 4：多宿主插件化适配与实战打磨（Multi-Host Plugin Packaging）
**阶段目标**：将 `sdd` CLI 与 10 大阶段 Skill 封装为可一键安装到主流 AI Agent 的标准插件包。

| 任务卡 ID | 任务名称 | 核心产出与修改文件 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- |
| **P4-T01** | **多宿主无侵入适配器 (`sdd init --host ...`)** | `src/adapters/hostAdapter.ts`<br>`templates/hosts/*`<br>`tests/adapter.test.ts` | 支持为 Claude Code (`CLAUDE.md` + `.claude/commands/sdd/*.md`)、Codex (`AGENTS.md` + `.agents/skills/`)、Cursor (`.cursor/rules/`)、Copilot 生成适配配置，且**严格保留用户原有文件的内容（采用标记区块追加/更新）**。 |
| **P4-T02** | **示例工程与全链路冒烟验证** | `examples/`<br>`package.json` | 清理旧版模拟残余，提供一个干净的端到端演练示例，验证 `npx sdd` 从安装、初始化到全阶段流转的开箱即用体验。 |

---

## 四、 Phase 5（v2.0 升级）：内核硬化、真上下文切片与存量工程专家规程升级

> **背景**：经 `ai-coding-test` 实战演练及独立系统架构专家（`HarnessArchExpert`）与上下文/提示词工程专家（`SkillContextExpert`）双盲评审，v1.x 存在“概念厚重、代码偏薄（Prompt-Heavy, Verification-Thin）”断层。Phase 5 在坚守 `AGENTS.md`“零重型依赖、不劫持宿主、不搞死锁状态机”红线的前提下，将核心防跑偏能力下沉为确定性算法，并全面为源码补齐中文工程注释。

### 4.1 专家评审裁决与取舍表（Expert Critique Decisions）

| 评审项 | 专家裁决 | 采纳/修正/否决的关键工程依据 |
| :--- | :--- | :--- |
| **1. 守卫式状态机 (`advance` 门禁)** | **修正后采纳** | **否决 `<2s` 时间锁与确认令牌**（`Exit 2` 已阻断单行 `&&` 串联，时间锁会误杀自动化测试且防不住多轮工具调用）；**采纳** `implement (review -> done)` 硬拦截越界/篡改已锁卡片/假测试错误、`decompose` 拦截孤儿 `REQ-*`，并提供强制留痕的 `--force --reason "..."` 逃生阀；修复 `verifyCmd` 1MB 缓冲溢出与无报错输出缺陷，支持 `sdd advance --run-verify` 记录 `verifiedAt` 实测凭证。 |
| **2. 单卡文件哈希快照沙箱** | **修正后采纳** | **严禁在 Git 仓库全量遍历哈希大目录**；采用“Git 增量脏文件快路径 + `.snapshots.json` 已完成卡片 `sha256` 锁定比对 + 非 Git 目录 5,000 文件有界快照兜底”，彻底堵死前序 `done` 卡片 `writeScope` 并集越滚越大的篡改漏洞。 |
| **3. 拆卡复杂度与防假测试静态扫描** | **修正后采纳** | 引号感知剥离 YAML `#` 行内注释；识别宽泛目录通配（如裸 `src/`）与非 `fast` 轨道的前后端混改耦合（`BROAD_TASK_SCOPE`）；测试扫描器先剥离注释与字符串字面量再匹配测试框架 `.only/.skip/.todo`、空测试体及多语言（JS/TS/Python/Go/Java/Rust）零断言信号，杜绝字符串字面量与分页 `.skip(n)` 误报。 |
| **4. 安全版 Markdown 章节切片器** | **修正后采纳** | **严禁朴素切片直接替换全文或塞爆 `stdout`**：采用 `<=8KB` 小文档免切、代码块感知标题树、任务卡 `designSections` 显式声明 + 模糊引用解析、**强制置顶 `§1` 全局架构红线 + 附加省略章节行号路标**、零命中 Fail-Open 回退全文，通过 `contextSelectors` 与 `sdd next --slice` 按需供给。 |
| **5. 摘要滚动窗口、`sdd handoff` 与可移植启动器** | **修正后采纳** | 永不自动删减 `Decisions/Dead-ends`，将 `Handoff` 改为保留最近 5 条的有界滚动窗口并增加 `>80行 / >3000字` 水位提示；新增无状态 `sdd handoff` 输出含实时改动现场的紧凑恢复胶囊；重写 `.sdd/bin/sdd.mjs` 为无本机盘符硬编码的四级安全寻址启动器，并修复 `changeId` 路径穿越、`parseArgs` 吞参、Git 中文八进制转义等 8 项底层缺陷。 |
| **6. 11 个内置专家 Skill 精细化升级** | **修正后采纳** | **叫停机械“-40% 字数”指标**（防止砍断 `checker.ts` 标题契约与防假测试表）；修复纯后端误注入 `sdd-design-ui` 及二次重复读 `SKILL.md` 的上下文翻倍问题；植入 `standard vs epic` 契约减负标尺与 **存量老项目（Brownfield）四大安全规程**（外科手术最小 Diff、可测接缝抽取、向后兼容、沙箱数据源隔离）。 |

### 4.2 Phase 5 分步实施任务书（Task Book）

| 任务卡 ID | 任务名称 | 核心产出与修改文件 | 关键必要性与验收标准 |
| :--- | :--- | :--- | :--- |
| **P5-T01** | **基础契约安全加固与稳健 Frontmatter 解析** | `src/core/schema.ts`<br>`src/core/frontmatter.ts`<br>`src/core/workspace.ts` | **[必要·安全底座]** 拦截 `changeId` 路径穿越（`..`）；原子化写入 `state.json`；引号感知剥离 YAML `#` 注释，支持 `designSections`，按 `(phase, numericId)` 排序校验 `T*.md` DAG；补齐完整中文注释。 |
| **P5-T02** | **单卡文件哈希快照沙箱引擎** | `src/core/snapshots.ts` *(新增)*<br>`tests/checker.test.ts` | **[关键·防篡改护栏]** 在卡片完成时锁定已改文件 `sha256` 快照；后续卡片若未声明却篡改前序已完成卡文件立即报越界；非 Git 目录提供有界快照比对，无需 Git 也能抓出越界编辑。 |
| **P5-T03** | **多语言测试反作弊扫描与拆卡粒度检核** | `src/core/checker.ts`<br>`tests/checker.test.ts` | **[关键·防糊弄护栏]** 修复 Git 重命名漏检/中文路径转义/子目录前缀；剥离注释与字符串后精准拦截 `.only`、空测试体与 `.skip/.todo`/零断言；识别宽泛 `writeScope` 与跨端耦合；修复 `verifyCmd` 缓冲上限并附带报错尾部日志。 |
| **P5-T04** | **安全版设计文档章节切片器与 `sdd handoff`** | `src/core/slicer.ts` *(新增)*<br>`src/core/digest.ts`<br>`tests/digest.test.ts` | **[关键·真上下文工程]** 大设计文档按任务卡引用切出精确章节（强制保留 `§1` 全局红线与省略目录行号路标，零命中自动回退）；`Handoff` 滚动保留最近 5 条；实现无状态 `sdd handoff` 跨窗口接力胶囊。 |
| **P5-T05** | **守卫式导航状态机、CLI 参数修复与可移植启动器** | `src/core/navigator.ts`<br>`src/adapters/hostAdapter.ts`<br>`src/cli.ts`<br>`tests/cli.test.ts` | **[关键·流程闭环]** `review -> done` 硬拦截越界与假测试错误（支持 `--force --reason` 留痕放行）；支持 `sdd advance --run-verify`；按需注入 `sdd-design-ui` 并消除重复读 `SKILL.md`；修复 `parseArgs` 布尔旗标吞参；生成跨机器零硬编码的 `.sdd/bin/sdd.mjs`。 |
| **P5-T06** | **11 大阶段 Skill 存量工程化与防过度设计升级（v2.0.0）** | `skills/*/SKILL.md`<br>`designs/04-engineering-contracts.md`<br>`package.json` | **[关键·灵魂升级]** 清除口号与自举细节泄漏（`normalizeRelPath`/`npx sdd`），统一 `05-summary` 3 节模板，植入 `standard vs epic` 设计深度分级与存量老项目（Brownfield）安全规程；全套测试 + `npm pack` + `xlink` 冒烟全绿发布 v2.0.0。 |

---

## 五、 Phase 6（v3.0 升级）：全面对标并超越 `Fission-AI/OpenSpec`（易用性、活体规格库与 21+ 宿主全生态适配）

> **对标基线**：深入拆解 `@fission-ai/openspec` v2.3.0 源码（`src/core/{init,available-tools,specs-apply,archive,command-generation}` 及 `docs-lab/`）后，定位出我们在**易用性、活体规格沉淀、多工具生态适配**三大维度落后于 OpenSpec 的根本原因，并在保留本插件独有的“执行层硬核护栏（单卡 `sha256` 防篡改快照 + 多语言防假测扫描 + 死路记忆）”基础上完成全面融合升级。

### 5.1 对标 `Fission-AI/OpenSpec` 三大核心差距剖析与破局方案

| 对标维度 | OpenSpec v2.3 做对了什么（为什么好用） | 我们此前（v2.0）差在哪里 | v3.0 融合超越方案 |
| :--- | :--- | :--- | :--- |
| **1. 交互易用性<br>(Fluid UX)** | 仅需 4 个符合直觉的对话动作：`/opsx:explore`（纯探讨不建空壳）➔ `/opsx:propose`（**一步生成完整计划**，编码前只审 1 次）➔ `/opsx:apply`（流式勾选完成任务）➔ `/opsx:archive`（一键归档迁入 `archive/`）；终端配齐 `list / show / update / doctor`。 | 流程过于机械琐碎：编码前被拆成 3 次停顿审批，14 张卡要敲 **42 次 `sdd advance`**；缺少 `list / show / update / doctor`；归档后旧目录仍堆积在 `changes/` 下。 | 新增 **`/sdd:explore`（零负担探讨）+ `/sdd:propose`（一键提案立项，1 次总审开写）+ `/sdd:apply`（配 `sdd done` 单卡一键实测过检打卡，减少 70% CLI 调用）+ `/sdd:update`（灵动修订）+ `/sdd:archive`**，并补齐 `sdd list / show / sync / archive / update / doctor`。 |
| **2. 核心规格能力<br>(Living Specs)** | 拥有 **`openspec/specs/<domain>/spec.md` 活体系统规格库**！每次变更只写增量 Delta（`ADDED / MODIFIED / REMOVED`），归档时自动合并进主规格库，使第 2~N 次需求天然掌握全系统当前真实规格；且支持项目 `rules` 按阶段自动注入。 | **只有一次性变更文档，没有活体规格沉淀**：变更归档后需求散落在历史文件夹，下次迭代新功能时 AI 看不到系统已建成模块的全景规格；`config.json` 无项目自定义规则注入。 | 新增 **`src/core/specs.ts` 活体规格与 Delta 自动合并引擎**：支持中英文 `ADDED/新增`、`MODIFIED/修改`、`REMOVED/移除` 增量规格自动合并至 `.sdd/specs/<domain>/spec.md`，归档自动迁入 `.sdd/changes/archive/YYYY-MM-DD-<id>/`；新增 `config.json` 按阶段 `rules` 自动注入。 |
| **3. 插件适配广度<br>(21+ Host Adapters)** | 自动探测项目已装 AI 工具，原生支持 **30+ 工具**（含 `oh-my-pi/omp`、Claude、Codex `$skill`、Cursor、Copilot `.prompt.md`、CodeBuddy、Trae、Cline、Roo、Devin/Windsurf、Gemini `.toml`、Kiro、Qwen、Lingma、Hermes 等），初始化后直接打印对应工具的精确调用指令。 | 仅手写支持 `claude / codex / cursor / copilot` 4 个宿主（连当前正在使用的 `omp` 与仓库已有的 `.codebuddy` 都没适配！），不传 `--hosts` 就不自动探测，也无 `sdd update` 刷新机制。 | 新增 **`src/adapters/toolRegistry.ts`（21 大主流国内外 AI 工具注册表）**：`sdd init` 自动探测仓库已有工具目录（空目录仍保持零污染仅建 `.sdd/`），按各工具原生命令格式（`/sdd:propose`、`/sdd-propose`、`$sdd-propose`、`.toml`、`.prompt.md`）生成命令与技能，并支持 `sdd update` 一键同步。 |

### 5.2 Phase 6 实施任务书（Task Book）

| 任务卡 ID | 任务名称 | 核心产出与修改文件 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **P6-T01** | **活体规格库（Living Specs）与增量 Delta 自动合并归档引擎** | `src/core/specs.ts` *(新增)* | 支持解析中英文 `ADDED / MODIFIED / REMOVED` 需求块并幂等合并至 `.sdd/specs/<domain>/spec.md`；`sdd archive` 自动完成规格合并并将变更目录移入 `.sdd/changes/archive/YYYY-MM-DD-<id>/`。 |
| **P6-T02** | **21+ 主流 AI 编程助手自动探测与原生命令生成注册表** | `src/adapters/toolRegistry.ts` *(新增)*<br>`src/adapters/hostAdapter.ts` | 原生适配 `omp (oh-my-pi)`、`claude`、`codex`、`cursor`、`copilot`、`codebuddy`、`trae`、`cline`、`roocode`、`devin/windsurf`、`kiro`、`gemini (.toml)`、`continue (.prompt)`、`qwen`、`lingma`、`qoder`、`opencode`、`dsh`、`kimi`、`hermes`、`agents`；`sdd init` 自动探测已存在工具目录并打印专属调用提示，`sdd update` 一键刷新。 |
| **P6-T03** | **OpenSpec 同款丝滑流式命令（`propose / done / list / show / sync / archive / doctor`）与规则注入** | `src/core/schema.ts`<br>`src/core/navigator.ts`<br>`src/cli.ts`<br>`README.md` | 实现一键提案 `sdd propose`、单卡一键实测打卡 `sdd done [--run-verify]`（内置 `sha256` 快照与假测拦截并自动勾选 `03-tasks.md` 复选框）、全景列表 `sdd list [--specs] [--archived]`、详情 `sdd show`、诊断 `sdd doctor` 及 `config.rules` 注入；全套中文注释与回归测试 100% 通过，升级版本至 **v3.0.0**。 |

---

## 六、 Phase 7 ~ Phase 9（v4.0 产品级工程化跃升 — 经三方专家架构评审收敛定稿版）

> **评审修正基线**：经首席系统架构师、AI Harness 可靠性专家与 VP 产品/DX 专家联合盲审，砍除了初版中违反 `AGENTS.md` 红线或低 ROI 的膨胀设计（CAS 文件锁全局 Store、零 AST 多语言正则 `sdd impact`、4-Shell 补全安装器、Schema Fork 与 `view` TUI），将研发重心精准锁定在 **“双内核清债归一 + 7 技能极简表面 + 无损基线沙箱 + 零误杀反假测与净室双盲验收”**。
> **权威详细设计依据**：[**`designs/08-productization-and-openspec-fusion-design.md` (Rev.2)**](08-productization-and-openspec-fusion-design.md) & 待开发能力总表 [**`designs/05-evolution-backlog.md` §三**](05-evolution-backlog.md)。

### 📌 Phase 7（v4.0-Alpha）：内核清债归一、零依赖编译分发与无感安全底座

| 任务卡 ID | 对应能力 | 任务名称 | 核心产出目录 / 模块 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- | :--- |
| **P7-T01** | `CAP-000`<br>`CAP-007` | **双内核合一（`workflowEngine`）、阶段规程物理隔离与文档-代码声明自检门禁** | `protocols/*`<br>`src/core/workflowEngine.ts`<br>`tests/governance/docs-and-skills-claims.test.ts` | 消除 786 行 `artifactGraph.ts` 悬空死代码并与 `navigator.ts` 合一，正式打通 `status` 与 `instructions`；迁出内部规程至 `protocols/` 根治 `sdd-explore` 重名覆盖 Bug；修复手动勾选 `[x]` 绕过验证漏洞；上线 `docs-claims` 自动化门禁测试。 |
| **P7-T02** | `CAP-001`<br>`CAP-002` | **内存资产编译（`assets.ts`）、Node 20 标准 ESM `dist/` 构建与 12 动词纯净 CLI** | `scripts/generate-embedded-assets.mjs`<br>`scripts/build.mjs`<br>`src/cli/*` & `src/commands/*` | 彻底告别运行时 `--experimental-strip-types`，产出兼容 Node >=18/20 LTS 的零依赖 `dist/`（同步升级 `.sdd/bin/sdd.mjs` 与 `package-xlink.mjs`）；CLI 收敛为 ≤12 个核心动词，所有报错保证 stdout 唯一合法 JSON + `diagnostic.fix` 且保留 `0/1/2` 退出码。 |
| **P7-T03** | `CAP-004` | **遇 `.git` 封顶的向上寻根与按分支索引的 `.sdd/.local/session.json`** | `src/core/rootResolver.ts` | 任意深度子目录自动向上定位 `.sdd/`（遇 `.git` 边界封顶防嵌套 Worktree 穿透）；`session.json` 按分支键 `byBranch[branch]` 隔离活动变更并自动写入 `.sdd/.gitignore`，解决切分支串号与多人并行冲突。 |
| **P7-T04** | `CAP-003` | **虚拟文件系统（`--dry-run`）、内嵌指纹防覆盖对账与 `core(7)` 极简安装器** | `src/core/fileView.ts`<br>`src/core/reconcile.ts`<br>`src/adapters/hostAdapter.ts` | 默认 `profile: core`（仅装 `sdd` 路由 + 6 核心技能）与 `delivery: skills`（Win32 二级目录安全拷贝零 `EPERM`）；内嵌 `sdd-content-sha256` 100% 保护用户手改文件（`keep_user_modified`）；支持 `--dry-run` 与 `--uninstall`。 |

### 📌 Phase 8（v4.0-Beta）：四大独创核心壁垒的工业级确定性强化

| 任务卡 ID | 对应能力 | 任务名称 | 核心产出目录 / 模块 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- | :--- |
| **P8-T01** | `CAP-008` | **基于 `git hash-object` 的开工基线差分沙箱与字节级无损 `sdd revert-card`** | `src/core/sandbox.ts`<br>`src/commands/execution.ts` | 统一收敛至单一 `.sdd/.local/sandbox/<id>.json`；开工前保存脏文件 Git `blobOid` / 本地有界备份，真增量归因实现存量脏工作区 `sdd done` 零误报；`sdd revert-card` 字节级无损恢复卡前未提交改动并强制记录死路。 |
| **P8-T02** | `CAP-009` | **校准版零误杀反假测守卫（`testGuard`）与 LF 归一化最新持有者回执** | `src/core/testGuard.ts` | 修复正则单引号词法 Bug 与等长字符串恒真误报；精准拦截常量/纯变量恒真断言与 `echo/true` 假 `verifyCmd`；在 `state.json` 记录 LF 归一化哈希并支持后序合法卡片覆盖继承，跨 Win/Linux 零假失效。 |
| **P8-T03** | `CAP-011` | **零参数自动作用域死路打标、跨归档精准召回与关联规格反向提示** | `src/core/memory.ts` | `sdd note --dead-end` 零参数自动提取激活卡 `writeScope` 与脏文件打标；`sdd status / instructions` 自动跨当前与最近 20 个归档变更置顶 `<=5` 条相关死路与关联 `.sdd/specs/` 领域提示。 |
| **P8-T04** | `CAP-010` | **有界净室评审包（`sdd check --packet` + `sdd-judge`）与 `git diff` 驱动的 `check --ci`** | `src/commands/verification.ts`<br>`src/adapters/hostAdapter.ts` | 生成 `<=32KB` 净室评审包并配套只读 `sdd-judge` 子代理规程彻底闭环 `ISS-006`；`sdd check --ci [--base]` 基于 `git diff <merge-base>...HEAD` 在干净 CI 检出下精准拦截越界提交、未闭合 RTM 与假测试。 |

### 📌 Phase 9（v4.0-GA）：轻量级多变更冲突治理、纯声明式钩子与跨仓规格协同

| 任务卡 ID | 对应能力 | 任务名称 | 核心产出目录 / 模块 | 验收标准（Verification Criteria） |
| :--- | :--- | :--- | :--- | :--- |
| **P9-T01** | `CAP-006` | **多活跃变更冲突内联预警、预检原子批量归档（`--bulk`）与安全 `lifecycle` 钩子** | `src/core/specs.ts`<br>`src/core/lifecycle.ts` | `status/check/doctor` 自动预警跨变更 `writeScope` 与同领域规格冲突；`sdd archive --bulk` 全内存预检零脏写；严格模式纯声明式 Agent `lifecycle` 钩子（零 Shell RCE）。 |
| **P9-T02** | `CAP-005` | **无状态跨仓只读规格引用索引（Config `references`）与可选单文件二进制发布** | `src/core/specs.ts`<br>`scripts/build-binary.mjs` | 零文件锁支持配置相对路径引用前后端/算法兄弟仓 `.sdd/specs/`，按需注入 `<=4KB` 摘要目录与 `sdd show --ref`；提供可选跨平台单文件二进制构建脚本，发布 **v4.0.0 GA**。 |
