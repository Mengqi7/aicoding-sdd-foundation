---
name: sdd-design-arch
description: SDD Stage 2A（架构选型、模块变更、数据模型与接口契约设计）专家技能。当 SDD 处于 design 阶段时加载。负责基于已确认的 01-explore-and-req.md，输出最小侵入的架构选型（ADR）、精确到文件级的变更计划、数据模型 Schema 以及前后端/模块间严格咬合的 API/函数签名契约，写入 02-design.md。
---

# `sdd-design-arch` — 架构、接口契约与数据模型设计专家技能

> **核心使命**：解决“AI 写代码时边写边编字段名、前后端契约对不上、模块职责边界混乱、过度设计引入无用抽象”的问题。在拆任务和写代码之前，把**文件边界、数据结构、接口签名与错误码**全部锁定成铁契约。

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/project-context.md`（项目技术栈与分层规范）。
2. `.sdd/changes/<changeId>/context-digest.md`。
3. `.sdd/changes/<changeId>/01-explore-and-req.md`（已获人工确认的存量探索报告与 `[REQ-01..N]` 验收标准）。
4. `01-explore-and-req.md` 中列出的核心存量入口与拟复用模块源码（按需读取以核对现有类型签名）。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：架构方案对比与最小侵入选型（Lightweight ADR）
- 遵循 **“无聊且可靠优先（Prefer Boring & Minimal Intrusion）”** 原则：
  - 能复用存量模式解决的，绝不发明第二套设计模式。
  - 能在现有模块内扩展的，绝不轻易新建微服务、新中间件或引入未经批准的外部第三方包。
- 在设计文档第 1 节写明：选定了什么方案？为什么放弃了另一个方案（Tradeoffs）？并将该核心决策同步调用 `npx sdd note --decision "..."`。

### Step 2：规划精确的模块与文件变更表（File Change Blueprint）
- 列出本次变更预计涉及的**所有新增文件与修改文件**。
- 明确每个文件的单一职责，以及它与存量调用链（Upstream/Downstream）的衔接位置。
- *(注：这张表将成为下一阶段 `sdd-task-decompose` 切分任务卡 `writeScope` 的直接依据！)*

### Step 3：锁定数据模型与状态流转契约（Data Models & Schema Contracts）
- **数据库/持久化变更**：明确表名、新增/修改字段名、字段类型、是否可空（Nullable）、默认值、索引与唯一约束。
- **领域实体/DTO/Store 结构**：给出精确的 TypeScript `interface` / Python `dataclass/TypedDict` / Java `Class/Record` / Go `struct` 定义，**字段名与类型必须精确到可直接复制进代码**。
- 若涉及状态流转，使用 `mermaid` 绘制简洁的状态机或核心时序图。

### Step 4：锁定接口与函数签名契约（API / Function Signatures & Error Codes）
- **如果是 HTTP / RPC 接口**：
  - 明确 Method + Path（如 `POST /api/v1/users/export`）。
  - 明确 Request Headers / Query / Body 的精确字段名、类型、校验规则（必填/长度/枚举范围）。
  - 明确 Response Body 的精确 JSON 结构。
- **如果是内部模块 / CLI / SDK**：
  - 明确导出的核心函数名、参数列表类型、返回值类型。
- **异常与错误码矩阵**：
  - 明确对应 `01-explore-and-req.md` 中各异常场景（`[REQ-x]`）时抛出的错误码（ErrorCode）、HTTP 状态码及提示文案。

---

## 三、 标准输出契约（Output Contract）

将设计结果写入 `.sdd/changes/<changeId>/02-design.md` 的第 1 ~ 4 节：

```markdown
# 02. Technical Design: <Change Title>

## 1. Architecture & Approach (ADR)
- **Chosen Approach**: ...
- **Why / Tradeoffs**: 对比备选方案，为何本方案改动最小、最契合现有架构...

## 2. Module & File Change Plan
| File Path | Action (New/Modify) | Responsibility & Reused Assets |
| :--- | :--- | :--- |
| `src/core/xxx.ts` | New | 负责...，复用 `src/utils/yyy.ts` |
| `tests/xxx.test.ts` | New | 覆盖 REQ-01 ~ REQ-03 单元测试 |

## 3. Data Models & Schema Contracts
\`\`\`typescript
export interface ExampleDto {
  // 精确字段定义
}
\`\`\`

## 4. API / Interface Signatures & Error Codes
- **Signature / Endpoint**: ...
- **Input Validation**: ...
- **Output Contract**: ...
- **Error Handling**:
  - `INVALID_INPUT` (400): 当...时触发（对应 REQ-02）
```

### 下一步衔接判断：
- **若本次变更涉及前端页面、UI 组件或用户交互**：立即接着加载并执行 **`sdd-design-ui` Skill**，补全 `02-design.md` 的第 5 节（`Frontend UI & Interaction State Matrix`）。
- **若本次变更为纯后端 / CLI / 算法 / 脚本**：在 `02-design.md` 第 5 节注明 `N/A（纯后端/CLI变更，不涉及前端UI）`，然后运行 `npx sdd check` 与 `npx sdd advance`，向用户展示 **《🛑 阶段决策确认卡 2：架构选型与接口数据契约》**！

---

## 四、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **红线 1（禁止模糊伪代码代替契约）**：接口和数据结构必须写出精确的字段名和类型，严禁写 `data: any` 或 `// 其他字段省略`，否则后续前端卡和后端卡必然对不上。
- ❌ **红线 2（禁止在设计文档里贴满几百行完整业务实现代码）**：设计文档锁的是**签名、结构、边界与调用流**，不要把 Stage 4 该写的具体函数体实现全塞进设计文档。
- ❌ **红线 3（禁止遗漏存量兼容与错误分支）**：必须核对 `01-explore-and-req.md` 中的每一条 `[REQ-x]` 在设计中都有对应的模块和接口支撑。
