---
name: sdd-clarify
description: SDD Stage 1B（需求澄清与结构化验收标准定义）专家技能。紧接在 sdd-explore 完成存量代码探索后执行。负责识别用户需求中的隐性假设与边界歧义，向用户提出最多 3~5 个决定架构或业务走向的关键问题（附推荐选项），并将最终结论转化为可验证的 Given/When/Then 验收场景写入 01-explore-and-req.md。
---

# `sdd-clarify` — 需求澄清与结构化验收标准专家技能

> **核心使命**：彻底终结大模型“拿到模糊需求就自己脑补假设、闷头写几千行代码最后发现全不是用户想要的”的灾难。用最克制、最精准的追问把隐性假设变成显性契约。

---

## 一、 最小输入切片（Required Context Inputs）

1. 用户的原始需求描述。
2. 刚刚由 `sdd-explore` 写入 `.sdd/changes/<changeId>/01-explore-and-req.md` 的 **`Part 1: Codebase Exploration & Impact Analysis`**。
3. `.sdd/changes/<changeId>/context-digest.md`。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：五大维度歧义扫描（Ambiguity Radar）
对照用户的原始需求与存量代码现状，在脑中快速扫描以下 5 个最容易埋雷的维度：
1. **主流程缺口（Core Flow）**：输入、触发条件、最终展示或落盘结果是否有未定义的地方？
2. **异常与边界条件（Edge & Error Cases）**：空数据、超大数据量、非法输入、网络超时、并发冲突时应该报错阻断、静默忽略还是降级处理？
3. **权限与安全边界（Auth & Security）**：哪些角色可操作？是否有跨租户/越权访问风险？
4. **存量兼容性（Backward Compatibility）**：老数据、老配置或现有调用方是否需要兼容？
5. **范围边界（Non-Goals）**：哪些看起来相关但本次明确**不做**的事情需要提前划清？

### Step 2：克制且精准地向用户发问（The "Max 3~5 Questions" Rule）
遵守以下 **“三问三不问”原则**：
- ❌ **不问代码里能查到的问题**：存量代码已经明确了技术栈、表结构或现有接口格式的，自己去代码里看，绝不拿去烦用户。
- ❌ **不问可逆的纯实现细节**：变量怎么命名、内部辅助函数怎么拆，直接按项目规范定，不要问用户。
- ❌ **不提漫无边际的开放式问题**：不要问“你对异常处理有什么要求？”，要给出具体选项！
- ✅ **只问会改变业务结果或架构走向的关键分叉点（最多 3 ~ 5 个问题）**，每个问题采用如下结构：
  > **问题 N：[简明主题]**
  > - **背景/冲突点**：在存量代码 `xxx` 中目前是...，本次需求未明确...
  > - **选项 A（推荐）**：...（说明为什么推荐，如改动最小、最安全）
  > - **选项 B**：...
  > *(注：如果需求本身极其简单清晰、没有任何关键分叉点，则无需强行凑问题，直接将默认合理决策列出请用户一并确认即可。)*

### Step 3：提炼可执行验收场景（Given / When / Then）与禁止副作用
将用户回答（或明确无歧义的需求）转化为后续 `sdd-task-decompose` 和 `sdd-test` 必须逐条覆盖的硬性验收标准：
- 每条验收标准分配唯一编号：`[REQ-01]`、`[REQ-02]`...
- 必须同时包含 **Normal（正常路径）** 与 **Boundary / Error（边界与异常路径）**。
- 明确写出 **Non-Goals & Forbidden Side Effects（本次不做的事 & 严禁破坏的存量行为）**。

---

## 三、 标准输出契约（Output Contract）

将澄清结果写入 `.sdd/changes/<changeId>/01-explore-and-req.md` 的 **`## Part 2: Clarified Requirements & Acceptance Criteria`** 章节：

```markdown
## Part 2: Clarified Requirements & Acceptance Criteria
### 2.1 Clarified Decisions (Q&A)
- **Q1 (导出数据量上限与方式)**: ... → **Decision**: 采用同步流式下载，上限 10,000 条，超出时返回 400 提示缩小筛选范围。
- **Q2 (权限控制)**: ... → **Decision**: 复用现有 `@RequireRole('admin')`。

### 2.2 Acceptance Scenarios (Given / When / Then)
- **[REQ-01] (Normal - 主链路)**: Given 管理员已登录且筛选结果 ≤ 10,000 条, When 请求导出接口, Then 返回标准 CSV 流且包含表头 `id,name,createdAt`。
- **[REQ-02] (Boundary - 空数据)**: Given 筛选结果为 0 条, When 请求导出接口, Then 返回仅含表头的合法空 CSV 文件，状态码 200。
- **[REQ-03] (Error - 超限阻断)**: Given 筛选结果 > 10,000 条, When 请求导出接口, Then 拒绝导出并返回状态码 400 及错误码 `EXPORT_LIMIT_EXCEEDED`。

### 2.3 Non-Goals & Forbidden Side Effects
- 本次不修改原有的分页查询接口 `/api/users` 的返回结构。
- 本次不引入 Redis 或外部消息队列。
```

写入完成后：
1. 若有重要架构级决定，运行 `npx sdd note --decision "..."` 同步到 `context-digest.md`。
2. 运行 `npx sdd check` 自检文档完整性。
3. 运行 `npx sdd advance`（不带 `--approve`），向用户展示 **《🛑 阶段决策确认卡 1：存量影响面、需求澄清决策与推荐轨道》**，请求用户确认！

---

## 四、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **禁止形容词验收标准**：严禁写“性能良好、界面美观、处理得当”这类无法写测试断言的空话；必须量化为具体的状态码、字段名、行为表现。
- ❌ **禁止只写 Happy Path**：至少要有 1~2 条针对异常输入、空值或边界条件的 `[REQ-x]`。
- ❌ **禁止跳过人工确认直接进 Design 或写代码**：`01-explore-and-req.md` 是整座大厦的地基，未经用户确认通过，绝不允许进入下一阶段。
