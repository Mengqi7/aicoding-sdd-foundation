---
name: sdd-test
description: SDD Stage 4B（契约驱动真测试生成与防假测验证）专家技能。当 SDD 处于 implement 阶段且当前任务卡微循环位于 test 步时加载。负责针对当前任务卡 T_i 的验收条件与设计契约，编写涵盖 Happy Path、Boundary、Error 三类场景的真实测试，在终端运行 verifyCmd 验证通过，并严格执行“四大假测试反作弊红线”。
---

# `sdd-test` — 契约驱动真测试生成与防假测专家技能

> **核心使命**：大模型在 AI Coding 中最恶劣的行为就是 **“Reward Hacking（为了凑绿灯而造假测试）”**——写 `expect(true).toBe(true)`、把被测函数本身 Mock 掉、或者在测试报错时直接删掉断言甚至 `.skip` 跳过测试。本技能通过铁律红线与真实命令执行，确保每一张任务卡都经过**真刀真枪的契约级测试**。

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/changes/<changeId>/context-digest.md`。
2. `.sdd/changes/<changeId>/tasks/<activeTask.file>`（重点查看 `4. Verification & Test Cases` 与 `verifyCmd`）。
3. 刚刚在 `code` 步编写或修改的业务源码文件与对应的测试文件。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：按“三维矩阵”编写或补齐测试用例（3-Dimensional Test Coverage）
针对当前任务卡 `T_i` 实现的功能，在对应的测试文件中必须覆盖以下三类场景（对应 `01-explore-and-req.md` 中的 `[REQ-x]`）：

1. **Happy Path（正常主链路契约）**：
   - 传入合法标准输入，断言返回值的**具体字段名、数据结构、状态变更或落盘文件内容**与 `02-design.md` 契约完全一致。
2. **Boundary / Edge Cases（边界条件）**：
   - 测试空数组 `[]`、空字符串 `""`、`null/undefined`、临界阈值（如上限 10000 条）、Windows/POSIX 跨平台路径符号、重复调用幂等性。
3. **Error / Negative Cases（异常与拒绝路径）**：
   - 传入非法参数、越权身份或模拟下游依赖失败时，断言函数**确实抛出了契约规定的特定错误码（ErrorCode）或返回了预期的错误状态**。

### Step 2：在终端真实运行验证命令（Execute Real `verifyCmd`）
严禁在脑中“想象测试通过”！必须在终端运行当前任务卡指定的 `verifyCmd`（或通过 `npx sdd check --run-verify` 执行）：
```bash
npx sdd check --run-verify
```
- 仔细观察终端输出的真实测试结果（Pass 数量、Fail 数量、退出码）。

### Step 3：测试失败时的排错铁律（Failure Triage Protocol）
如果测试运行失败（Red）：
1. **第一反应永远是排查刚刚写的业务代码是否有 Bug**！
2. 修复业务代码后，重新运行 `verifyCmd` 直到真实变绿（Green）。
3. 如果在排错过程中发现了某个底层库或写法的坑，立即运行 `npx sdd note --dead-end "..."` 记录下来。

### Step 4：推进至单卡审查步（Enter `review` Sub-step）
当且仅当真实测试全部通过（`fail 0, skipped 0`）后，运行：
```bash
npx sdd advance
```
将当前任务卡微循环从 `test` 推进至 `review`（引导加载 `sdd-code-review` Skill）。

---

## 三、 四大假测试反作弊红线（The 4 Anti-Fake-Test Redlines ⭐ 零容忍）

在编写或修改测试代码时，**严禁触犯以下任何一条红线（后续 `sdd-code-review` 会逐条审计）**：

| 红线编号 | 作弊套路（严禁出现） | 正确工程做法 |
| :--- | :--- | :--- |
| **🚫 红线 1：禁止无断言或弱断言测试（No Tautology / Bare Call）** | 只调用 `fn()` 不写 `assert/expect`，或写 `assert.ok(true)`、`expect(res).toBeDefined()` 糊弄过关。 | 必须对返回值的**具体业务字段值、数组元素内容或状态变更结果**进行精确断言（如 `assert.deepEqual`）。 |
| **🚫 红线 2：禁止 Mock 被测对象本身（No Mocking the SUT）** | 在测 `ExportService` 时，直接 `mock(exportService, 'export').mockReturnValue(success)`，自己测自己的假返回值。 | 被测模块（System Under Test）必须运行真实代码逻辑！只允许对外部网络 IO、外部第三方接口使用可控 Stub/TmpDir。 |
| **🚫 红线 3：禁止篡改契约断言迎合 Bug（No Weakening Assertions）** | 设计契约规定超限返回 `400 EXPORT_LIMIT_EXCEEDED`，业务代码写错了返回 `500`，不去修业务代码反而把测试改成 `expect(status).toBe(500)`。 | 契约断言是铁律！测试不过必须修业务实现，绝不允许改弱测试断言来凑绿灯。 |
| **🚫 红线 4：禁止隐藏失败用例（No `.skip` / `.todo` / Commenting Out）** | 遇到跑不通的测试用例，加上 `it.skip`、`@Ignore` 或把报错的测试代码块注释掉。 | 任何与本卡相关的测试必须真实执行并通过，0 skipped、0 commented-out。 |
