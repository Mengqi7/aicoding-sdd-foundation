# 04. 工程实施契约与模板规范（Engineering Contracts & Artifact Templates）

> **状态**：权威工程级契约（Phase 1 ~ Phase 4 编码的直接唯一接口依据）
> **目标**：彻底填平“架构蓝图”到“一线编码”之间的所有工程断层。明确规定 TypeScript 核心数据结构、CLI 6 大命令的精确入参/JSON 输出/退出码契约、Markdown 任务卡与 `state.json` 的双源同步机制、中途变更回退协议，以及各阶段标准 Markdown 产物模板。

---

## 一、 填平三大核心架构断层（Core Engineering Mechanisms）

### 1.1 断层一：冷启动与多变更寻址（`.sdd/config.json` + `.sdd/project-context.md`）
为了解决“首次进入存量项目每次都要全仓盲扫”以及“多变更并存时 CLI 不知道操作哪个变更”的问题，固定以下项目级契约：

1. **活动变更指针（`activeChangeId`）**：
   保存在 `.sdd/config.json` 中。当运行 `sdd start <change-id>` 时自动更新 `activeChangeId`；所有不带 `--change <id>` 参数的 CLI 命令（`sdd next / check / note / advance`）默认作用于 `activeChangeId`。支持通过 `sdd start --switch <change-id>` 在不同变更间切换。
2. **项目级长效画像（`.sdd/project-context.md`）**：
   - 在 `sdd init` 时生成初始模板。
   - 当第一次运行 `sdd-explore` 时，若发现 `.sdd/project-context.md` 尚未填写具体技术栈与目录结构，AI 先扫描仓库填好该文件（记录：技术栈、核心目录职责、构建/单测/Lint 命令、全局编码红线）。
   - 后续所有新变更（Changes）的 `sdd-explore` 阶段直接读取 `.sdd/project-context.md`，只需针对当前需求做增量调用链探索，节省 70% 以上的探索 Token 与时间。

---

### 1.2 断层二：Markdown 产物与 `state.json` 的双源同步契约（严禁 AI 手改 JSON）
在 Stage 3（`sdd-task-decompose`），AI 负责编写人类可读的任务卡 `.sdd/changes/<id>/tasks/T01-xxx.md`。为了让 CLI 能够精确感知每张卡的标题、阶段、文件修改范围（`writeScope`）和验证命令（`verifyCmd`），同时**绝对禁止 AI 直接手改 `state.json`**，制定 **YAML Frontmatter 自动同步协议**：

- **规则 1（AI 只写 Markdown Frontmatter）**：AI 在生成或修改 `.sdd/changes/<id>/tasks/T*.md` 时，必须在文件顶部写入标准格式的极简 YAML Frontmatter（仅限单层键值与字符串数组，CLI 用几十行原生正则/行解析即可，无需引入重型 YAML 库）：
  ```markdown
  ---
  id: T01
  phase: 1
  title: 核心状态与配置数据结构定义
  dependsOn: []
  designSections: ["3.2", "4.1"]
  writeScope:
    - src/core/schema.ts
    - tests/schema.test.ts
  verifyCmd: npm test -- tests/schema.test.ts
  ---
  ```
- **规则 2（CLI 自动扫描同步）**：当在 `decompose` 阶段运行 `sdd check` 或 `sdd advance` 时，`sdd` CLI 自动扫描 `tasks/T*.md` 目录下的所有文件并解析其 Frontmatter：
  - 将解析出的任务列表自动同步写入 `state.json` 的 `tasks[]` 数组。
  - 若是中途重新拆解（Re-plan），保留已完成（`done`）且未变动的任务卡状态，新增或更新待执行任务卡。

---

### 1.3 断层三：中途需求/设计变更与优雅回退协议（Re-plan & Rollback）
真实开发中，常有“写到第 2 张任务卡时发现原设计方案走不通，或者用户临时补充了需求”的情况。为此，`sdd advance` 内置 **`--back-to` 回退重规划机制**：

- **触发命令**：
  `npx sdd advance --back-to <explore_clarify|design|decompose> --reason "<回退原因>"`
- **状态机行为**：
  1. 将 `state.stage` 重新拨回目标阶段（如 `design`），并将 `approvalStatus` 置为 `"working"`。
  2. 自动将 `--reason` 追加记录到 `context-digest.md` 的 `Dead-ends / Open Notes` 中，留存回退原因。
  3. 当修改完 `02-design.md` 和 `tasks/T*.md` 再次推进回 `implement` 阶段时，CLI 自动重新同步 `tasks/T*.md` 的 Frontmatter，接着第一个未完成的任务卡继续微循环。

---

## 二、 核心数据结构契约（TypeScript Interfaces — `src/core/schema.ts`）

Phase 1 编码必须严格按照以下 TypeScript 接口定义实现，字段名不得随意更改：

```typescript
/** 轨道类型：小改快车道 | 标准功能流 | 长任务分期流 */
export type TrackType = 'fast' | 'standard' | 'epic';

/** 宏观阶段枚举 */
export type StageName =
  | 'explore_clarify'
  | 'design'
  | 'decompose'
  | 'implement'
  | 'verify'
  | 'archive'
  | 'archived';

/** 阶段执行状态 */
export type ItemStatus = 'todo' | 'doing' | 'done' | 'skipped';

/** 人工确认门状态 */
export type ApprovalStatus = 'working' | 'waiting_human_approval' | 'approved';

/** 单卡微循环三步状态 */
export type SubStepName = 'code' | 'test' | 'review';

/** 1. 项目级配置文件 (.sdd/config.json) */
export interface SddProjectConfig {
  schemaVersion: '1.0';
  projectName: string;
  artifactLanguage?: 'zh-CN' | 'en';
  defaultTrack: TrackType;
  activeChangeId: string | null;
  commands: {
    test: string;
    typecheck: string;
    lint: string;
    build: string;
  };
  hosts: Array<'claude' | 'codex' | 'cursor' | 'copilot'>;
}

/** 2. 单张任务卡在 state.json 中的状态映射 */
export interface TaskStateItem {
  id: string;                 // 如 "T01"
  phase: number;              // 默认为 1，Epic 分期时为 1, 2, ...
  title: string;              // 任务标题
  file: string;               // 相对变更目录路径，如 "tasks/T01-schema.md"
  dependsOn: string[];        // 依赖的任务 ID 列表，如 ["T01"]
  writeScope: string[];       // 允许修改的文件或目录前缀，如 ["src/core/schema.ts"]
  verifyCmd: string;          // 本卡独立验证命令
  status: ItemStatus;         // 'todo' | 'doing' | 'done' | 'skipped'
  designSections?: string[];  // 可选：本卡关联的 02-design.md 章节号（如 ["3.2", "4.1"]）
  verifiedAt?: string;        // 最近一次通过 verifyCmd 实测的 ISO 时间戳凭证
  subSteps: {
    code: ItemStatus;
    test: ItemStatus;
    review: ItemStatus;
  };
}

/** 3. 变更级唯一状态源 (.sdd/changes/<changeId>/state.json) */
export interface ChangeState {
  schemaVersion: '1.0';
  changeId: string;
  title: string;
  track: TrackType;
  stage: StageName;
  approvalStatus: ApprovalStatus;
  activePhase: number;
  activeTaskId: string | null;
  stages: Record<
    Exclude<StageName, 'archived'>,
    {
      status: ItemStatus;
      artifact?: string;
      approvedAt?: string;
    }
  >;
  tasks: TaskStateItem[];
  updatedAt: string;          // ISO-8601 UTC 时间戳
}

/** 4. sdd next 输出的渐进式导航动作包 (ActionPacket) */
export interface ActionPacket {
  ok: true;
  changeId: string;
  track: TrackType;
  stage: StageName;
  approvalStatus: ApprovalStatus;
  activePhase: number;
  activeTask: {
    id: string;
    title: string;
    currentSubStep: SubStepName;
    writeScope: string[];
    verifyCmd: string;
  } | null;
  artifactLanguage: 'zh-CN' | 'en';
  taskProgress: {
    currentPhase: { done: number; registered: number };
    allRegistered: { done: number; registered: number };
  };
  /** 当前唯一应该挂载读取的阶段专家 Skill 路径 */
  activeSkillPaths: string[];
  /** 内联下发的当前阶段专家执行规程（确认门等待期间省略） */
  activeSkillProtocol?: string;
  /** 当前阶段最小必需读取的上下文文件列表（防上下文爆炸） */
  requiredContextFiles: string[];
  /** 大设计文档（>8KB）按任务卡精准计算出的推荐行号切片与省略目录提示 */
  contextSelectors?: string[];
  /** 当显式请求 --slice 时返回的已切片设计契约正文（含强制置顶 §1 全局红线） */
  designSlice?: string;
  /** 给 AI Agent 或开发者的明确下一步行动指令摘要 */
  instruction: string;
  /** 若处于 waiting_human_approval，提示需要人工确认的具体事项 */
  humanCheckpointPrompt: string | null;
}

/** 5. sdd check 输出的非严格软检核报告 (CheckReport) */
export interface CheckIssue {
  level: 'warn' | 'error';
  code:
    | 'MISSING_ARTIFACT'
    | 'MISSING_SECTION'
    | 'UNFILLED_PLACEHOLDER'
    | 'EMPTY_TASKS'
    | 'INVALID_FRONTMATTER'
    | 'UNCOVERED_REQUIREMENT'
    | 'BROAD_TASK_SCOPE'
    | 'GIT_SCOPE_UNAVAILABLE'
    | 'OUT_OF_SCOPE_EDIT'
    | 'FAKE_OR_SKIPPED_TEST'
    | 'VERIFY_CMD_FAILED'
    | 'DIGEST_WATERLINE_WARN';
  message: string;
  file?: string;
  suggestion: string;
}

export interface CheckReport {
  ok: boolean;                // 无 error 且无未处理越界 warn 时为 true
  changeId: string;
  stage: StageName;
  activeTaskId: string | null;
  modifiedFiles: string[];    // git diff 实际检测到的变更文件
  outOfScopeFiles: string[];  // 超出当前任务卡 writeScope 的文件
  issues: CheckIssue[];
}
```

---

## 三、 `sdd` CLI 6 大命令精确 I/O 与退出码契约

### 3.1 全局退出码约定（Exit Codes）
- **`0` (`EXIT_OK`)**：命令正常执行完成（或 `sdd check` 完全无告警通过）。
- **`1` (`EXIT_ERROR`)**：参数错误、未初始化 `.sdd`、指定的文件/变更不存在、或系统 I/O 异常。
- **`2` (`EXIT_ATTENTION`)**：非致命提醒状态（例如：`sdd check` 发现了 `OUT_OF_SCOPE_EDIT` 越界修改告警，或 `sdd advance` 提示当前正处于 `waiting_human_approval` 需先请用户确认）。**注意：Exit 2 是提醒 AI 停下来处理或询问人类，而不是系统崩溃。**

---

### 3.2 各命令详细行为表

#### 1. `sdd init`
- **语法**：`sdd init [--project <name>] [--track <fast|standard|epic>] [--lang <zh-CN|en>] [--hosts <claude,codex,cursor,copilot>] [--json]`
  1. 若 `.sdd/config.json` 不存在，创建 `.sdd/`、`.sdd/changes/`、`.sdd/config.json`（默认 `artifactLanguage: "zh-CN"`）及对应语言的 `.sdd/project-context.md` 初始模板。
  2. 若已存在，保持幂等，不改写既有 Markdown 产物文件；未配置 `artifactLanguage` 的存量项目兼容回退为 `"en"`。
  3. **多宿主插件包实体安装（`hostAdapter.ts`）**：
     - 自动将内置的全套 11 个 `skills/sdd-*/SKILL.md` 安装/同步至目标项目的 `.agents/skills/sdd-*/SKILL.md`。
     - 按 `--hosts` 生成或更新宿主引导区块（`AGENTS.md`、`CLAUDE.md`、`.github/copilot-instructions.md`、`.cursor/rules/sdd.mdc`），并为 Claude Code 生成 `.claude/commands/sdd-*.md` 快捷斜杠命令，严格使用 `<!-- SDD-FOUNDATION-START/END -->` 标记包裹，绝不破坏用户原有规则。

#### 2. `sdd start`
- **语法**：
  - 新建变更：`sdd start "<需求标题>" [--id <change-id>] [--track <fast|standard|epic>] [--json]`
  - 切换活动变更：`sdd start --switch <change-id> [--json]`
- **行为**：
  1. 若未指定 `--id`，根据日期或标题 slug 自动生成合法的 `changeId`（如 `feat-user-export`）。
  2. 创建 `.sdd/changes/<changeId>/` 及子目录 `tasks/`，初始化 `state.json`（初始阶段为 `explore_clarify`，`approvalStatus` 为 `working`）与 `context-digest.md`。
  3. 将 `.sdd/config.json` 中的 `activeChangeId` 更新为该 `changeId`。
  4. 直接返回首个 `ActionPacket`（等价于自动调了一次 `sdd next`）。

#### 3. `sdd next`（最高频核心导航命令）
- **语法**：`sdd next [--change <change-id>] [--json]`
- **渐进式加载映射逻辑（决定 `activeSkillPaths` 与 `requiredContextFiles`）**：

| 当前 `stage` / 微循环态 | 返回的 `activeSkillPaths` | 返回的 `requiredContextFiles`（严格限制数量，防爆上下文） |
| :--- | :--- | :--- |
| **`explore_clarify`** | `skills/sdd-explore/SKILL.md`<br>`skills/sdd-clarify/SKILL.md` | `.sdd/project-context.md`<br>`.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/01-explore-and-req.md` |
| **`design`** | `skills/sdd-design-arch/SKILL.md`<br>*(若需前端)* `skills/sdd-design-ui/SKILL.md` | `.sdd/project-context.md`<br>`.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/01-explore-and-req.md`<br>`.sdd/changes/<id>/02-design.md` |
| **`decompose`** | `skills/sdd-task-decompose/SKILL.md` | `.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/01-explore-and-req.md`<br>`.sdd/changes/<id>/02-design.md`<br>`.sdd/changes/<id>/03-tasks.md` |
| **`implement` (`subSteps.code`)** | `skills/sdd-implement/SKILL.md` | `.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/tasks/<activeTask.file>`<br>`.sdd/changes/<id>/02-design.md` *(按需查契约)* |
| **`implement` (`subSteps.test`)** | `skills/sdd-test/SKILL.md` | `.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/tasks/<activeTask.file>` |
| **`implement` (`subSteps.review`)** | `skills/sdd-code-review/SKILL.md` | `.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/tasks/<activeTask.file>`<br>`.sdd/changes/<id>/02-design.md` |
| **`verify`** | `skills/sdd-sandbox-verify/SKILL.md` | `.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/01-explore-and-req.md`<br>`.sdd/changes/<id>/04-verify-report.md` |
| **`archive`** | `skills/sdd-archive/SKILL.md` | `.sdd/changes/<id>/context-digest.md`<br>`.sdd/changes/<id>/04-verify-report.md`<br>`.sdd/changes/<id>/05-summary.md` |

#### 4. `sdd check`（软检核与越界雷达）
- **语法**：`sdd check [--run-verify] [--change <change-id>] [--json]`
- **各阶段检查项**：
  - **`explore_clarify`**：检查 `01-explore-and-req.md` 是否存在且非空，是否包含存量分析与验收标准章节。
  - **`design`**：检查 `02-design.md` 是否存在且非空。
  - **`decompose`**：扫描 `tasks/T*.md`，校验 YAML Frontmatter 是否包含必填的 `id / title / writeScope / verifyCmd` 及无环依赖（DAG），自动同步到 `state.json`；同时执行 **RTM 需求覆盖率雷达**（提取 `01-explore-and-req.md` 中的所有 `REQ-\d+`，核对是否全部被 `03-tasks.md` 或 `tasks/T*.md` 认领；若存在孤儿需求且当前非 Epic 分期阶段，返回 `UNCOVERED_REQUIREMENT` 预警）。
  - **`implement`**：
    1. 执行 `git status --porcelain` 获取当前工作区修改/新增的业务文件列表（自动忽略 `.sdd/` 自身文件）。
    2. 与当前活动任务卡 `activeTask.writeScope` 进行前缀/路径匹配。若有超出范围的文件，列入 `outOfScopeFiles` 并生成 `OUT_OF_SCOPE_EDIT` 告警（退出码 `2`）。
    3. 若传入 `--run-verify`，则执行当前任务卡的 `verifyCmd` 并报告结果。
  - **`verify`**：检查 `04-verify-report.md` 是否存在且非空。

#### 5. `sdd note`（抗压缩记忆写入器）
- **语法**：`sdd note [--decision "<决策内容>"] [--dead-end "<死路警示>"] [--handoff "<交接说明>"] [--json]`
- **行为**：将传入的条目追加到 `context-digest.md` 对应的 `## 1. Key Decisions`、`## 2. Dead-ends` 或 `## 3. Open Notes / Next Handoff` 段落中，同时根据最新 `state.json` 刷新顶部的 `GENERATED` 区块。

#### 6. `sdd advance`（守卫式阶段与单卡微循环推进器）
- **语法**：`sdd advance [--approve] [--run-verify] [--next-phase] [--skip-to <stage>] [--back-to <stage>] [--force --reason "<原因>"] [--json]`
- **流转与门禁规则**：
  1. **常规阶段完成起草（人工确认门）**：在 `explore_clarify`、`design`、`decompose` 或 `verify` 调用 `sdd advance` 切换为 `waiting_human_approval`（Exit 2）；其中 `decompose` 自动同步任务卡并校验 `REQ-*` 覆盖率，存在孤儿需求或错误时拦截提示。
  2. **人工确认放行（`--approve`）**：仅在进入 `waiting_human_approval` 且用户确认后放行进入下一阶段。
  3. **`implement` 单卡微循环与防篡改锁**：按 `code -> test -> review -> done` 推进；支持 `sdd advance --run-verify` 执行验证并写入 `verifiedAt`；在 `review -> done` 完成前自动拦截 `OUT_OF_SCOPE_EDIT`（含篡改前序已锁卡片文件）与 `FAKE_OR_SKIPPED_TEST` 错误（除非传入 `--force --reason` 留痕放行），通过后锁定本卡文件哈希快照。
  4. **分期滚动（`--next-phase`）与跳步/回退（`--skip-to` / `--back-to`）**：本期完成验收与归档后可通过 `--next-phase` 进入下一期拆卡；`--back-to` 仅允许回退至当前或前序阶段。

#### 7. `sdd handoff`（无状态跨会话/跨宿主接力胶囊）
- **语法**：`sdd handoff [--note "<交接说明>"] [--change <change-id>] [--json]`
- **行为**：不新增磁盘状态文件，实时汇总当前阶段/任务卡坐标、工作区未提交文件边界归属、`context-digest.md` 记忆及精确读取选择器，生成 40~60 行防重交接提示包供新会话一键恢复。

---

## 四、 标准 Markdown 产物模板规格（`templates/`）

### 4.1 `.sdd/project-context.md` 模板
```markdown
# Project Context & Engineering Conventions

## 1. Tech Stack & Runtime
- **Language / Runtime**: (e.g., TypeScript 5.x, Node.js >= 22)
- **Frameworks & Core Libraries**: (e.g., Express / Vue 3 / Pinia)
- **Test Runner**: (e.g., `node --test` / Vitest / Pytest)

## 2. Directory Layout & Module Boundaries
- `src/core/`: 核心领域与状态逻辑（纯函数优先）
- `src/cli.ts`: 命令行交互入口
- `tests/`: 单元与集成测试

## 3. Standard Verification Commands
- **Unit Test**: `npm test`
- **Typecheck / Lint**: `npm run typecheck`

## 4. Global Coding Redlines
- 遵循仓库既有命名、错误处理与模块化规范，严禁引入未经批准的外部重型依赖。
```

### 4.2 `01-explore-and-req.md` 模板
```markdown
# 01. Explore & Requirements: <Change Title>

## Part 1: Codebase Exploration & Impact Analysis (由 `sdd-explore` 生成)
### 1.1 Existing Entrypoints & Call Chain (2-Hop)
- **Entrypoints**: ...
- **Upstream Consumers (谁调用它)**: ...
- **Downstream Providers (它依赖谁)**: ...

### 1.2 Reusable Assets (严禁重复造轮子)
- ...

### 1.3 Complexity Assessment & Recommended Track
- **Recommended Track**: `fast` | `standard` | `epic`
- **Reason**: ...

---

## Part 2: Clarified Requirements & Acceptance Criteria (由 `sdd-clarify` 生成)
### 2.1 Clarified Decisions (Q&A)
- **Q1**: ... → **Decision**: ...

### 2.2 Acceptance Scenarios (Given / When / Then)
- **[REQ-01] (Normal)**: Given ... When ... Then ...
- **[REQ-02] (Boundary / Error)**: Given ... When ... Then ...

### 2.3 Non-Goals & Forbidden Side Effects
- ...
```

### 4.3 `02-design.md` 模板
```markdown
# 02. Technical Design: <Change Title>

## 1. Architecture & Approach (ADR)
- **Chosen Approach**: ...
- **Why / Tradeoffs**: ...

## 2. Module & File Change Plan
| File Path | Action (New/Modify/Delete) | Responsibility |
| :--- | :--- | :--- |
| ... | ... | ... |

## 3. Data Models & Schema Contracts
- ...

## 4. API / Interface Signatures & Error Codes
- ...

## 5. Frontend UI & Interaction State Matrix (若涉及前端，由 `sdd-design-ui` 填写；否则注明 N/A)
- **Component Tree**: ...
- **5-State Matrix**: Initial / Loading / Empty / Success / Error
```

### 4.4 单张任务卡 `tasks/T01-xxx.md` 模板（含强制 Frontmatter）
```markdown
---
id: T01
phase: 1
title: <简明任务名称>
dependsOn: []
writeScope:
  - src/example.ts
  - tests/example.test.ts
verifyCmd: npm test -- tests/example.test.ts
---

# Task T01: <简明任务名称>

## 1. Goal & Requirement Mapping
- **Covers Requirements**: `REQ-01`
- **Target Outcome**: 一句话说明本卡完成后达成的可验证效果。

## 2. Context & Contract References
- **Read Scope**: `src/existing.ts`, `.sdd/changes/<id>/02-design.md#Section-3`
- **Key Contract**: 简述需要遵守的函数签名、接口字段或状态约束。

## 3. Implementation Steps
1. ...
2. ...

## 4. Verification & Test Cases
- **Command**: `npm test -- tests/example.test.ts`
- **Required Cases**:
  - [ ] Happy path: ...
  - [ ] Edge / Error case: ...
```

---

## 五、 仓库历史残余清理清单（Phase 1 启动前置动作）

在启动 `Phase 1 (P1-T01)` 编码时，为保证工程目录干净、无双事实源干扰，执行以下清理动作：
1. **删除旧版冻结的 Python 脚本**：移除 `scripts/` 目录及根目录 `sdd.config.json`。
2. **清理旧版 v4.2 试验残余代码**：移除 `src/core/eligibility.ts` 与 `tests/eligibility.test.ts`，在 `src/` 下按本契约文档第 2 节重新构建 `schema.ts`、`workspace.ts`、`digest.ts`、`navigator.ts`、`checker.ts` 与 `cli.ts`。
3. **更新 `templates/` 目录**：将旧模板替换为本契约第 4 节定义的标准模板。

---

## 六、 编码实现的四条二阶边界守则（Second-Order Edge Case Rules）

在编写 Phase 1 核心模块代码时，必须内置以下 4 条边界处理逻辑，确保跨平台与实际复杂场景下零摩擦：

### 6.1 `Fast Track` 快车道自动单卡合成（落入 `src/core/navigator.ts`）
- 当变更轨道为 `track === 'fast'` 且用户在 `explore_clarify` 阶段确认通过（`sdd advance --approve`）时：
  - 自动将 `stages.design` 与 `stages.decompose` 标记为 `'skipped'`。
  - 若 `.sdd/changes/<id>/tasks/` 下尚无任务卡文件，CLI 自动生成一张默认的单卡文件 `tasks/T01-fast-track.md`（并同步写入 `state.tasks`），直接将状态切换至 `stage = 'implement'`、`activeTaskId = 'T01'`，省去快车道不必要的多余停顿。

### 6.2 Git 越界雷达的噪音过滤与前缀匹配（落入 `src/core/checker.ts`）
- 在 `implement` 阶段执行 `git status --porcelain` 检测修改文件时：
  1. **系统文件自动豁免**：默认忽略 `.sdd/` 目录及常见宿主规则文件（`AGENTS.md`、`CLAUDE.md`、`.cursor/`、`.github/copilot-instructions.md`）。
  2. **已完成任务卡增量豁免**：不仅匹配当前激活任务卡 `activeTask.writeScope`，属于本变更内**前序已完成任务卡（`status === 'done'`）的 `writeScope`** 文件亦视为合法变更，避免开发者未每张卡单独 `git commit` 时产生误报。
  3. **目录前缀与精确路径双支持**：`writeScope` 中的条目若以 `/` 结尾或指向目录（如 `src/services/`），则匹配该目录下的所有文件；否则进行精确相对路径匹配（同时兼容移除尾部通配符 `/**` / `/*` 后的目录前缀匹配）。

### 6.3 跨平台 POSIX 路径强制归一化（落入 `src/core/workspace.ts` & `checker.ts`）
- Windows 环境下路径分隔符可能为反斜杠 `\`，而 Git 输出与任务卡 `writeScope` 均为正斜杠 `/`。
- **硬性规定**：提供一个统一的纯函数 `normalizeRelPath(p: string): string`（将 `\` 替换为 `/`、去除前导 `./` 和首尾空白）。所有写入 `state.json`、解析自 Frontmatter `writeScope`、以及从 `git status` 解析出的路径，必须先经过 `normalizeRelPath` 归一化后再做比对，单元测试必须包含 Windows 反斜杠路径测试用例。

### 6.4 插件安装态与本仓自举态的 `activeSkillPaths` 双模寻址（落入 `src/core/navigator.ts`）
- 当计算 `ActionPacket.activeSkillPaths` 时，按以下优先级探测路径是否存在：
  1. 优先检查目标项目下的 `.agents/skills/<skill-name>/SKILL.md`（插件安装到外部消费项目后的标准路径）。
  2. 若不存在，则回退指向 `skills/<skill-name>/SKILL.md`（在本仓库自举开发或本地直接引用时的标准路径）。
