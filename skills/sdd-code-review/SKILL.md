---
name: sdd-code-review
description: SDD Stage 4C（单卡契约对齐、快照越界核查与反假测代码审查）专家技能。在 implement 阶段 review 子步加载。负责结合 sdd check 与实际增量完成契约一致性、测试真实性、向后兼容性与代码整洁度四维审查。
---

# `sdd-code-review` — 单卡契约对齐、快照防越界与质量守门规程

## 一、 最小输入切片
1. `context-digest.md`、当前任务卡 `tasks/<activeTask.file>` 及 `02-design.md` 契约切片。
2. `sdd check --run-verify` 实时报告与当前任务卡代码增量（`git diff`）。

---

## 二、 客观雷达体检与四维穿透审查

### Step 1：运行客观检核雷达
在终端执行 `sdd check --run-verify`（本地包亦可用 `npx sdd check --run-verify`）：
- **无 Git 仓库警示（`GIT_SCOPE_UNAVAILABLE`）**：若项目未初始化 Git，**严禁向用户宣称“Git 越界检查已通过”**！须结合本地快照结果人工核对改动文件并如实说明。
- **越界与篡改前序锁定卡拦截（`OUT_OF_SCOPE_EDIT`）**：
  - 属顺手误改、临时调试文件或误触前序已完成卡片锁定文件的，立即回滚还原；
  - 确属本卡不可或缺的连带修改，先补充至 `tasks/T_i.md` 的 `writeScope`（注意审查是否存在“前端卡被迫大改后端核心逻辑”的拆卡失衡），重跑 `sdd check` 确认清零。
- **测试红线拦截（`FAKE_OR_SKIPPED_TEST` / `VERIFY_CMD_FAILED`）**：存在 `.only`、空测试体、`.skip` 或验证失败时必须立即修复，`sdd advance` 门禁将拒绝带病完成本卡。

### Step 2：四维穿透式代码审查表
| 审查维度 | 核心核查清单 | 发现问题处置 |
| :--- | :--- | :--- |
| **1. 契约与兼容对齐<br>(Contract Alignment)** | • 路由、函数签名、DTO 字段、可空性与错误码是否 100% 匹配 `02-design.md`？<br>• 存量改造是否保持了公共签名与数据结构的向后兼容，未破坏既有调用方？ | **阻断**：立即修正代码对齐契约（若契约确需变更，必须先回退或更新设计并记录决策）。 |
| **2. 测试真实性<br>(Test Authenticity)** | • 逐行核查测试文件是否触犯四大假测试红线（无断言、Mock 被测体、篡改契约、`.skip/.only`）？<br>• 边界与异常分支是否真实测到？ | **阻断**：补齐真实业务断言并重跑 `verifyCmd` 通过。 |
| **3. 安全与健壮性<br>(Security & Robustness)** | • 有无硬编码凭证/密钥、SQL/命令拼接注入、路径穿越或越权漏检？<br>• 异常与外部资源（连接/句柄/临时目录）是否妥善释放且无空 `catch {}`？ | **阻断**：立即修复安全与资源泄漏隐患。 |
| **4. 整洁度与规范<br>(Cleanliness & Lint)** | • 有无遗留调试日志、`TODO` 占位符、注释掉的死代码或无关格式化噪音？<br>• 公共接口注释是否清晰？若项目配置了 Linter / CodeCheck，**仅对本次变更文件范围**核验零新增告警。 | **立即清理**：保持提交增量极度干净。 |

### Step 3：锁定本卡快照并推进
审查全部通过且 `sdd check --run-verify` 无阻断项后，如有交接要点运行 `sdd note --handoff "..."`（滚动保留最新要点），最后运行 `sdd advance` 锁定本卡文件哈希快照并自动激活下一张卡（或进入 `verify` 阶段）。
