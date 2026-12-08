# 02. 详细设计：轻量级 Harness 协议与全阶段 Skill 矩阵规格

> **状态**：权威详细设计基线
> **范围**：定义 `.sdd/` 文件布局、状态数据结构、`sdd` CLI 命令契约，以及 10 大阶段专家 Skill 的输入/输出/方法论详细规格。

---

## 一、 工作区文件布局（`.sdd/` 极简协议）

当用户在任意项目中初始化或开启一个新需求变更时，所有过程材料集中在 `.sdd/` 下，结构清晰、人类可读、Git 友好：

```text
<target-project>/
├── .sdd/
│   ├── config.json                        # 项目级配置（含 activeChangeId 指针、测试/构建命令、默认轨道）
│   ├── project-context.md                 # 【防冷启动盲扫】项目级长效画像（技术栈、目录边界、验证命令、编码红线）
│   └── changes/                           # 以需求变更为单位隔离管理（借鉴并增强 OpenSpec）
│       └── <change-id>/                   # 如: 2026-12-user-export 或 feat-order-refund
│           ├── state.json                 # 【骨骼核心】唯一轻量状态源（当前阶段、轨道、任务卡进度、确认状态）
│           ├── context-digest.md          # 【抗失忆核心】跨会话记忆胶囊（自动进度区 + 核心决策 & 已排除死路）
│           ├── 01-explore-and-req.md      # Stage 1 产物：存量代码探索报告 + 澄清后的需求边界与验收标准
│           ├── 02-design.md               # Stage 2 产物：架构设计、接口契约、数据模型、(可选) UI 组件设计
│           ├── 03-tasks.md                # Stage 3 产物：分期规划与任务拆解总表（含依赖图与RTM映射）
│           ├── tasks/                     # Stage 3 拆出的独立原子任务卡（供 Stage 4 单卡微循环消费）
│           │   ├── T01-schema-and-dto.md  # 单张任务卡：明确目标、读写文件范围、验收命令、单卡完成状态
│           │   ├── T02-export-service.md
│           │   └── T03-ui-export-btn.md
│           ├── 04-verify-report.md        # Stage 5 产物：本地沙箱环境实证报告与全量回归摘要
│           └── 05-summary.md              # Stage 6 产物：变更归档总结、沉淀到全局架构的经验与避坑记录
```

---

## 二、 骨骼层详细设计：轻量级 Harness 状态与 CLI 协议

### 2.1 `state.json` 极简 Schema（严禁过度膨胀）
摒弃旧版 17 个实体的繁琐设计，`state.json` 只记录**导航与进度必需的最少字段**：

```json
{
  "schemaVersion": "1.0",
  "changeId": "feat-user-export",
  "title": "用户列表异步导出 Excel 功能",
  "track": "standard",
  "stage": "implement",
  "approvalStatus": "approved",
  "activePhase": 1,
  "activeTaskId": "T02",
  "stages": {
    "explore_clarify": { "status": "done", "artifact": "01-explore-and-req.md", "approvedAt": "2026-12-08T10:00:00Z" },
    "design":          { "status": "done", "artifact": "02-design.md",          "approvedAt": "2026-12-08T10:30:00Z" },
    "decompose":       { "status": "done", "artifact": "03-tasks.md",           "approvedAt": "2026-12-08T10:45:00Z" },
    "implement":       { "status": "doing" },
    "verify":          { "status": "todo", "artifact": "04-verify-report.md" },
    "archive":         { "status": "todo", "artifact": "05-summary.md" }
  },
  "tasks": [
    {
      "id": "T01",
      "phase": 1,
      "title": "导出任务表结构与 DTO 定义",
      "file": "tasks/T01-schema-and-dto.md",
      "status": "done",
      "writeScope": ["src/models/export.ts", "tests/models/export.test.ts"],
      "subSteps": { "code": "done", "test": "done", "review": "done" }
    },
    {
      "id": "T02",
      "phase": 1,
      "title": "异步导出生成服务与流式写入",
      "file": "tasks/T02-export-service.md",
      "status": "doing",
      "writeScope": ["src/services/exportService.ts", "tests/services/exportService.test.ts"],
      "subSteps": { "code": "doing", "test": "todo", "review": "todo" }
    }
  ],
  "updatedAt": "2026-12-08T11:00:00Z"
}
```

#### 字段设计精要：
- **`track`**：`"fast" | "standard" | "epic"`。决定流程走哪几个阶段（例如 `fast` 轨道自动将 `design` 标记为 `skipped`，直接生成单张任务卡 `T01` 进入 `implement`）。
- **`stage`**：外层宏观阶段（`explore_clarify` → `design` → `decompose` → `implement` → `verify` → `archive`）。
- **`approvalStatus`**：`"working" | "waiting_human_approval" | "approved"`。当阶段产物写完处于 `waiting_human_approval` 时，`sdd next` 会指示 AI 向用户展示摘要并请求确认。
- **`tasks[].subSteps`**：体现 **Stage 4 内部微循环**（每张任务卡内部经历 `code` → `test` → `review` 三小步，全 `done` 后该任务卡才算 `done`，自动切换到下一张卡）。

---

### 2.2 `context-digest.md`（抗压缩记忆胶囊）规格
控制在 **80 行以内**，每次 `sdd note` 或阶段/任务流转时自动刷新头部、保留尾部人工/AI 笔记：

```markdown
# Context Digest: feat-user-export
<!-- GENERATED START: 由 sdd CLI 自动刷新，请勿手改此区块 -->
- **Track**: standard | **Current Stage**: implement (Task T02/T03: 异步导出生成服务)
- **Approved Specs**: `01-explore-and-req.md`, `02-design.md`, `03-tasks.md`
- **Completed Tasks**: T01 (导出任务表结构与 DTO 定义)
- **Active Write Scope**: `src/services/exportService.ts`, `tests/services/exportService.test.ts`
<!-- GENERATED END -->

## 1. Key Decisions（已拍板的核心决策，后续任务必须遵守）
- [D1] 导出超过 5000 条走后台异步流式生成，不阻塞 HTTP 主线程（来自 01-explore-and-req.md）。
- [D2] 复用现有的 `src/common/storage/ossClient.ts` 上传导出文件，不新建存储客户端（来自 02-design.md）。

## 2. Dead-ends（已排除的死路 —— 严禁重走！）
- [X1] **不要用 `xlsx` 默认内存模式加载全表**：在 T01 探针测试中发现 5 万行数据会导致 Heap OOM，必须使用 `exceljs` 的 `stream.xlsx.WorkbookWriter`。
- [X2] **不要修改 `src/middlewares/auth.ts`**：权限校验已在路由层通过 `@RequirePerm('user:export')` 解决，无需改中间件。

## 3. Open Notes / Next Handoff（当前交接备注）
- T01 已完成并通过单测；当前正在开发 T02 流式生成逻辑，需注意超时断开时的临时文件清理。
```

---

### 2.3 `sdd` CLI 核心命令契约（极简 6 条命令）

CLI 专为 **“AI Agent 调用 + 人类检视”** 双场景设计，所有命令均支持可读文本输出与 `--json` 结构化输出：

| 命令 | 调用时机 | 核心行为与输出 |
| :--- | :--- | :--- |
| **`sdd init [--project <name>]`** | 项目首次接入插件 | 创建 `.sdd/config.json` 与 `.sdd/project-context.md`，并按需生成宿主引导壳（`AGENTS.md`、`CLAUDE.md`、`.agents/skills/`）。保留项目已有的规则文件不覆盖。 |
| **`sdd start <title> [--track ...]`** | 用户提出新需求或切换变更 | 自动生成规范的 `changeId` 目录、更新 `config.json` 的 `activeChangeId`、初始化 `state.json` 和 `context-digest.md`，并返回首个 `ActionPacket`。支持 `--switch <changeId>` 切换活动变更。 |
| **`sdd next [--json]`** | **核心导航指令**：每个会话开头、或每完成一个动作后调用 | 读取当前 `state.json`，精准计算并返回 **“当前动作包（ActionPacket）”**：<br>1. 当前处于什么阶段 / 哪张任务卡 / 哪个微循环步？<br>2. **现在应该 `read` 哪个 `SKILL.md`？**<br>3. **现在只需要 `read` 哪几个上下文文件？**（防上下文爆炸）<br>4. 是否处于 `waiting_human_approval`（若是，提示 AI 请用户确认后再继续）。 |
| **`sdd check [--run-verify] [--json]`** | 阶段产物写完时、或单张任务卡写完代码准备打卡前 | 执行**非严格软检核（Soft Guardrails）**：<br>1. **文档与 Frontmatter 同步自检**：检查阶段产物章节，并在 `decompose` 阶段自动解析 `tasks/T*.md` 顶部的 YAML Frontmatter 同步至 `state.json`。<br>2. **Git 越界雷达（Scope Radar）**：在 `implement` 阶段，对比 `git status` 改动的文件与当前任务卡 `T_i` 的 `writeScope`。若有越界文件，返回 `OUT_OF_SCOPE_EDIT` 预警（Exit 2）。<br>3. **测试命令探测**：若带 `--run-verify`，执行任务卡 `verifyCmd` 并捕获真实退出码。 |
| **`sdd note [--decision "..."] [--dead-end "..."] [--handoff "..."]`** | 拍板关键技术选型、踩坑发现死路、或准备结束会话时 | 安全追加记录到 `context-digest.md` 对应区块，并自动刷新 GENERATED 头部。 |
| **`sdd advance [--approve] [--skip-to <stage>] [--back-to <stage>] [--reason "..."]`** | 当前阶段完成、单卡微循环步完成、人工确认通过或需回退重规划时 | 推进或回退状态机：<br>• 在规划/设计/拆解阶段完成起草，切换为 `waiting_human_approval`；用户确认后带 `--approve` 进入下一阶段。<br>• 在 `implement` 阶段推进当前任务卡 `code → test → review → done` 并激活下一张卡。<br>• 支持 `--skip-to` 弹性跳步与 `--back-to` 回退重规划（如开发中发现设计需调整，退回 `design` 修改后再重同步任务卡）。 |

---

## 三、 灵魂层详细设计：10 大阶段专家 Skill 矩阵规格

每个阶段 Skill 均存放于 `skills/<skill-name>/SKILL.md`，遵循统一的 **四段式结构**：
1. **阶段目标与何时触发（Role & Trigger）**
2. **最小输入切片（Required Context Inputs —— 只读指定文件，防上下文污染）**
3. **标准执行步骤与产出模板（Step-by-Step Methodology & Output Template）**
4. **防跑偏红线与自检清单（Anti-Patterns & Self-Check）**

下面定义全部 10 个核心 Skill 的详细设计规格：

---

### Skill 0：`sdd-orchestrator`（总控导航与人机协同 Skill）
- **定位**：常驻入口路由（写入 `AGENTS.md` / `CLAUDE.md` 的极简总纲，约 60 行）。
- **核心职责**：
  1. 当用户提出开发需求时，先调用 `sdd next` 查看是否已有进行中的变更，或调用 `sdd start` 开启新变更。
  2. 根据 `sdd next` 返回的 `activeSkill` 路径，**按需读取（且仅读取）当前阶段的 `SKILL.md`**。
  3. 当阶段产物生成完毕、处于 `waiting_human_approval` 节点时，向用户输出精炼的 **《阶段决策确认卡》**（不刷屏贴全文，只贴核心要点、变更范围与待确认项），等待用户确认后调用 `sdd advance --approve`。

---

### Skill 1：`sdd-explore`（存量代码探索与影响面测绘 Skill）
- **解决痛点**：不看现有代码瞎写、重复造轮子、漏改上下游调用链。
- **借鉴与增强**：吸收业界探索代理模式，结合调用链追踪。
- **输入**：用户的原始需求描述 + `.sdd/project-context.md`（若首次为空则先扫描仓库初始化该文件）。
- **标准执行步骤**：
  1. **读取/初始化项目长效画像**：优先读取 `.sdd/project-context.md` 掌握技术栈与目录约定，避免每次全仓盲扫；随后使用 `grep` / `glob` / `lsp` 定位与当前需求直接相关的入口、控制器、服务或组件。
  2. **追踪两跳调用链（2-Hop Call Graph）**：向上查“谁调用了它（Consumers）”，向下查“它依赖了哪些公共库/数据表/工具类（Providers）”。
  3. **盘点可复用资产**：明确列出项目中已有的工具函数、基类、UI 组件、错误处理或鉴权机制，**严禁后续重新发明轮子**。
  4. **复杂度评估与轨道推荐**：根据涉及文件数、是否跨端、是否改核心数据表，给出 `Fast` / `Standard` / `Epic` 轨道建议。
- **输出**：写入 `01-explore-and-req.md` 的 `Part 1: 存量现状与影响面分析`。
- **红线（Anti-Patterns）**：
  - ❌ 禁止在这个阶段修改任何业务代码！
  - ❌ 禁止凭猜测编造项目中不存在的文件路径或函数名，所有列出的文件必须真实存在。

---

### Skill 2：`sdd-clarify`（需求澄清与验收定义 Skill）
- **解决痛点**：需求跑偏、大模型脑补隐性假设、需求没有可验证的完成标准。
- **借鉴与增强**：吸收 `brainstorming` 与 DoR（Definition of Ready）最佳实践。
- **输入**：用户的原始需求 + `Part 1: 存量现状与影响面分析`。
- **标准执行步骤**：
  1. **扫描五大歧义维度**：正常主流程、边界与异常情况（空值/超限/并发/失败重试）、权限与安全边界、性能与数据量级、兼容性（老数据/老接口怎么办）。
  2. **克制且精准地提问（最多 3~5 个问题）**：
     - 能够从存量代码中找到答案的，**绝对不要问用户**！
     - 属于可逆的纯技术实现细节，直接给出推荐默认值并记录，不要烦用户。
     - **只问“不同答案会导致完全不同架构或业务结果”的关键问题**，且每个问题提供 `A / B / C` 备选方案及推荐项。
  3. **提炼结构化验收场景（Given / When / Then）**：将用户确认后的回答整理为明确的正常场景、边界场景与禁止副作用（Non-goals）。
- **输出**：完成 `01-explore-and-req.md` 的 `Part 2: 澄清决策与验收标准`，并触发 **🛑 人工确认点 1**。

---

### Skill 3：`sdd-design-arch`（架构、接口契约与数据模型设计 Skill）
- **解决痛点**：前后端接口对不上、数据结构漏字段、模块职责混乱。
- **输入**：已确认的 `01-explore-and-req.md` + `context-digest.md`。
- **标准执行步骤**：
  1. **架构方案对比与选型（ADR）**：若存在多种实现路径，对比“最小改动方案”与“扩展性方案”，优先选择**契合现有仓库风格、最小侵入**的方案，并将原因记入 `context-digest.md`。
  2. **模块与文件变更蓝图**：列出拟新增的文件、拟修改的存量文件、拟复用的存量模块及其职责。
  3. **数据模型与状态契约（Data Schema）**：精确定义表结构变更、实体字段、类型、约束、默认值及状态流转图。
  4. **接口契约定义（API / Function Signatures）**：精确定义 HTTP 路由/RPC 接口/核心函数签名、入参校验规则、返回值结构、错误码枚举（前后端据此对齐，后续编码不得私自篡改字段名）。
- **输出**：写入 `02-design.md`（架构与接口数据篇）。若需求不涉及前端 UI，直接触发 **🛑 人工确认点 2**。

---

### Skill 4：`sdd-design-ui`（前端界面、组件树与交互状态设计 Skill —— 按需挂载）
- **解决痛点**：AI 写出的前端页面丑陋、组件拆分混乱、漏掉 Loading/Empty/Error 状态、与后端接口字段脱节。
- **借鉴与增强**：深度融合 `frontend-design` 与 Vue/React 组件设计最佳实践。
- **触发条件**：当 `01-explore-and-req.md` 识别到涉及前端页面、组件或交互变更时自动挂载。
- **标准执行步骤**：
  1. **存量设计系统对齐**：识别项目现有的 UI 组件库（如 Element Plus / AntD / Shadcn / Tailwind 变量）、配色主题、布局规范，保持视觉一致性。
  2. **组件层级树与职责（Component Tree）**：划分页面容器组件与展示子组件，明确 Props、Events 与状态管理（Pinia/Redux/Context）边界。
  3. **全状态交互矩阵（UI States Matrix）**：强制显式定义 5 种状态的表现：**初始态（Initial）、加载态（Loading/Skeleton）、空数据态（Empty）、成功态（Success）、异常报错态（Error/Retry）**。
  4. **接口绑定映射**：将组件事件与 `sdd-design-arch` 中定义的 API 契约逐一映射。
- **输出**：补充写入 `02-design.md` 的 `前端 UI 与交互设计章节`，随后触发 **🛑 人工确认点 2**。

---

### Skill 5：`sdd-task-decompose`（智能任务拆解、颗粒度控制与长任务分期 Skill）⭐ 核心壁垒
- **解决痛点**：任务拆得太粗导致 AI 一口气写崩、任务之间循环依赖、拆出的任务无法独立验证、长任务做到一半烂尾。
- **借鉴与增强**：吸收 `writing-plans` 思想，独创 **“单次上下文容量标尺 + 读写边界锁定 + 长任务分期（Phase）”** 机制。
- **输入**：已确认的 `01-explore-and-req.md` + `02-design.md`。
- **标准执行步骤**：
  1. **长任务分期评估（Phase Split）**：
     - 若总任务卡数量 ≤ 6 张，归入单个 Phase 1。
     - 若总任务卡数量 > 6 张（Epic 长任务），**必须先按业务闭环切分为多个里程碑阶段（Phase 1: 核心底座与主链路 → Phase 2: 完整功能与UI → Phase 3: 边界与优化）**。每次只详细拆解当前 Phase 的任务卡！
  2. **原子任务卡颗粒度黄金法则（Granularity Rules）**：
     每张任务卡 `T_i` 必须满足以下 **4 条硬指标**（不满足必须继续拆或合并）：
     - **文件半径限制**：单张任务卡修改/新增的业务文件数控制在 **1 ~ 4 个文件**（外加对应的测试文件），确保大模型在一次对话内 100% 拿得下。
     - **严禁无验证拆分**：每张任务卡必须有独立的验证手段（如运行某个单测文件、执行类型检查或 CLI 命令）。不能拆出“只写半截没法验证”的孤儿卡。
     - **单向依赖无环（DAG）**：底层数据结构/契约卡在前，核心服务实现居中，上层接口/UI 组装在后。
     - **RTM 需求全覆盖**：所有在 `01-explore-and-req.md` 中定义的验收场景，必须至少被一张任务卡认领，不得遗漏。
  3. **生成任务总表与独立任务卡文件**：
     - 生成 `03-tasks.md`（全局依赖图、RTM 映射表、任务进度清单）。
     - 为每张卡生成独立的 `.sdd/changes/<id>/tasks/T01-xxx.md`，文件顶部**必须包含标准 YAML Frontmatter**（`id`、`phase`、`title`、`dependsOn`、`writeScope`、`verifyCmd`，详见 `designs/04-engineering-contracts.md`），正文中包含：
       - **任务目标与关联需求 ID**
       - **上游契约引用**（指向 `02-design.md` 的具体章节）
       - **允许读取文件（Read Scope）与允许修改文件（Write Scope）**
       - **具体实现要点（Step-by-step hints）**
       - **本卡验收条件与执行命令（Verification Command）**
- **输出**：`03-tasks.md` + `tasks/T01..Tn.md`，运行 `sdd check / advance` 自动将任务卡 Frontmatter 同步至 `state.json`（**严禁 AI 手改 `state.json`**），并触发 **🛑 人工确认点 3**。

---

### Skill 6：`sdd-implement`（单卡受控编码与防越界执行 Skill）
- **解决痛点**：开发跑偏、顺手重构无关文件、忘记设计契约、在死路上反复打转。
- **借鉴与增强**：吸收 `executing-plans` 与 `systematic-debugging`。
- **输入（极简切片！）**：**仅读取** `context-digest.md` + 当前激活的单张任务卡 `tasks/T_i.md` + 卡上引用的 `02-design.md` 局部契约 + `Read Scope` 中的源码文件。
- **标准执行步骤**：
  1. **边界确认**：确认当前任务卡 `T_i` 的 `Write Scope` 和 `context-digest.md` 中的 `Dead-ends（死路警示）`。
  2. **受控编码**：严格按照 `02-design.md` 的接口/字段契约和仓库现有编码规范（参见仓库 Linter / CodeCheck 规则）编写代码。
  3. **越界自制**：如果在编码过程中发现**不得不修改 `Write Scope` 之外的文件**，先评估是否能通过不改外部文件实现；若确需修改，必须在任务卡和 `sdd note` 中显式说明原因，严禁静默乱改。
  4. **死路即时记录**：如果尝试某种写法报错或走不通，回滚该写法后，**立即调用 `sdd note --dead-end "..."` 记录下来**，防止后续重试。
- **输出**：符合范围的业务代码变更，进入单卡微循环下一步（`sdd-test`）。

---

### Skill 7：`sdd-test`（契约驱动真测试生成与防假测 Skill）
- **解决痛点**：AI 不写测试、写 `expect(true).toBe(true)` 假测试、全量 Mock 测了个寂寞、为了过测试删断言。
- **借鉴与增强**：吸收 `test-driven-development` 精髓，强化 **AI 假测试反作弊清单**。
- **输入**：当前任务卡 `tasks/T_i.md` + 刚编写的业务代码 + `02-design.md` 中的契约。
- **标准执行步骤**：
  1. **覆盖三类核心用例**：针对当前任务卡，编写或更新单元测试/接口测试，必须包含：
     - **Happy Path（正常契约路径）**：验证正常输入下的返回值/状态变更严格符合设计契约。
     - **Boundary / Edge Case（边界路径）**：验证空值、极值、非法参数時の处理。
     - **Error Path（异常路径）**：验证依赖失败或权限不足时的错误码/异常抛出。
  2. **执行真实测试命令**：在终端运行任务卡指定的测试命令，观察真实输出。
  3. **测试失败排错纪律**：若测试失败，**首先排查并修复业务代码 Bug**；严禁为了凑绿灯而删减业务断言或把被测逻辑本身 Mock 掉！
- **四大假测试红线（Anti-Patterns）**：
  - ❌ **禁止无断言测试**（只调用函数看它不抛错，不校验返回值或状态变更）。
  - ❌ **禁止 Mock 被测对象本身**（只允许 Mock 外部网络/外部第三方服务，核心转换与业务规则必须跑真实代码）。
  - ❌ **禁止篡改设计契约断言**来迎合错误的业务实现。
  - ❌ **禁止使用 `.skip` / `.todo` 隐藏失败用例**。

---

### Skill 8：`sdd-code-review`（契约对齐与代码质量审查 Skill）
- **解决痛点**：代码虽能跑通单测，但存在越界修改、硬编码秘密、异常处理缺失、与设计文档不一致、违反编码规范。
- **借鉴与增强**：吸收 `requesting-code-review` 与企业安全编码规范（如 `codecheck-fix`）。
- **输入**：当前任务卡 `tasks/T_i.md` + `git diff` 实际增量 + `sdd check` 输出结果。
- **标准执行步骤**：
  1. **运行 `sdd check` 核对客观指标**：检查是否有 `OUT_OF_SCOPE` 越界修改告警。
  2. **四维契约与质量审查**：
     - **契约一致性**：接口路径、字段名、类型、错误码是否与 `02-design.md` 100% 一致？
     - **测试真实性**：刚写的测试是否触犯了 `sdd-test` 的四大假测试红线？
     - **安全与健壮性**：有无未处理的 Promise/异常、SQL/命令注入隐患、硬编码敏感信息、资源未释放？
     - **代码整洁度**：有无遗留的调试日志 `console.log/print`、注释掉的死代码、破坏现有项目命名规范的代码？
  3. **微循环闭环裁决**：
     - 若发现 Blocking 问题，直接退回修复代码并重跑测试。
     - 若全部通过，调用 `sdd advance` 将当前任务卡 `T_i` 标记为 `done`，刷新 `context-digest.md`，准备领取下一张卡 `T_{i+1}`。

---

### Skill 9：`sdd-sandbox-verify`（本地沙箱环境验证与集成实证 Skill）
- **解决痛点**：单测全绿，但合在一起服务启动报错、接口 500、页面白屏（最后一公里烂尾）。
- **借鉴与增强**：吸收 `verification-before-completion`。
- **触发条件**：当所有任务卡（或当前 Phase 的所有任务卡）均已完成微循环，进入 Stage 5 时触发。
- **标准执行步骤**：
  1. **全量构建与静态检查**：运行项目的全量类型检查（`typecheck`）、代码规范检查（`lint`）、全量打包编译（`build`）及全量测试套件，确保没有破坏存量功能（Regression-free）。
  2. **本地沙箱/真实进程实证（Sandbox Live Probe）**：
     - **如果是 CLI / 脚本 / 库项目**：在真实的临时目录或沙箱环境中实际调用编译后的 CLI / 入口函数，验证真实输入输出与退出码。
     - **如果是后端 API 服务**：在本地拉起服务进程（或 Docker/测试实例），发送真实的 HTTP/RPC 请求，验证状态码、响应体与数据库/文件落盘结果，验证完毕后干净关闭进程。
     - **如果是前端 / 全栈应用**：拉起本地 Dev Server，通过无头浏览器或探测工具验证页面正常渲染、无 Console Error、核心交互链路跑通。
  3. **如实记录验证报告**：将实际运行的命令、观察到的真实输出以及任何受限于本地环境无法验证的边界如实写入 `04-verify-report.md`（**严禁编造未运行的命令输出**），触发 **🛑 人工确认点 4**。

---

### Skill 10：`sdd-archive`（变更归档、经验提炼与知识库同步 Skill）
- **解决痛点**：项目做完就忘，踩过的坑下次换个需求继续踩，全局架构文档与实际代码脱节。
- **输入**：本变更目录下的 `01` ~ `04` 产物及 `context-digest.md`。
- **标准执行步骤**：
  1. **生成精炼交付总结（`05-summary.md`）**：汇总本次变更实现的功能、修改的核心文件清单、新增的接口/数据契约、验证结果。
  2. **沉淀全局避坑指南与架构演进**：将本次 `context-digest.md` 中极具价值的通用 `Decisions` 和 `Dead-ends`（例如某个底层库的坑或全局架构约定）提炼出来，同步更新到 `.sdd/project-context.md`。
  3. **标记归档完成**：调用 `sdd advance` 将变更状态置为 `archived`，圆满结束本次 SDD 闭环。
