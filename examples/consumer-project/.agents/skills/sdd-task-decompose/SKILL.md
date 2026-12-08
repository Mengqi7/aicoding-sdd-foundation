---
name: sdd-task-decompose
description: SDD Stage 3（智能任务拆解、颗粒度控制与长任务分期）核心专家技能。当 SDD 处于 decompose 阶段时加载。负责将已确认的 02-design.md 拆解为“单次上下文可完成（1~4个文件）+ 带独立验证命令 + 严格锁定 writeScope”的原子任务卡（tasks/T*.md，含标准 YAML Frontmatter），支持超长任务先分 Phase 里程碑，并通过 sdd check 自动同步至 state.json。
---

# `sdd-task-decompose` — 智能任务拆解、颗粒度控制与长任务分期专家技能

> **核心使命（本插件最核心的护城河）**：大模型为什么会在开发过程中失忆、写一半烂尾、顺手乱改无关文件？因为任务没有拆到**适合大模型单次上下文注意力的黄金颗粒度**！本技能负责把宏大的技术设计转化为一张张**边界锁死、依赖清晰、可独立验证的原子任务卡（Task Cards）**。

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/changes/<changeId>/context-digest.md`。
2. `.sdd/changes/<changeId>/01-explore-and-req.md`（重点核对 `2.2 Acceptance Scenarios [REQ-01..N]`）。
3. `.sdd/changes/<changeId>/02-design.md`（重点核对 `2. Module & File Change Plan` 及契约章节）。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：长任务分期评估（Epic Phase Splitting）
根据 `02-design.md` 的文件变更规模評估总任务卡数：
- **常规规模（预计总卡数 ≤ 6 张）**：全部归入 `phase: 1`，一次性拆出全部任务卡。
- **超长任务 / Epic 规模（预计总卡数 > 6 张）**：
  - **严禁一次性拆出十几张细碎卡片塞满目录！**
  - 先在 `03-tasks.md` 中按可运行的业务里程碑划分为 **Phase 1（核心数据契约与底座）➔ Phase 2（主业务链路接口/服务）➔ Phase 3（前端界面组装与边界强化）**。
  - 当前只生成 **Phase 1** 的详细任务卡文件（`tasks/T01..Tn.md`），待 Phase 1 跑完验证后再滚动拆解 Phase 2。

### Step 2：应用“原子任务卡黄金四定律”（The 4 Golden Granularity Laws）⭐
你拆出的每一张任务卡 `T_i` 都必须同时通过以下 4 条硬标尺检验：

1. **定律 1：单卡文件半径 1 ~ 4 个业务文件（Write Scope Budget）**
   - 每张任务卡允许新增或修改的业务源码文件数严格控制在 **1 ~ 4 个文件**（外加对应的单测文件 `tests/...`）。
   - 如果一张卡需要改 8 个文件，说明颗粒度太粗，必须按层（Model/Schema 卡 ➔ Service 卡 ➔ Controller/UI 卡）拆开！
2. **定律 2：每张卡必须具备独立可执行的验证命令（No Unverifiable Cards）**
   - 严禁拆出“只写半截代码、连语法检查或单测都跑不了”的残缺卡。
   - 每张卡的 `verifyCmd` 必须是真实可在终端运行的命令（如 `npm test -- tests/xxx.test.ts` 或 `npm run typecheck`）。
3. **定律 3：单向无环依赖（DAG Order）**
   - 任务卡按 `T01`, `T02`, `T03`... 顺序编号，后卡可通过 `dependsOn: [T01]` 依赖前卡，**严禁前卡依赖后卡或相互循环依赖**。
   - 推荐标准拆分序：`T01 数据结构/DTO/接口契约与纯函数` ➔ `T02 核心业务服务与持久层` ➔ `T03 路由控制器/CLI入口或前端组件组装`。
4. **定律 4：RTM（需求追溯矩阵）100% 闭合**
   - 检查 `01-explore-and-req.md` 中的所有 `[REQ-01..N]`，确保每一个需求场景都至少被一张任务卡认领，没有任何孤儿需求。

### Step 3：生成任务卡文件（`tasks/T*.md` —— 严格遵守 YAML Frontmatter 契约）
在 `.sdd/changes/<changeId>/tasks/` 目录下为每张任务生成独立文件（如 `T01-schema-and-dto.md`）。

> ⚠️ **铁律：文件最顶部必须包含标准 YAML Frontmatter，`sdd` CLI 会自动解析该 Frontmatter 并同步写入 `state.json`！严禁手动去改 `state.json`！**

单张任务卡标准模板：
```markdown
---
id: T01
phase: 1
title: 导出任务 DTO 与参数校验逻辑
dependsOn: []
writeScope:
  - src/models/exportDto.ts
  - tests/models/exportDto.test.ts
verifyCmd: npm test -- tests/models/exportDto.test.ts
---

# Task T01: 导出任务 DTO 与参数校验逻辑

## 1. Goal & Requirement Mapping
- **Covers Requirements**: `REQ-01`, `REQ-03`
- **Target Outcome**: 实现导出请求参数结构体与 10,000 条上限校验函数，单测全部通过。

## 2. Context & Contract References (供 `sdd-implement` 按需读取)
- **Read Scope**: `.sdd/changes/<changeId>/02-design.md` (Section 3 & 4), `src/common/errors.ts`
- **Locked Contract**:
  - 函数签名：`validateExportQuery(input: unknown): ExportQueryDto`
  - 超限错误码：`EXPORT_LIMIT_EXCEEDED`

## 3. Implementation Steps
1. 在 `src/models/exportDto.ts` 中定义 `ExportQueryDto` 接口与校验函数。
2. 在 `tests/models/exportDto.test.ts` 中编写正常参数、空参数与超出上限 3 类单元测试。

## 4. Verification & Test Cases
- **Command**: `npm test -- tests/models/exportDto.test.ts`
- **Required Cases**:
  - [ ] Happy path: 合法时间范围与 limit <= 10000 返回规范 DTO
  - [ ] Boundary: limit === 0 或空筛选时返回默认分页范围
  - [ ] Error case: limit > 10000 抛出 `EXPORT_LIMIT_EXCEEDED`
```

### Step 4：生成任务拆解总表（`03-tasks.md`）并运行 `sdd check` 自动入库
1. 将分期规划、任务依赖图与 RTM 需求映射表写入 `.sdd/changes/<changeId>/03-tasks.md`。
2. 在终端运行：
   ```bash
   npx sdd check
   ```
   - `sdd check` 会自动扫描 `tasks/T*.md` 的 Frontmatter 并将其同步进 `state.json`。
   - 如果 `sdd check` 报 `INVALID_FRONTMATTER` 或 `EMPTY_TASKS`，立即修复对应的 `T*.md` 文件并重跑 `npx sdd check` 直至返回 `PASS`。
3. 运行 `npx sdd advance`（不带 `--approve`），向用户展示 **《🛑 阶段决策确认卡 3：任务拆解清单、文件边界与验证计划》**，等待用户拍板！

---

## 三、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **红线 1（严禁手改 `state.json`）**：所有任务卡信息只写在 `tasks/T*.md` 的 YAML Frontmatter 中，由 `npx sdd check` / `npx sdd advance` 自动解析入库。
- ❌ **红线 2（严禁把 `writeScope` 写成全仓通配 `*`）**：除非是全仓格式化任务，否则每张卡的 `writeScope` 必须精确指向本卡真正要改的文件或子目录（如 `src/services/export.ts`），否则后续的 Git 越界雷达就会失去保护作用！
- ❌ **红线 3（严禁按“纯写代码卡”和“纯写测试卡”机械割裂）**：每一张业务功能卡（`T_i`）内部都自带 `code -> test -> review` 微循环，因此每张卡的 `writeScope` 必须同时包含**业务源码文件 + 对应的测试文件**，实现开发与单元测试同卡闭环！
