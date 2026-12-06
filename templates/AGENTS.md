# AGENTS.md — 本仓库的 AI 开发纪律（单一事实源）

> 不论你从 Codex、Claude Code、Cursor、Copilot、WorkBuddy 还是自研 Harness 进来，
> **都先读完本文件**。所有工具的适配文件（`CLAUDE.md`、`.cursor/rules`、
> `.github/copilot-instructions.md`、`GEMINI.md`）都只是 3 行引用壳，内容以本文件为准。

## 一、这个仓库不接受"凭感觉开发"

流程由 `.sdd/` 状态机强制约束，不由你的自觉约束。

## 二、进场三步（每次会话开头必做）

```bash
py -3 scripts/sdd.py context        # 重建现场：生成/刷新 .sdd/context-digest.md
py -3 scripts/sdd.py next --prompt  # 拿到「下一步动作包」：目标/边界/出口条件/证据
```

**没有动作包就别动手。** 动作包告诉你：现在处于哪个阶段、唯一要产出的文件、允许改哪些路径、什么算完成。

## 三、五条硬规则

1. **不许改状态文件**：`.sdd/state.json`、`.sdd/next-action.json`、`.sdd/gates/**` 由脚本唯一写入。手改 = 伪造，视为作弊。
2. **不许跳过门禁**：每个阶段结束必须跑 `sdd.py gate run <gate>`，`exit 1` 就是不许推进。改产物让门禁通过是允许的；改判定让门禁通过是禁止的。
3. **不许假测试**：每组测试必须有「红态」（改动前失败）与「绿态」（改动后通过）记录。只有绿态不算测过。禁止 `assert True`、禁止只测 happy path。
4. **不许越界**：只改动作包 `write_allow` 里的路径。`sdd.py guard` 会用 git 实际改动比对，越界即失败。
5. **交接必须留痕**：会话结束或换人前，必须
   ```bash
   py -3 scripts/sdd.py note --decision "..." --dead-end "..." --question "..." --next "..."
   py -3 scripts/sdd.py handoff --to <下一角色>
   ```
   **`--dead-end` 尤其重要**：记录"试过但不行"的方向。省掉它，下一个 Agent 会重走你的死路。

## 四、阶段与门禁

| 阶段 | 唯一产物 | 出口门禁 |
|---|---|---|
| clarify | `.sdd/00-requirements.md` | `dor`（DoR 八项） |
| design | `.sdd/01-design.md` | `design`（现状/影响面/契约/ADR） |
| decompose | `.sdd/04-tasks.md` | `tasks`（四要素 + 无环 + 无孤儿） |
| build | 代码 + 证据 | `build`（编译 + 单测） |
| test | `.sdd/06-test/test-report.md` | `test`（红→绿 + 契约 + 覆盖率） |
| review | `.sdd/07-review/review.md` | `review`（无 blocker） |
| verify | `.sdd/08-verify/verify.md` | `verify`（真环境证据） |
| archived | — | `rtm`（四列闭合） |

## 五、遇到不确定时

- **业务规则有多种后果** → 停下提问，不要替业务方决定。
- **可逆的技术细节** → 自己定，写进 `sdd.py note --decision`。
- **越改越乱 / 测试改不动** → 写 `--dead-end` 后 `sdd.py rollback`，不要硬推。

## 六、禁止事项（会被门禁或审查打回）

- 用 mock 数据冒充真环境验证
- 为通过测试而放宽断言、删除失败用例、跳过 `it.skip`
- 把未完成项写成"已完成"
- 在没有任务卡的情况下"顺手重构"
