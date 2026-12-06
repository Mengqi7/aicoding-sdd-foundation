# 上下文工程 · 多 Agent 协作 · 跨工具适配（设计稿 M0.5）

> 本文回答三类问题：AI 在多 Agent 下会不会协作失灵？上下文压缩丢信息怎么救？怎么让 Codex / Claude Code / WorkBuddy / Copilot / 自研 Harness 都按同一套流程走？
>
> 结论先给：**这三件事是同一个问题——流程不能依赖上下文，只能依赖文件。**

---

## 1. 核心命题：上下文是易失的，文件才是可靠的

一个 LLM 会话的上下文有三个必然特征：

| 特征 | 后果 |
|---|---|
| **有限**（窗口会满） | 满了就要压缩，压缩就有损 |
| **易失**（会话会断） | 断了下一次就是"陌生人" |
| **不可审计**（你无法核对它记住了什么） | 它"以为"记得，你无从验证 |

所以任何"把关键信息放在上下文里"的流程，都必然在某个压缩点或断点出错。这是设计缺陷，不是调优问题。

**正确的反转**：把流程设计成 **任何 Agent 在任意时刻，都能从文件重建出它需要的最小上下文**。这样"压缩丢信息"就不再是灾难——因为没有任何东西依赖上下文存活。

> 一句话：**压缩的目标不是"压得更好"，而是"压掉可重建的，只留不可重建的"。**

---

## 2. 上下文工程

### 2.1 四档压缩策略

不要"一律摘要"。按**可重建性**分四档，判据只有一句：**丢了它，下一个 Agent 会不会做错事？**

| 档 | 处理方式 | 判据 | 典型内容 |
|---|---|---|---|
| **KEEP** | 原样保留，逐字不动 | 措辞本身就是约束 | 任务卡的断言、API 契约、错误栈、当前任务卡全文 |
| **DECIDE** | 压成「决策 + 理由」一句话 | 细节可查，理由不可再生 | ADR、已排除方案、业务规则取舍 |
| **REF** | 只留路径 + hash | 需要时可回取原文 | 代码、日志、证据文件、需求全文 |
| **DROP** | 直接丢弃 | 可随时重算 | grep 中间结果、失败的探索细节、闲聊 |

最容易被压掉、代价最高的，恰恰是 **DECIDE 档里的「已排除的死路」**：上一个人试过两周发现走不通，压掉之后下一个人会再试两周。
所以在实现里，我把它单独做成一个强制字段（`--dead-end`），不写它，`context check` 就不通过。

### 2.2 两区分离：GENERATED / MANUAL

`.sdd/context-digest.md` 分两区，这是防"AI 编造状态"的关键：

```markdown
<!-- GENERATED:START 本区由 sdd.py context 生成，禁止手改 -->
（阶段、门禁、任务进度、证据索引、机器计算的下一步）
<!-- GENERATED:END -->

<!-- MANUAL:START 本区由当前 Agent 维护，交接前必须更新 -->
（不可遗忘的决策、已排除的死路、开放问题、下一步意图）
<!-- MANUAL:END -->
```

- **GENERATED 区**：脚本从 `state.json` + 各产物**重算**，刷新时整体覆盖。AI 改它没意义（下次就没了），也无法靠它伪造进度。
- **MANUAL 区**：只有人能提供的信息（为什么这么决策、试过什么不行）。刷新时**原样保留**，所以反复重建不丢。

这个分界的价值：**状态永远由事实推导，判断永远由人/Agent 留下**，两者不混。

### 2.3 最小充分集五问

任何 Agent 进场，只需要回答五个问题，答案全部来自 `next-action.json`：

1. 我在哪个阶段？→ `stage`
2. 这个阶段的出口门禁是什么？→ `exit.gate`
3. 我唯一要产出的东西是什么？→ `output` / `evidence.dir`
4. 我不能碰什么？→ `constraints.write_deny` + `must_not`
5. 我怎么证明做完了？→ `acceptance` + `evidence`

这五问构成"最小充分集"。**不需要整个对话历史，也不需要完整需求文档。**

### 2.4 预算控制

实测生成两份快照，体量都很小：

| 场景 | 快照体量 |
|---|---|
| 1 需求 / 2 任务卡 / 0 证据 | 约 1.05 KB（≈ 350–500 tokens） |

设计原则：需求只列 `ID + 标题`（一行一条），任务只展开"进行中"的完整卡，已完成只留证据路径，证据只列最近 25 个文件。**快照体积随证据增长是线性但极缓**，因为内容都换成了路径。

---

## 3. 多 Agent 协作

### 3.1 五种必然发生的协作故障

不是我悲观，这五类在真实多 Agent 系统里一定会出现，区别只是有没有机制挡住。

| # | 故障 | 机理 | 机制（已实现） |
|---|---|---|---|
| 1 | **上下文污染** | 子 Agent 把父的假设当事实；父被子的探索轨迹带偏 | **子只回「结构化摘要 + 产物路径」，不回传思维过程**；父按路径取，不继承子的上下文 |
| 2 | **状态竞争** | 两个 Agent 同时改同一文件/状态 | `state.json` 单写者（只有脚本能写）+ `lock` + 每次改动后 `verify_hashes` |
| 3 | **责任扩散** | 都以为别人会测/会验，最后没人验 | 每张卡唯一 owner + 唯一证据目录 + `gate_rtm` 四列闭合（缺格即失败） |
| 4 | **目标漂移** | 子 Agent 为"完成任务"顺手重构、扩大范围 | `write_allow` 白名单 + `guard` 用 git 实际改动比对，越界即 `exit 1` |
| 5 | **上下文爆炸** | 多个 Agent 自由互聊，消息量指数增长 | **禁止 Mesh 拓扑**（见 3.2） |

### 3.2 只允许三种拓扑

| 拓扑 | 结构 | 适用 | 风险 |
|---|---|---|---|
| **Supervisor**（默认） | 总控派发 → 工人执行 → 总控收证据 | 实现、审查 | 总控成瓶颈 |
| **Pipeline** | 阶段串行，产物传递 | clarify→design→…→verify | 上游错下游全错（靠门禁阻断） |
| **Pair** | 实现者 ↔ 审查者（一攻一防） | build ↔ review | 需要两方都独立 |

**禁止 Mesh**（Agent 之间自由互聊）：上下文爆炸 + 责任不清 + 不可审计，三重问题同时出现。

### 3.3 硬规则：Agent 之间不直接对话，只通过文件通信

这是整套设计里最重要的一条纪律。理由：

- 直接对话 = 上下文互相污染，且**没有审计痕迹**（聊完就没了）
- 文件通信 = 可 diff、可回放、可追责、可被任何人接手

所以"多 Agent 协作"在本底座里的落地形式是：**每个 Agent 读写同一组文件，通过文件交接，而不是通过消息对话。**

具体形态：
```
Agent A 写 .sdd/04-tasks.md 的一行状态 + .sdd/evidence/xxx/
        ↓（文件是唯一介质）
Agent B 读 .sdd/context-digest.md + next-action.json 接手
```

### 3.4 派发协议（四要素，缺一不派）

```
【目标】FR-01-T1 用户表迁移
【边界】只改 migrations/**、src/db/schema.ts
【口径】断言：users 表存在且 email 唯一索引
【产出】.sdd/evidence/FR-01-T1/
```

四要素直接由 `next-action.json` 生成，不需要人手写 prompt。

---

## 4. 交接协议（七段）

`.sdd/handoff.md` 固定七段，缺一段都会导致接手者做错事：

| 段 | 内容 | 为什么必须有 |
|---|---|---|
| 1 | 交给谁 + 时间 + 阶段 + 门禁状态 | 上下文起点 |
| 2 | **已完成 + 证据路径** | 只认证据不认口头 |
| 3 | 未完成 + 卡点 | 避免重复劳动 |
| 4 | **不能重开的决策** | 否则会推翻已冻结的理由 |
| 5 | **已排除的死路** | 压缩最易丢、代价最高 |
| 6 | 下一步（命令级，机器计算为准） | 避免"意图过期" |
| 7 | 环境状态 + 证据数量 | 接手先知道要装什么 |

**实测发现并修掉的一个真实缺陷**：最初第 6 段引用 digest 里人手写的"下一步意图"，结果在阶段推进后该意图已过期（写着"补齐 DoR 后推进 design"，但实际已到 build）。
修正为**机器计算优先**，人工意图降为"可能已过期，仅作参考"。这类偏差只能靠实跑发现。

---

## 5. 防跑偏三重：白名单 / 门禁 / 证据

| 层 | 挡什么 | 实现 | 实测结果 |
|---|---|---|---|
| **白名单** | 代码跑偏（顺手改别的模块） | `gate_scope.py`：git 实际改动 vs 任务卡 `改动范围` | 改动 `src/other/hack.ts` 而白名单只有 `src/auth/**` → `exit 1`，精确报出越界文件 |
| **门禁** | 阶段跑偏（跳步、假测试、无设计） | 8 道脚本门禁 + 产物 SHA256 锁定 | 门禁通过后偷改文件 → `advance` 拒绝 |
| **证据** | 交付跑偏（口头说完成） | 证据落盘 + `gate_rtm` 四列闭合 | 有需求无任务 → `exit 1`（孤儿需求） |

三层不可互相替代：白名单管**范围**，门禁管**质量**，证据管**真实性**。

---

## 6. 跨工具适配：怎么让任何 AI 工具都按你的流程走

### 6.1 问题的本质

你不可能为每个工具写一套流程提示词——那是 6 份会各自漂移的副本。而且提示词方案本身不可靠：AI 会忘记、会跳步、会自称"已通过"。

**唯一可靠的假设是：任何 AI 工具都能做两件事——读文件、跑命令。** 围绕这个最小假设设计，就能通吃。

### 6.2 AAEP：Agent 无关执行协议

`next-action.json` 是给机器读的动作包；`next --prompt` 是同一份内容的提示词版。同一事实，两种形态：

```json
{
  "protocol": "AAEP/1.0",
  "stage": "build",
  "action_id": "FR-01-T1",
  "action_type": "implement",
  "role": "实现工程师",
  "goal": "FR-01-T1 用户表迁移",
  "inputs": [{"kind": "task_card", "ref": ".sdd/04-tasks.md#FR-01-T1"}],
  "constraints": {
    "write_allow": ["migrations/**", "src/db/schema.ts"],
    "write_deny": [".sdd/state.json", ".sdd/gates/**"],
    "must_not": ["不得修改任务卡范围外的文件", "不得为让测试通过而放宽断言"]
  },
  "acceptance": ["运行入口可执行：`npm run migrate`"],
  "evidence": {"dir": ".sdd/evidence/FR-01-T1/"},
  "exit": {"gate": "build", "scope_check": "py -3 scripts/sdd.py guard"}
}
```

**关键**：动作包里没有"流程说明"。流程由脚本持有，AI 只拿到"当前这一件事"。

### 6.3 四种执行模式（按工具能力降级）

| 模式 | 谁控制流程 | 适用工具 | 命令 |
|---|---|---|---|
| **原生** | 工具自己（读 AGENTS.md + 跑 shell） | Claude Code、Codex、Cursor、WorkBuddy、Copilot Agent | 直接对话，它自己调 `sdd.py` |
| **驱动** | `drive.py`（脚本当调度器） | 有非交互 CLI 的 Agent | `py -3 scripts/drive.py --agent-cmd "claude -p"` |
| **人工** | 人复制动作包 | 网页版 / 无 CLI | `py -3 scripts/drive.py --dry-run` |
| **守卫** | CI（叠加在所有模式上） | 团队 | `py -3 scripts/drive.py --check-only` |

**驱动模式是这套方案的核心答案**：

```
while 有下一步:
    动作包 = next()
    交给 AI（只这一件事）
    跑 guard（越界？停）
    跑 gate（不过？停）
    过了才 advance()
```

AI 永远只看见当前一个动作包，**因此它不需要记住流程，也不可能跳步**——推进权在 `drive.py` 手里。这比任何"请遵守流程"的提示词都硬。

安全阀：`--max-steps`（默认 5），防止 Agent 循环失控；门禁失败就地停止，不自动回退（回退要人判断原因）。

> 适配注意：`--agent-cmd` 把动作包从 **stdin** 传入。`claude -p`、`codex exec` 支持；若你的工具只接受参数，把动作包写到文件再用参数引用即可（`drive.py --dry-run > .sdd/action.md` 然后 `your-tool --file .sdd/action.md`）。

### 6.4 单一事实源 + 适配壳

根目录 `AGENTS.md` 是唯一内容源，其余工具的约定文件都是 3 行引用壳，**永不产生第二份会漂移的副本**：

| 工具 | 约定文件 | 落地方式 |
|---|---|---|
| **Codex（OpenAI）** | `AGENTS.md` | 原生支持，放根目录即生效 |
| **Claude Code** | `CLAUDE.md` | 写 `见 AGENTS.md`，另可在 `.claude/settings.json` 的 hook 里挂 `sdd.py guard` |
| **Cursor** | `.cursor/rules/sdd.mdc` | 建一条 `alwaysApply: true` 规则，内容指向 `AGENTS.md` |
| **GitHub Copilot** | `.github/copilot-instructions.md` | 指向 `AGENTS.md` |
| **Gemini CLI** | `GEMINI.md` | 指向 `AGENTS.md` |
| **WorkBuddy** | `SKILL.md`（插件技能） | 技能里写"先调 `sdd.py next`，按包执行"，门禁交给脚本 |
| **DeepSeek Harness / 自研** | 任意 | 直接消费 `next-action.json`（AAEP 是纯 JSON，无依赖） |

`templates/AGENTS.md` 已按"五条硬规则 + 进场三步 + 阶段门禁表"写好，可直接拷进任何项目。

### 6.5 为什么这样能通吃

因为适配层只有两条假设：

1. 工具能读到仓库里的一个 markdown → 它知道纪律（AGENTS.md）
2. 工具能跑一条 shell 命令 → 它能拿到动作包、能过门禁

**不需要**工具支持子 Agent、不需要 MCP、不需要特定插件体系。能力再弱的工具，降级到"人复制动作包"也能跑。这就是跨工具的真正保障：**流程确定性由脚本保证，不由工具能力保证。**

---

## 7. 这就是一套 Harness —— 但要做「薄」的

你自己已经点到了：做到这个程度就是 Harness 工程。承认它，但要做薄。四条标准：

| 标准 | 含义 | 本设计的做法 |
|---|---|---|
| **无守护进程** | 没有常驻服务，不占端口不占内存 | 纯 CLI + 文件，随用随跑 |
| **无数据库** | 状态是人类可读的文本 | `state.json` + markdown，可 git diff、可 code review |
| **无私有 DSL** | 不引入需要学习的语言 | 配置是 JSON，脚本是 Python 标准库，零依赖 |
| **可降级** | 这套东西挂了，项目还能手动继续 | 产物全是文件，跳过脚本只失去"拦截能力"，不失去数据 |

再加一条工程纪律：**有安全阀**。`drive.py --max-steps`、门禁失败即停、`--override` 需人工确认并记录到 `overrides`。

对比"厚 Harness"（LangGraph / CrewAI 那类）：运行时崩溃 = 全线停摆、状态在内存 = 不可恢复、绑定框架 = 换工具全废。薄 Harness 用"文件 + CLI"换来的是**可恢复、可审计、可移植**。

---

## 8. 本轮已实现并实测

| 能力 | 文件 | 实测证据 |
|---|---|---|
| 上下文快照生成（两区、四档压缩） | `scripts/lib/context.py` | 生成 1.05 KB 快照，含现场/门禁/需求/决策/任务/证据六段 |
| 上下文完整性硬约束 | `context check` | MANUAL 区未填 → `advance` 返回 `exit 1`（实测拦住） |
| 交接检查点七段 | `scripts/lib/handoff.py` | 生成完整七段；修复"意图过期"缺陷 |
| AAEP 动作包 | `scripts/lib/nextaction.py` | build 阶段输出 `FR-01-T1` 的 JSON + 提示词两版 |
| 越界拦截（防代码跑偏） | `scripts/gates/gate_scope.py` | 白名单 `src/auth/**`，偷改 `src/other/hack.ts` → `exit 1` |
| 流程驱动器 | `scripts/drive.py` | `--dry-run` 输出当前动作包；`--check-only` 只验门禁 |
| 跨工具纪律单一源 | `templates/AGENTS.md` | 五条硬规则 + 进场三步 + 阶段门禁表 |

实测记录（真实命令与退出码）：

```
sdd.py gate run dor        → exit 1（DoR 0/8 未勾）
sdd.py context             → exit 0（生成快照，manual_empty=true）
sdd.py advance             → exit 1（上下文未就绪，拒绝推进）
sdd.py note ...            → exit 0（四段均已写入）
sdd.py gate run dor        → exit 0
sdd.py advance             → exit 0（clarify → design）
sdd.py next                → 输出 design 动作包（role=架构设计者）
sdd.py next --prompt        → 输出 FR-01-T1 实现动作包（含白名单与证据要求）
sdd.py guard（临时 git 仓库）→ 越界时 exit 1，精确报出 src/other/hack.ts
drive.py --dry-run          → 输出当前动作包，exit 0
```

---

## 9. 未决与风险（诚实清单）

| 项 | 现状 | 计划 |
|---|---|---|
| `next` 在 build 阶段只挑"一张卡" | 串行执行，未并行派发 | 无依赖卡可同批派发（Supervisor 并行），M1 |
| 上下文快照未做 token 级精确计量 | 用字符数粗估 | 接 tokenizer 后精确 |
| `drive.py --agent-cmd` 的 stdin 适配 | `claude -p` / `codex exec` 可用，其余需调参 | 加 `--prompt-file` 模式 |
| MATUAL 区靠人/Agent 自觉填 | 已用 `advance` 硬拦，但内容质量无法自动判定 | 可加"决策必须带理由"的正则校验 |
| 跨工具适配壳仅提供 AGENTS.md | 其余工具的壳未实际生成 | 提供 `sdd.py adapt --tool cursor/claude/copilot` 一键生成 |

---

## 10. 下一步建议

按价值排序，我建议先做 **`sdd.py adapt`（一键生成各工具适配壳）** —— 成本最低、直接解决"嵌不进现有工具"的落地障碍；再做 **M1 的 `gate_test`（红→绿）**，因为它是"假测试"的唯一硬解。
