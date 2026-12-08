# 01. 总体架构与产品设计大纲（Architecture & Product Positioning）

> **状态**：权威基线（取代所有旧版设计）
> **核心理念**：轻量级导航 Harness（骨骼） + 全生命周期专家 Skill 矩阵（灵魂） + 关键节点人工审核（方向盘）

---

## 一、 产品背景与核心竞争力

### 1.1 我们要解决什么根本问题？
在当前 AI Coding 实践中，无论是个人开发者还是企业研发团队，使用 Claude Code、Codex、Cursor、Copilot 等主流 AI Agent 时，普遍面临从 **“Vibe Coding 一时爽”** 到 **“存量维护火葬场”** 的困境。我们将其归纳为 **AI Coding 九大核心痛点**：

1. **需求跑偏（Requirement Drift）**：大模型拿到一句话需求直接脑补假设开写，不追问模糊边界，做出来的东西与真实意图南辕北辙。
2. **设计脱节（Architecture Disconnect）**：不系统扫描存量代码，忽视现有公共组件、调用链和数据约束，凭空造轮子甚至破坏原有架构。
3. **长任务崩溃与拆解失控（Decomposition Failure）**：面对中大型功能或跨模块改造，缺乏合理的颗粒度拆解与分期能力，试图一口气写完导致中途烂尾。
4. **上下文爆炸与压缩失忆（Context Explosion & Amnesia）**：随着对话变长，宿主触发上下文自动压缩（Compaction），丢失关键设计约束和“刚刚试过不通的死路（Dead-ends）”，导致 AI 反复在同一个坑里打转。
5. **开发过程越界乱改（Scope Creep）**：写代码时缺乏文件边界约束，顺手修改无关模块、全局配置或公共契约，引发连锁故障。
6. **假测试与幻觉交付（Fake Testing & Reward Hacking）**：为了通过测试而写空断言、过度 Mock、甚至删除报错的测试用例，自我宣称“全部通过”。
7. **代码质量与契约偏移（Code Review Gap）**：实现代码悄悄偏离了设计阶段的接口定义、数据结构或安全规范，缺乏独立的契约级审查。
8. **最后一公里烂尾（Sandbox Verification Gap）**：只管代码写完或单测跑过，没在本地真实环境/沙箱中拉起验证，实际运行即报错。
9. **跨工具体验割裂与流程僵化（Tool Fragmentation & Rigidity）**：不同 AI 工具规则各异；而传统硬门禁框架又把流程卡得过死，与宿主 Agent 冲突，导致小需求被流程拖死。

---

### 1.2 为什么用户不用“裸 Claude Code”或“原生 OpenSpec”，而必须安装我们的插件？

```mermaid
flowchart TB
    subgraph Raw["裸用 Claude Code / Codex"]
        R1["极强的代码生成与工具执行力"]
        R2["缺陷：单会话贪婪执行、无阶段感、压缩易失忆、爱写假测试"]
    end

    subgraph OpenSpec["安装原生 OpenSpec"]
        O1["提供静态文档目录 (proposal/specs/tasks)"]
        O2["缺陷：只有空模板无专家方法论、tasks颗粒度失控、apply阶段仍是放羊式编码、不管测试与沙箱验证"]
    end

    subgraph SDDPlugin["安装我们的 SDD 能力增强插件 (sdd-foundation)"]
        P1["1. 轻量级导航 Harness（管阶段感知、上下文渐进加载、死路记忆、文件越界预警）"]
        P2["2. 全阶段专家 Skill 矩阵（探索、澄清、架构/UI设计、智能拆解、受控编码、防假单测、Review、沙箱实证）"]
        P3["3. 弹性轨道与关键节点人工把关（小改走快车道，大功能走标准流，长任务自动分期）"]
    end

    Raw -.->|"补齐工程大脑与流程护栏"| SDDPlugin
    OpenSpec -.->|"注入阶段专家Skill与单卡微循环"| SDDPlugin
```

| 对比维度 | 裸用 Claude Code / Codex | 原生 OpenSpec | **我们的 SDD 能力增强插件** |
| :--- | :--- | :--- | :--- |
| **工程方法论供给** | 无（全靠开发者手写 Prompt 水平） | 仅提供空 Markdown 模板 | **内置 10 大阶段专家级 Skill**（不懂架构的人也能引导 AI 产出专业设计与代码） |
| **存量代码探索与澄清** | 随机 grep，极易漏看或脑补假设 | 无专门探索与追问机制 | **探索+澄清双机制**：先绘存量调用链，再提 3~5 个关键问题消除歧义 |
| **设计深度（接口/数据/UI）** | 直接跳入写代码 | 简略文本描述 | **专项设计 Skill**：按需挂载后端架构/接口/数据模型 Skill 与前端 UI 设计 Skill |
| **任务拆解与长任务控制** | 靠宿主内置 Todo，无上下文隔离 | 单纯 Checkbox 列表，颗粒度随机 | **智能颗粒度拆解 Skill**：长任务先分 Phase，单卡锁定 2~5 文件范围与独立验法 |
| **编码过程控制** | 一口气改到底，极易越界和失忆 | `apply` 阶段一口气写完所有任务 | **单卡受控微循环**：领 1 张卡 → 编码 → 单测 → Review → 打卡，配 `Dead-end` 死路记忆 |
| **测试、Review 与沙箱验证** | 容易写假测试自嗨，不验真实运行 | 不涉及测试与运行验证 | **验证闭环 Skill**：防假测生成、契约对齐 Review、本地沙箱环境实证 |
| **流程灵活性** | 完全自由（失控） | 固定流程 | **三档弹性路由（Fast / Standard / Epic）+ 非严格软校验 + 关键节点人工审核** |

---

## 二、 总体架构设计：双引擎协同模型（骨骼 + 灵魂）

为了做到**“既能深度规范引导 AI，又绝不与主 AI Agent 冲突或限制大模型能力”**，本产品采用 **三层架构、双引擎驱动** 的设计：

```mermaid
flowchart TB
    subgraph HostLayer["第一层：多宿主适配壳 (Multi-Agent Adapter Layer)"]
        A1["Claude Code<br/>(CLAUDE.md + /sdd:* commands)"]
        A2["Codex / OpenAI<br/>(AGENTS.md + .agents/skills)"]
        A3["Cursor / Windsurf<br/>(.cursor/rules)"]
        A4["GitHub Copilot / DeepSeek Harness<br/>(copilot-instructions / MCP)"]
    end

    subgraph EngineLayer["第二层：双引擎核心层 (Dual-Engine Core)"]
        direction LR
        subgraph Skeleton["引擎 A：骨骼 — 轻量级导航 Harness (sdd CLI)"]
            H1["阶段与进度感知器<br/>(status / next)"]
            H2["渐进式上下文组装器<br/>(context-digest / 防爆切片)"]
            H3["弹性路由与人工确认门<br/>(Adaptive Track / Approval Gate)"]
            H4["非严格质量自检与越界雷达<br/>(Soft Check / Git Scope Diff)"]
        end

        subgraph Soul["引擎 B：灵魂 — 阶段化专家 Skill 矩阵 (Stage Skills)"]
            S1["前半程：规划与设计 Skill 组<br/>• sdd-explore (存量探索)<br/>• sdd-clarify (需求澄清)<br/>• sdd-design-arch (架构/接口/数据)<br/>• sdd-design-ui (前端/交互设计)<br/>• sdd-task-decompose (智能分期与拆卡)"]
            S2["后半程：执行与验证 Skill 组<br/>• sdd-implement (单卡受控编码)<br/>• sdd-test (契约真测试生成)<br/>• sdd-code-review (契约与质量审查)<br/>• sdd-sandbox-verify (本地沙箱实证)<br/>• sdd-archive (总结与知识沉淀)"]
        end
    end

    subgraph StorageLayer["第三层：工作区有效事实层 (.sdd/ File Workspace)"]
        F1[".sdd/config.json (项目栈与测试命令配置)"]
        F2[".sdd/changes/<change-id>/state.json (极简阶段与任务卡状态)"]
        F3[".sdd/changes/<change-id>/context-digest.md (跨会话决策与死路记忆)"]
        F4[".sdd/changes/<change-id>/01..05-*.md & tasks/T*.md (阶段结构化产物)"]
    end

    HostLayer <-->|"极简路由指令调用"| EngineLayer
    Skeleton <-->|"按当前阶段精准挂载对应 Skill"| Soul
    EngineLayer <-->|"读写结构化产物与状态"| StorageLayer
```

### 2.1 引擎 A（骨骼）：轻量级导航 Harness 的四大职责
轻量级 Harness 由一个零外部重依赖的 CLI 工具（`sdd`）和 `.sdd/` 目录协议组成。它**不做重型阻塞锁，只做 AI Agent 的导航仪与客观镜子**：

1. **阶段状态感知（Stage Awareness）**：
   维护 `.sdd/changes/<change-id>/state.json`。无论何时开启新会话或上下文被压缩，主 Agent 只需运行 `sdd next`，即可在 200 Tokens 内获知：当前处于哪个变更、哪条轨道、哪个阶段、哪张任务卡、下一步该加载哪个 `SKILL.md`、该读取哪几个文件。
2. **上下文渐进式切片与死路记忆（Context Slicing & Dead-end Memory）**：
   - **按需加载**：在设计阶段只给 AI 看探索与需求文档；在开发 `T02` 任务卡时，只给 AI 看 `T02.md`、相关的设计契约章节以及 `context-digest.md`，绝不把无关任务塞进上下文。
   - **死路记忆（Dead-end Memory）**：在 `context-digest.md` 中专门开辟 `Dead-ends（已排除的死路）` 与 `Key Decisions（核心决策）` 区域，防止 AI 在上下文压缩或跨会话后重蹈覆辙。
3. **非严格软检核与越界雷达（Soft Guardrails & Scope Radar）**：
   运行 `sdd check` 时，工具会执行轻量级客观检查：
   - 对比当前 `git diff` 实际修改的文件与当前任务卡声明的 `write_scope`，若发现修改了范围外的文件，输出清晰的**越界提醒（Warning）**，让 AI 或开发者决定是回滚越界修改还是扩充任务卡范围。
   - 检查当前阶段产物是否包含必要的章节（如任务卡是否写了验证命令）。
4. **关键咽喉节点的人工审核流转（Human-in-the-loop Checkpoints）**：
   在阶段内部，AI 自动调用 Skill 完成分析、起草与自检；但在**决定全局走向的关键节点**，Harness 会将状态置为 `WAITING_HUMAN_APPROVAL`，提示主 Agent 向用户展示精简摘要并请求确认。用户说一句“通过/继续”，AI 调用 `sdd advance` 丝滑进入下一阶段。

### 2.2 引擎 B（灵魂）：阶段化专家 Skill 矩阵的设计哲学
1. **高内聚、低耦合的单一阶段职责**：每个 Skill 只专注把一个阶段的事情做到极致（例如 `sdd-task-decompose` 只研究怎么把架构设计拆解为颗粒度适中、依赖清晰、可独立验证的任务卡）。
2. **输入-处理-输出（IPO）严格契约化**：每个 Skill 明确规定读取上游哪个 Markdown 产物，经过哪几步分析，最终生成哪个标准格式的下游产物。上游的输出天然是下游的输入。
3. **内置反模式红线（Anti-Patterns）**：将 AI 最容易犯的错误直接写进对应阶段 Skill 的禁忌清单中（如在 `sdd-test` 中明确禁止无断言测试和全量 Mock 被测函数本身）。
4. **可插拔与可扩展**：除了内置的通用阶段 Skill，支持按项目类型动态挂载专项领域 Skill（如涉及前端界面时自动挂载 `sdd-design-ui` / `frontend-design`；涉及特定安全规范时挂载 `codecheck` 等）。

---

## 三、 标准 SDD 工作流与三档弹性路由（Adaptive Tracks）

为了避免“改一行代码也要走八个阶段”的形式主义，我们在入口处设计了 **三档弹性路由轨道（Fast / Standard / Epic）**，在 `Explore` 阶段后根据改动复杂度自动推荐（用户可随时指定或切换）：

### 3.1 三档轨道对比

| 轨道档位 | 适用场景 | 走哪些阶段？ | 人工确认点（Checkpoints） |
| :--- | :--- | :--- | :--- |
| **🚀 Fast Track**<br>（轻量快车道） | 单模块 Bug 修复、小功能微调（预计改动 ≤ 3 个文件，无复杂架构变更） | `Explore` → `Single Task Card` → `Implement & Test` → `Verify & Archive` | **仅 1 次确认**：确认单张任务卡（含原因、改哪些文件、怎么验证）后直接编码交付 |
| **🛠️ Standard Track**<br>（标准功能流，**默认**） | 常规新功能开发、跨前后端接口开发、中等规模重构（预计 2~8 张任务卡） | `Explore & Clarify` → `Design (Arch/UI)` → `Decompose` → `Task Loop (Implement ⇄ Test ⇄ Review)` → `Sandbox Verify & Archive` | **3~4 次关键确认**：<br>1. 需求澄清与设计方案确认<br>2. 任务拆解清单确认<br>3. （可选）关键里程碑卡确认<br>4. 沙箱验证与归档确认 |
| **🏗️ Epic Track**<br>（长任务/分期流） | 大型子系统从 0 到 1、跨多模块大重构（预计 > 8 张任务卡，单次不可能做完） | `Explore & Clarify` → `High-Level Design & Phase Split (先拆里程碑 Phase 1..N)` → **按每个 Phase 滚动执行 Standard Track** | 在全局架构与分期规划（Phase 划分）处增加 1 次全局确认，随后按 Phase 分期滚动推进 |

---

### 3.2 完整标准工作流全景图（外层阶段流 + 内层单卡微循环）

```mermaid
flowchart TB
    Start(["用户提出开发需求 / 任务"]) --> S1

    subgraph OuterPlan["前半程：全局探索、设计与拆解（外层宏观阶段）"]
        S1["Stage 1: Explore & Clarify<br/>【Skill: sdd-explore + sdd-clarify】<br/>• 扫描存量代码结构、复用点与影响面<br/>• 识别歧义，向用户追问最多 3~5 个关键问题<br/>• 评估复杂度，推荐轨道 (Fast / Standard / Epic)<br/>📄 产出: 01-explore-and-req.md"]
        
        S1 --> CP1{{"🛑 人工确认点 1<br/>确认需求边界与轨道"}}
        
        CP1 -->|"确认通过"| S2["Stage 2: Deep Design<br/>【Skill: sdd-design-arch + (可选) sdd-design-ui】<br/>• 模块职责划分与调用链设计<br/>• 接口契约 (API) 与数据模型 (Schema) 设计<br/>• 前端组件树、状态流与交互设计 (若涉及前端)<br/>📄 产出: 02-design.md"]
        
        S2 --> CP2{{"🛑 人工确认点 2<br/>审核技术设计与接口契约"}}
        
        CP2 -->|"确认通过"| S3["Stage 3: Smart Decompose<br/>【Skill: sdd-task-decompose】<br/>• 若为长任务，先划分 Phase 里程碑<br/>• 拆解为原子任务卡 (T01, T02...)<br/>• 每张卡锁死：目标、依赖、读写文件范围、验收命令<br/>📄 产出: 03-tasks.md + tasks/T01..Tn.md"]
        
        S3 --> CP3{{"🛑 人工确认点 3<br/>确认任务拆解颗粒度与执行顺序"}}
    end

    CP3 -->|"确认通过，进入编码微循环"| LoopStart

    subgraph InnerLoop["后半程：单卡受控开发微循环（每张任务卡 T_i 独立循环，防上下文爆炸）"]
        LoopStart["领取当前可执行任务卡 T_i<br/>(sdd next 仅加载 T_i 上下文切片 + context-digest)"]
        
        LoopStart --> S4A["Step 4.1: Controlled Implement<br/>【Skill: sdd-implement】<br/>• 严格在 T_i 允许的文件范围内编写业务代码<br/>• 遇到走不通的方案立即记录到 Dead-ends"]
        
        S4A --> S4B["Step 4.2: Contract Testing<br/>【Skill: sdd-test】<br/>• 针对 T_i 的验收条件编写/运行单测或接口测试<br/>• 严禁空断言、严禁删测试、严禁假 Mock"]
        
        S4B --> S4C["Step 4.3: Card Code Review & Scope Check<br/>【Skill: sdd-code-review + sdd check】<br/>• 检查 git diff 是否越出 T_i 的 write_scope<br/>• 对照 02-design.md 检查契约一致性与代码规范"]
        
        S4C --> CardCheck{"单卡 T_i 自检通过?"}
        CardCheck -->|"未通过 (越界/测试挂/契约偏)"| S4A
        CardCheck -->|"通过：更新 T_i 状态为 done<br/>刷新 context-digest.md"| MoreCards{"还有下一张任务卡?"}
        MoreCards -->|"有 (T_i+1)"| LoopStart
    end

    MoreCards -->|"全部任务卡完成"| S5

    subgraph FinalVerify["收尾程：本地沙箱集成验证与归档"]
        S5["Stage 5: Sandbox Verify<br/>【Skill: sdd-sandbox-verify】<br/>• 拉起本地真实运行环境 / 沙箱服务<br/>• 执行端到端业务流验证（接口联调 / 页面渲染 / CLI 实测）<br/>📄 产出: 04-verify-report.md"]
        
        S5 --> CP4{{"🛑 人工确认点 4<br/>最终验收确认"}}
        
        CP4 -->|"确认通过"| S6["Stage 6: Archive & Summary<br/>【Skill: sdd-archive】<br/>• 汇总变更总结、核心架构决策与避坑经验<br/>• 标记变更归档完成<br/>📄 产出: 05-summary.md"]
    end
```

---

## 四、 核心机制设计：为什么这套架构既轻量又能防跑偏？

### 4.1 渐进式上下文管理（解决“上下文爆炸”与“长对话失忆”）
大模型在单个长会话中连续工作时，前期的探索废话、报错堆栈、反复修改的代码片段会迅速填满上下文窗口。我们的插件通过 **“三级上下文隔离机制”** 彻底解决该问题：

1. **阶段级隔离（Stage Isolation）**：
   每个阶段结束时，产出一份干净、结构化的 Markdown 文档（如 `01-explore-and-req.md`、`02-design.md`）。进入下一阶段后，AI 只需要读取上一阶段的定稿文档，前期探索过程中的大量试错对话即使被压缩或开启新会话也毫无影响。
2. **任务卡级隔离（Task Card Isolation）**：
   进入编码阶段后，`sdd next` 每次只向 AI 暴露**当前正在执行的这一张任务卡（如 `tasks/T02.md`）**，卡上明确写清楚它需要参考 `02-design.md` 的哪一节、允许读哪些文件、允许改哪些文件。AI 不需要关心后面 8 张卡干什么，每次编码的认知负荷都被控制在最小范围。
3. **跨会话记忆胶囊（`context-digest.md`）**：
   维护一个始终控制在 **1~2 KB（约 400~800 Tokens）** 的极简摘要文件，包含两个核心区：
   - **GENERATED 区**（CLI 自动生成）：当前阶段、任务卡进度条、最近修改的文件列表。
   - **MANUAL / AI NOTES 区**（AI 在每张卡结束或踩坑时追加）：
     - `Decisions`：已经拍板的技术选型与原因。
     - `Dead-ends（死路警示）`：**试过但证明走不通的方案及原因**（例如：“不要尝试用某库解析，它在 Windows 下有路径 Bug”）。这是防止 AI 压缩后失忆、反复掉进同一个坑的最关键资产！

### 4.2 非严格辅助控制（解决“与主 Agent 冲突”与“流程卡死”）
为什么之前的 v4.2 失败了？因为它试图用密码学哈希和硬阻断把主 Agent 当囚犯关起来。
在新架构中，**轻量级 Harness (`sdd` CLI) 遵循“诚实反馈、弹性放行、人工拍板”三原则**：

- **不劫持宿主循环**：宿主 Agent（Claude Code / Codex 等）依然拥有完整的自主工具调用权。`sdd` 只是一个随时供宿主调用的“导航与体检工具”。
- **软检核报告（Advisory Diagnostics）**：当运行 `sdd check` 时，如果发现修改了任务卡声明范围之外的文件，CLI 不会粗暴崩溃或删代码，而是返回结构化的 JSON/文本提示：
  `[WARN: OUT_OF_SCOPE] 检测到 src/common/utils.ts 被修改，但不在当前任务卡 T02 的 write_scope 内。请确认：(A) 该修改确属必要，更新 T02 范围；(B) 属于顺手误改，请回滚该文件。`
- **随时可干预与跳步**：如果用户在对话中明确表示“这个内部工具不用写 UI 设计了，直接拆任务吧”，主 Agent 可以调用 `sdd advance --to decompose --reason "用户指定跳过UI设计"` 直接流转，绝不死板卡死用户。

---

## 五、 插件化形态与跨宿主适配设计

为了让更多开发者能够从插件市场或 GitHub 一键下载安装并无缝使用，本产品打包为标准的 **Multi-Agent Skill & CLI Plugin**：

### 5.1 插件包组成结构
```text
sdd-foundation/
├── bin/sdd.js                   # 轻量级导航 Harness CLI 入口 (npx sdd ...)
├── src/                         # CLI 核心源码（极简状态管理、上下文组装、范围对比、适配器生成）
├── skills/                      # 核心资产：全生命周期专家 Skill 矩阵
│   ├── sdd-orchestrator/        # 总控路由 Skill（感知阶段、调度子阶段 Skill、管理人工确认点）
│   ├── sdd-explore/             # Stage 1A: 存量代码探索与影响面测绘 Skill
│   ├── sdd-clarify/             # Stage 1B: 需求歧义识别与结构化追问 Skill
│   ├── sdd-design-arch/         # Stage 2A: 架构、模块、接口契约与数据模型设计 Skill
│   ├── sdd-design-ui/           # Stage 2B: 前端页面、组件树与交互设计 Skill（按需挂载）
│   ├── sdd-task-decompose/      # Stage 3:  智能任务拆解、颗粒度控制与长任务分期 Skill
│   ├── sdd-implement/           # Stage 4A: 单卡受控编码与防越界执行 Skill
│   ├── sdd-test/                # Stage 4B: 契约驱动真测试生成与防假测 Skill
│   ├── sdd-code-review/         # Stage 4C: 契约对齐与代码质量审查 Skill
│   ├── sdd-sandbox-verify/      # Stage 5:  本地沙箱环境拉起与端到端实证 Skill
│   └── sdd-archive/             # Stage 6:  变更总结、死路沉淀与归档 Skill
└── templates/                   # 标准阶段产物 Markdown 模板与多宿主适配壳模板
```

### 5.2 各主流 AI Agent 宿主的适配方式
通过运行 `npx sdd init` 或插件市场安装，自动在目标项目中完成无侵入挂载（保留用户原有规则，仅追加 SDD 引导区块）：

1. **Claude Code**：
   - 自动挂载 `.claude/commands/sdd-*.md` 斜杠命令（如 `/sdd:start`、`/sdd:next`、`/sdd:status`）及 `.agents/skills/`。
   - 在 `CLAUDE.md` 中追加 SDD 轻量导航区块。
2. **Codex / 支持 `AGENTS.md` 与 `.agents/skills` 的宿主（含本环境）**：
   - 原生识别 `.agents/skills/sdd-*/SKILL.md`，通过 `AGENTS.md` 引导主 Agent 自动按阶段读取对应 Skill。
3. **Cursor / Windsurf / GitHub Copilot**：
   - 生成 `.cursor/rules/sdd-orchestrator.mdc` 或 `.github/copilot-instructions.md` 引导壳，指向统一的 `.agents/skills/` 与 `npx sdd` CLI。
4. **自研 / 通用 Harness（如 DeepSeek Harness 等）**：
   - 直接消费 `npx sdd next --json` 输出的标准动作包 JSON（内含当前阶段、应加载的 Skill 文件路径、需读取的上下文文件列表、当前任务卡范围与验证命令）。
