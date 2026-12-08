---
name: sdd-code-review
description: SDD Stage 4C（单卡契约对齐、假测试排查与越界代码审查）专家技能。当 SDD 处于 implement 阶段且当前任务卡微循环位于 review 步时加载。负责运行 sdd check 排查 OUT_OF_SCOPE_EDIT 越界修改，并从“契约一致性、测试真实性、安全与健壮性、代码整洁度”四个维度审查当前任务卡增量，合格后打卡流转至下一张任务卡。
---

# `sdd-code-review` — 契约对齐与代码质量审查专家技能

> **核心使命**：在每张任务卡（Task Card）完成编码和单测后、合入下一张卡之前，充当一道**客观、冷静的“卡级守门员（Card Gatekeeper）”**。防止“虽然测试跑过了，但顺手改坏了别的文件、接口字段跟设计文档对不上、测试实际上是空断言、或者留了一堆调试垃圾”带病流入下游任务卡。

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/changes/<changeId>/context-digest.md`。
2. `.sdd/changes/<changeId>/tasks/<activeTask.file>`（当前任务卡要求与 `writeScope`）。
3. `.sdd/changes/<changeId>/02-design.md`（若为 Fast Track 则读 `01-explore-and-req.md`）。
4. `npx sdd check --run-verify` 的实时检查报告与 `git diff` 实际代码增量。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：运行客观雷达体检（Objective Radar Check）
在终端执行：
```bash
npx sdd check --run-verify
```
- **检查点 1（越界雷达 `OUT_OF_SCOPE_EDIT`）**：
  - 若 `sdd check` 提示有文件超出了当前任务卡的 `writeScope`（退出码 `2`）：
    - 逐一检视这些越界文件：如果是顺手误改、临时调试或无关格式化，**立即用 `git checkout -- <file>` 回滚或清理**；
    - 如果该文件确属完成本卡不可或缺的连带修改（如导出公共类型），先将其正式补充进当前任务卡 `tasks/T_i.md` 的 `writeScope` Frontmatter 中，并重跑 `npx sdd check` 确认 `PASS`。
- **检查点 2（验证命令 `VERIFY_CMD_FAILED`）**：
  - 确保任务卡的 `verifyCmd` 在当前最新工作区状态下 100% 运行通过（退出码 `0`）。

### Step 2：四维穿透式代码审查（The 4-Dimensional Code Audit）
阅读当前任务卡涉及的文件变更（`git diff`），逐一核对以下 4 个维度：

| 审查维度 | 核心核查清单（Checklist） | 发现问题时的处置 |
| :--- | :--- | :--- |
| **1. 契约一致性<br>(Contract Alignment)** | • 导出的函数名、类名、HTTP 路由、状态码、错误码是否与 `02-design.md` 完全一致？<br>• 入参和返回值 DTO 的字段名、大小写、可选性（Nullable）有无私自偏离？<br>• 任务卡要求的 `[REQ-x]` 场景是否全部实现，有无遗漏分支？ | **Blocking**：立即修正代码使其严格对齐设计契约（或若设计确需调整，先更新设计文档并记录 `sdd note --decision`）。 |
| **2. 测试真实性<br>(Test Authenticity)** | • 打开本卡的测试文件，检查是否触犯了 `sdd-test` 的**四大假测试红线**？<br>• 有无空断言、`assert.ok(true)`、Mock 被测函数本身、或 `.skip` 跳过的用例？<br>• 异常与边界条件是否真被测到了？ | **Blocking**：立即补齐真实业务断言并重跑测试，绝不允许假测试过关。 |
| **3. 安全与健壮性<br>(Security & Robustness)** | • 有无硬编码密钥/Token/内网敏感地址？<br>• 外部输入、文件路径、Shell 参数有无注入或越界隐患？<br>• 异步 Promise/IO 异常有无妥善捕获或向上抛出，有无静默吞错 `catch {}`？<br>• 跨平台路径是否已统一使用 `normalizeRelPath`（POSIX `/`）？ | **Blocking**：立即修复安全与异常处理隐患。 |
| **4. 代码整洁度与规范<br>(Cleanliness & Style)** | • 有无遗留的调试语句（`console.log` / `debugger` / 临时 `print`）？<br>• 有无大段注释掉的废弃代码、`TODO` 占位符或未使用的导入（Unused imports）？<br>• 公共接口/函数是否带有清晰的职责注释？是否符合仓库既有代码规范？ | **立即清理**：删除调试垃圾与死代码，保持极度干净的提交质量。 |

### Step 3：完成本卡打卡，流转至下一张任务卡（Complete Card & Advance）
当 `npx sdd check --run-verify` 返回 `PASS`（退出码 `0`）且四维审查全部通过后：
1. 若本卡实现过程中有值得后续卡片注意的交接事项，运行 `npx sdd note --handoff "T_i 已完成：..."`。
2. 运行：
   ```bash
   npx sdd advance
   ```
   - CLI 会将当前任务卡 `T_i` 标记为 `done`；
   - 若还有下一张待办卡 `T_{i+1}`，自动激活 `T_{i+1} [code]` 继续微循环；
   - 若所有任务卡均已完成，自动切换进入 Stage 5（`verify` 本地沙箱验证阶段）！

---

## 三、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **禁止“走过场式”口头审查**：不跑 `npx sdd check --run-verify`、不看实际文件变更就直接调 `sdd advance` 属于严重违规。
- ❌ **禁止对越界警告视而不见**：只要 `outOfScopeFiles` 不为空，必须先处置（回滚误改或合法登记范围）直到 `sdd check` 变绿，才能完成本卡。
