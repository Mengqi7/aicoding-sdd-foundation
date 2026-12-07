# SDD 交付底座（sdd-foundation）

给「用 AI 写代码」加一层轻量控制平面：以变更为单位组织有效事实、执行已批准验法，并据当前证据判定下一步与交付资格。

> **当前范围：v4.2 本地 CLI 自举。** 本仓库是首个开发案例；接入示例仅展示产物，不是外部项目实测。现有 `scripts/` 保持冻结。阶段状态、实测结果和未完成项见 [自举总览](.sdd/OVERVIEW.md)。
> 宿主负责代码生成、编辑和工具循环；本产品负责计划、范围、证据和放行规则。不会承诺本地不可伪造、任意工具不可绕过或上下文永不丢失。

## 先读哪份文档

| 文档 | 是什么 | 状态 |
|---|---|---|
| [自举总览](.sdd/OVERVIEW.md) | 本项目需求、设计、任务、实际进度与阶段证据 | 当前入口 |
| [模拟接入产物](examples/consumer-project/PRODUCT-SHAPE.md) | 其他项目接入后的固定目录，所有验证均为 `NOT_RUN` | 结构示意 |
| [`designs/sdd-foundation-harness-design-v4.2.md`](designs/sdd-foundation-harness-design-v4.2.md) | **唯一权威架构 v4.2**：首版范围、核心实体、状态/门禁、候选/证据、恢复、宿主与CI边界 | 本轮按本地范围实施 |
| [`designs/sdd-foundation-admission-v4.2.md`](designs/sdd-foundation-admission-v4.2.md) | 按能力分层准入；T1–T5是阶段范围映射，不作一次大任务派发 | 扩展验收路线 |
| [`designs/sdd-foundation-self-bootstrap.md`](designs/sdd-foundation-self-bootstrap.md) | 开发本项目的SB需求、B01–B08切片、问题/证据/修复闭环 | 当前交付以自举总览为准 |
| [`designs/sdd-foundation-harness-design-v4.md`](designs/sdd-foundation-harness-design-v4.md) | v4.1 历史设计，不再作为实现依据 | 被替代 |
| [`designs/sdd-foundation-harness-review-v1.md`](designs/sdd-foundation-harness-review-v1.md) | 历史诊断，部分前文结论已在其后文撤回，不作为当前能力证明 | 历史 |
| `designs/archive/` | v0–v3 历史稿，保留供审计 | 历史 |
| `scripts/`、`templates/`、`sdd.config.json` | Python 基线；仅保留正确行为参照，fail-open 等负例必须纠正，不能锁成黄金结果 | 冻结 |

## 定稿原则

1. 变更级计划与证据：意图 → 场景 → 任务 → 检查 → 当次结果 → 交付决定。
2. 唯一转换内核：CLI、驱动、hook共用资格检查；任务完成不等于阶段完成。
3. 验收义务与测试实现分离：允许受控补测，不允许降低必需场景或改弱执行链。
4. 同候选、同检查、同实际环境取证；新失败不能回捞旧绿，例外不能改写原结果。
5. 单原子控制发布点，同机锁与seq校验；未知进程未停止时不新派发。
6. 原始日志/锁/机器路径与可提交控制材料分区，保留原用户规则，适配可退出。
7. 明确建议、本地检查、宿主事件、受保护CI的不同边界；无实际验证不声明支持。

## 本地 CLI 开发与复跑

Windows PowerShell，使用 Node.js ≥22.16.0 和 Git。依赖已按锁文件安装时，可直接运行：

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
node dist\cli.js help --json
```

本地使用顺序：`init` → `plan` → `approve` → 每卡 `run` / `record` / `verify` → 末卡后再次 `verify` → `review` → `review --evidence <evidenceDigest>` → `archive` → `handoff`。`go` / `board` 只读。任务正常失败允许 `redo --task <id> --actor <本地角色>`，保留历史并要求新 `attempt`；若检查是否停止不明，不能重跑。`record` 使用已有 Git 候选，不替项目提交代码。完整复跑和限制见 [交接](.sdd/changes/self-development/deliverables/05-handoff.md)。

已归档但缺少交接文件时，可用 `handoff --write` 补导，不覆盖手工交接。此入口只适合信任的本地工作区和会等待子进程结束的已批准 Node 检查；不能提供进程树停止证明，也不是沙箱或远程鉴权系统。不接入外部真实项目、插件、其他 Agent 或受保护 CI。

## 历史 Python 基线说明

以下目录、命令与旧实测记录仅说明基线，不是 v4.2 使用指南；本轮未复跑旧实测。已知局限包括缺失六个阶段门禁、部分驱动/范围检查静默放行、RTM仅需求与任务、推进路径检查不一致、用户规则直接覆盖。不要将 `drive.py --check-only` 用作完整可信CI，不要在已有规则项目直接运行 `adapt --tools all`。

### 历史 Python 目录

```
sdd-foundation/
├── README.md                    # 本文件
├── sdd.config.json              # 每项目改这里
├── designs/
│   ├── sdd-foundation-harness-design-v4.2.md  # 当前唯一权威架构
│   ├── sdd-foundation-admission-v4.2.md       # 准入与首版计划（未执行）
│   ├── sdd-foundation-harness-design-v4.md    # v4.1 历史稿
│   ├── sdd-foundation-harness-review-v1.md    # 历史评估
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

### 历史 Python 命令示意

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

### 历史 Python 命令表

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

详见 [v4.1 历史设计](designs/sdd-foundation-harness-design-v4.md)；当前上下文规则以 v4.2 为准。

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

**历史适配机制**：基线提供引用壳和人工动作包，不证明所有宿主已加载规则或实际支持拦截。v4.2 的支持声明须通过版本化协议实验。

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

## 历史里程碑（不表示 v4.2 已完成）

- **基线 M0**：状态机 + 配置 + DoR/RTM 门禁 + 产物 Hash。
- **基线 M0.5**：两区快照 + AAEP 动作包 + 交接 + 范围检查 + 驱动器 + 适配壳。
- 基线后续规划为补齐门禁、插件接入与真实项目验证；当前路线已由 v4.2 准入计划取代。

## 插件边界

`sdd-devkit` 是历史文档中的插件接入设想，本轮未确认其安装、启用或执行。插件/Skills 可提供专业指导，只有实际接入并验证的 runner/hook/CI 才能承担对应执行职责；不将目录或提示词视为已验证强制流程。
