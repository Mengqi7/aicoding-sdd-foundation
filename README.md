# AI Coding SDD Foundation (`aicoding-sdd-foundation`)

> **跨 AI Agent 宿主的可插拔、能力增强型 SDD（Spec-Driven Development）辅助开发插件**
> **核心架构**：轻量级导航 Harness（骨骼） + 全生命周期专家 Skill 矩阵（灵魂） + 关键节点人工审核（方向盘）

---

## 一、 为什么需要这个插件？（核心定位）

在使用 Claude Code、Codex、xLink生态、Copilot、DeepSeek Harness 等 AI 工具写代码时：
- **裸用 AI Agent（Vibe Coding）**：大模型是“单会话贪婪执行器”，拿到需求直接脑补假设开写、不看存量代码乱造轮子、长对话上下文压缩后严重失忆（重走死路）、顺手乱改无关文件、写空断言假测试糊弄交付。
- **仅装原生 OpenSpec**：只有静态的文件夹和空 Markdown 模板，没有教 AI 怎么做好设计、怎么拆解合理颗粒度的专家方法论；进入 `apply` 阶段后依然是一口气放羊式写代码，管不住越界，也管不到真测试与本地沙箱验证。

**`aicoding-sdd-foundation` 补齐了 AI Agent 最缺的“工程阶段感、专家方法论与抗失忆护栏”**：
1. **骨骼（Lightweight Harness CLI）**：非严格阻断的轻量级副驾驶导航仪。负责追踪阶段进度、按需渐进式切片加载上下文、持久化记录 **`Dead-ends（已试错排除的死路）`** 防止压缩失忆、实时比对 `git diff` 预警文件越界，并在关键咽喉节点请求人工确认。
2. **灵魂（Built-in Stage Skills）**：内置覆盖软件工程全生命周期的 **10 大阶段专家级 Skill**。主 Agent 在不同阶段按需挂载对应 Skill，让不懂架构的人员也能引导 AI 做出高质量的探索、澄清、架构/接口/UI 设计、原子任务卡拆解、受控编码、防假测试、契约级 Code Review 与本地沙箱实证。
3. **弹性轨道（Adaptive Tracks）**：绝不绑架开发者。根据需求规模自动适配 **Fast Track（小改快车道）**、**Standard Track（标准功能流）** 与 **Epic Track（长任务分期滚动流）**。

---

## 二、 核心工作流与内置 Skill 矩阵

```mermaid
flowchart LR
    S1["1. Explore & Clarify<br/>【sdd-explore / clarify】<br/>扫存量调用链 + 追问模糊点"] -->|"🛑 确认点 1"| S2["2. Deep Design<br/>【sdd-design-arch / ui】<br/>接口/数据契约 + UI状态矩阵"]
    S2 -->|"🛑 确认点 2"| S3["3. Smart Decompose<br/>【sdd-task-decompose】<br/>长任务分期 + 1~4文件原子任务卡"]
    S3 -->|"🛑 确认点 3"| S4["4. 单卡微循环 (Task Loop)<br/>【implement ⇄ test ⇄ review】<br/>领单卡 → 编码 → 真单测 → 越界与契约审查"]
    S4 -->|"全卡完成"| S5["5. Sandbox Verify & Archive<br/>【sdd-sandbox-verify / archive】<br/>本地真环境实证 + 经验归档"]
```

| 阶段 | 内置核心 Skill | 阶段产物 (`.sdd/changes/<id>/`) | 核心防跑偏能力 |
| :--- | :--- | :--- | :--- |
| **路由总控** | `sdd-orchestrator` | `state.json` / `context-digest.md` | 感知当前阶段、渐进式加载子 Skill、管理人工确认门 |
| **Stage 1** | `sdd-explore` + `sdd-clarify` | `01-explore-and-req.md` | 测绘两跳调用链与可复用组件；最多 3~5 个架构级追问消除脑补 |
| **Stage 2** | `sdd-design-arch` + `sdd-design-ui` | `02-design.md` | 锁定 API/Schema 契约；前端对齐存量组件库并显式定义 5 大界面状态 |
| **Stage 3** | `sdd-task-decompose` | `03-tasks.md` + `tasks/T*.md` | 超长任务拆 Phase；单卡锁定 1~4 个修改文件半径与独立验证命令 |
| **Stage 4** | `sdd-implement` + `sdd-test` + `sdd-code-review` | 业务代码 + 测试代码 + `context-digest.md` | **单卡受控微循环**：防越界雷达、死路记忆（Dead-ends）、四大假测试反作弊红线、契约一致性审查 |
| **Stage 5 & 6** | `sdd-sandbox-verify` + `sdd-archive` | `04-verify-report.md` + `05-summary.md` | 本地真实环境/进程拉起探测（拒绝烂尾交付）；提炼避坑经验归档 |

---

## 三、 权威设计文档导航（唯一事实源）

本项目采用“架构与设计先行，分阶段渐进实现”的工程模式。任何开发者或 AI Agent 参与本项目前，请按顺序阅读：

| 文档路径 | 核心内容 | 状态 |
| :--- | :--- | :--- |
| **[`AGENTS.md`](AGENTS.md)** | **项目最高行为准则**：产品愿景、解决九大痛点的核心机制、“五做五不做”防跑偏铁律 | **权威生效** |
| **[`designs/01-architecture-and-positioning.md`](designs/01-architecture-and-positioning.md)** | **总体架构与产品设计大纲**：为什么优于裸 Claude Code 与 OpenSpec、双引擎架构、三档弹性轨道、多宿主适配形态 | **权威生效** |
| **[`designs/02-detailed-design-and-skills.md`](designs/02-detailed-design-and-skills.md)** | **详细设计规格**：`.sdd/` 极简目录、`state.json` 与 `context-digest.md` 协议、`sdd` CLI 6 条核心命令、10 大阶段 Skill 详细规格 | **权威生效** |
| **[`designs/03-roadmap-and-taskbook.md`](designs/03-roadmap-and-taskbook.md)** | **分阶段研发路线图与任务书**：Phase 1（骨骼 CLI）→ Phase 2（前半程规划与拆解 Skill）→ Phase 3（后半程微循环与验证 Skill）→ Phase 4（多宿主插件打包） | **权威生效** |
| **[`designs/04-engineering-contracts.md`](designs/04-engineering-contracts.md)** | **工程实施契约与模板规范**：TypeScript 核心接口定义、CLI 精确 I/O 与退出码、任务卡 Frontmatter 自动同步、中途回退协议与标准模板 | **权威生效** |

---

## 四、 极简 CLI 命令一览（Phase 1 实施目标）

```bash
npx sdd init                           # 初始化 .sdd/ 配置及宿主适配引导壳（Claude/Codex/Cursor/Copilot）
npx sdd start "<需求标题>"              # 开启新变更，初始化状态与记忆胶囊，引导进入 Explore 阶段
npx sdd next [--json]                  # 【核心导航】返回当前阶段、应读取的单个 Skill 及最小上下文文件切片
npx sdd check [--json]                 # 【软检核雷达】检查阶段产物完整性 + Git 实际改动是否越出当前任务卡范围
npx sdd note --decision "..." --dead-end "..."  # 记录核心决策与“已排除的死路”，防止上下文压缩后失忆重踩坑
npx sdd advance [--approve]            # 推进单卡微循环或阶段流转（关键节点经人工确认后 --approve 放行）
```


## xLink / xHermes 自包含适配包

本仓库提供 `xlink-sdd` 入口技能和配套 CLI。它是兼容适配产物，不代表已经上架市场或通过赛事资格核验。

```bash
node scripts/package-xlink.mjs --out releases/my-new-release
```
输出目录必须不存在；将输出的 `xlink-sdd/` 目录压成单根 ZIP 后，对照市场要求上传。包内含入口 `SKILL.md`、`scripts/sdd.mjs`、运行代码与模板；无需 npm 全局安装。
在业务项目 cwd 使用安装目录的绝对路径运行 `node "<技能安装目录>/scripts/sdd.mjs" next --json`。
入口将关闭自动全局技能注册；现有普通 CLI 安装行为不变。
详细说明见 `distribution/xlink-sdd/references/INSTALL.md`。
已验证本地打包与 CLI 冒烟；图形界面导入、真实模型使用与市场元数据要求仍待核实。
