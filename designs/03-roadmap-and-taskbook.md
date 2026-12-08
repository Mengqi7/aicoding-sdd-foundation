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
