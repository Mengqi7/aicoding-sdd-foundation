# SDD 交付底座（sdd-foundation）

给「用 AI 写代码」这件事加一层控制平面：让流程不可跳步、验收不可伪造、上下文不可丢失。

> 它不是代码生成器，是质量与流程的约束层，架在任何宿主 Harness（Claude Code / Codex / Cursor / Copilot / WorkBuddy / 自研）之上。
> **抢不到宿主的执行循环，就抢「放行权」**——门禁不过，`advance` 拒绝推进。

一个**可执行的约束层**：用硬门禁把「需求 → 设计 → 拆解 → 开发 → 测试 → 审查 → 真环境 → 归档」串起来。任何环节不达标，`exit 1` 就地阻断，AI 无法伪装通过。

同时它解决 AI 编码最容易崩的三件事：**上下文丢失、多 Agent 跑偏、换工具就失效**。

## 先读哪份文档

| 文档 | 是什么 | 状态 |
|---|---|---|
| [`designs/sdd-foundation-harness-design-v4.md`](designs/sdd-foundation-harness-design-v4.md) | **权威架构 v4.1（唯一事实源）**：产品边界、六层设计、模型分派、9 道门禁规格、接口签名、实施顺序 | 当前 |
| [`designs/sdd-foundation-harness-review-v1.md`](designs/sdd-foundation-harness-review-v1.md) | 现状诊断：13 项缺口定级、重构决策卡、迁移顺序 | 当前 |
| `designs/archive/` | v0–v3 历史稿，**保留不删**（本产品主张可审计、可回放，删自己的历史与它矛盾） | 归档 |
| `scripts/` | Python 实现，**冻结为 baseline**：后续 Node 重写由它做行为预言机，只锁退出码语义 | 基线 |

## 核心原则

1. **门禁脚本化**：合格与否由脚本 `exit code` 裁决，不由 AI 自称。
2. **状态唯一写入**：`state.json` 只由 `scripts/sdd.py` 写，AI 只能读。
3. **产物 Hash 锁定**：门禁通过后文件被改动 → 门禁自动失效，必须重跑。
4. **RTM 四列闭合**：需求 ↔ 任务 无孤儿才放行。
5. **项目无关**：编译/测试命令全在 `sdd.config.json`，Node/Go/Python/前端都能套。
6. **上下文可重建**：关键信息不在对话里，在文件里；任何 Agent 进场都能重建最小工作集。
7. **流程推进权在脚本**：AI 只拿到「当前这一件事」，跳不了步。

## 目录

```
sdd-foundation/
├── README.md                    # 本文件
├── sdd.config.json              # 每项目改这里
├── designs/
│   ├── sdd-foundation-harness-design-v4.md    # 权威架构（唯一事实源）
│   ├── sdd-foundation-harness-review-v1.md    # 现状诊断与重构决策卡
│   └── archive/                 # v0–v3 历史稿
├── scripts/
│   ├── sdd.py                   # 状态机 CLI（唯一入口）
│   ├── drive.py                 # 通用驱动器（把流程推进权从 AI 拿走）
│   ├── lib/{common,state,rtm,context,nextaction,handoff,adapters}.py
│   └── gates/{gate_dor,gate_rtm,gate_scope}.py   # 已实现三道（baseline）
├── templates/{00-requirements,04-tasks,task-card,AGENTS}.md
└── .sdd/                        # 运行时（在「使用它的项目」里生成，提交 git）
    ├── state.json               # 唯一状态源（脚本写）
    ├── context-digest.md        # 上下文快照：两区（GENERATED / MANUAL）
    ├── next-action.json         # AAEP 动作包（给任何 AI 工具读）
    ├── handoff.md               # 交接检查点（七段）
    ├── gates/                   # 门禁记录（含产物 hash）
    └── evidence/                # 证据文件
```

## 快速开始

```bash
cd <你的项目>
cp -r <sdd-foundation>/scripts <sdd-foundation>/templates .
cp <sdd-foundation>/sdd.config.json .
# 编辑 sdd.config.json：项目名 + build/test 命令

py -3 scripts/sdd.py init --project my-app
py -3 scripts/sdd.py adapt --tools all          # 生成 AGENTS.md / CLAUDE.md 等纪律壳
# 按 templates 写 .sdd/00-requirements.md 与 .sdd/04-tasks.md

py -3 scripts/sdd.py gate run dor               # 需求门禁
py -3 scripts/sdd.py context                    # 生成上下文快照
py -3 scripts/sdd.py note --decision "..." --dead-end "..." --next "..."
py -3 scripts/sdd.py advance --owner <你>        # 门禁全过 + 交接已填 才推进
```

日常就三件事：`context` 重建现场 → `next --prompt` 拿动作包 → 做完跑 `gate`。

## 命令

| 命令 | 作用 |
|---|---|
| `init --project <name>` | 初始化 `.sdd/` |
| `status [--json]` | 阶段、门禁、失效证据、快照完整性 |
| `gate run <gate>` | 跑门禁（dor/design/tasks/build/test/review/verify/rtm/scope/context） |
| `guard` | 越界检测：git 实际改动 vs 任务卡白名单 |
| `advance --owner <u>` | 门禁全过 + 快照已填 才推进，否则 exit 1 |
| `rollback --to <stage> --reason <txt>` | 回退并记录原因 |
| `lock lock/unlock --owner <u>` | 团队串行控制 |
| `rtm verify` | 追溯闭合校验 |
| `context [check]` | 生成 / 校验上下文快照（两区） |
| `note --decision --dead-end --question --next` | 向快照 MANUAL 区追加（避免手改格式出错） |
| `next [--prompt]` | 输出下一步动作包（JSON / 提示词两版） |
| `handoff --to <角色>` | 生成交接检查点七段 |
| `adapt --tools all` | 生成各 AI 工具的纪律适配壳 |
| `drive.py --dry-run` | 只打印当前动作包（人工复制给任意 AI） |
| `drive.py --agent-cmd "claude -p"` | 脚本驱动 Agent 循环（流程推进权在脚本） |
| `drive.py --check-only` | CI 守卫：只验门禁 |

## 上下文工程

**核心命题**：上下文有限、易失、不可审计。所以关键信息不能放对话里，要放文件里，让任何 Agent 都能重建最小工作集。

- **四档压缩**：KEEP（措辞即约束，原样留）/ DECIDE（压成决策+理由）/ REF（只留路径）/ DROP（可重算，丢弃）。判据：**丢了它，下一个 Agent 会不会做错事？**
- **两区快照**：GENERATED（脚本重算，AI 改了也没用）+ MANUAL（只有人能提供的判断，刷新时原样保留）。
- **`--dead-end` 是硬字段**：已排除的死路是压缩时最易丢、代价最高的信息，不填就不许 `advance`。
- **实测体量**：1 需求 + 2 任务卡 → 快照约 1.05 KB（≈350–500 tokens）。

详见 `01-harness-design.md`。

## 跨工具接入

`AGENTS.md` 是唯一内容源，其余工具的约定文件都是引用壳，永不产生第二份会漂移的副本。

| 工具 | 生成的文件 |
|---|---|
| Codex（OpenAI） | `AGENTS.md`（原生） |
| Claude Code | `CLAUDE.md` |
| GitHub Copilot | `.github/copilot-instructions.md` |
| Cursor | `.cursor/rules/sdd.mdc`（alwaysApply） |
| Gemini CLI | `GEMINI.md` |
| Windsurf | `.windsurfrules` |
| WorkBuddy | 插件技能调 `sdd.py`，纪律以 `AGENTS.md` 为准 |
| 自研 Harness | 直接消费 `.sdd/next-action.json`（纯 JSON，无依赖） |

**为什么能通吃**：只假设工具能「读一个 md + 跑一条命令」。能力再弱降级到 `drive.py --dry-run` 人工粘贴也能跑。**流程确定性由脚本保证，不由工具能力保证。**

## 已实测（真实执行结果）

| 场景 | 预期 | 实测 |
|---|---|---|
| DoR 8 项齐全 | 通过 | `exit 0`，5 项检查全 PASS |
| DoR 未勾选 | 阻断 | `exit 1`，报「已勾 0/8」 |
| 上下文快照 MANUAL 未填 | 拒绝推进 | `exit 1`，列出未填段 |
| 补齐 note 后 | 推进 | `exit 0`，clarify → design |
| 门禁未过时 advance | 拒绝 | `exit 1`，报门禁未通过 |
| 通过门禁后改文件 | 门禁失效 | `exit 1`，报「产物已被修改」 |
| 越界改其他模块 | 阻断 | `exit 1`，精确报出 `src/other/hack.ts` |
| `next` 在 build 阶段 | 输出任务包 | 输出 FR-01-T1 的 JSON + 提示词两版 |
| `adapt --tools all` | 生成六份壳 | 6 个文件全部写入 |
| 需求无对应任务 | 阻断 | `exit 1`，报「孤儿需求」 |

## 里程碑

- **M0 内核（已完成）**：状态机 + 配置 + DoR/RTM 门禁 + Hash 锁定
- **M0.5 上下文与协作（已完成）**：上下文快照 + AAEP 动作包 + 交接协议 + 越界门禁 + 驱动器 + 跨工具适配
- M1：补齐 design/tasks/build/test/review/verify 六道门禁（`gate_test` 优先，红→绿是「假测试」的唯一硬解）
- M2：插件技能改为调用底座命令 + 团队锁/负责人
- M3：自举验证（用底座开发一个真实小项目）

## 与插件的关系

插件 `sdd-devkit` 负责「教 AI 怎么做 + 编排子 Agent」；本底座负责「**判定做没做到**」。
技能里的门禁步骤一律调用 `scripts/sdd.py gate run ...`，不得自判。
