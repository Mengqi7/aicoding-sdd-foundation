# SDD 交付底座 — 详细设计（v2 / M0 起点）

> 本文件是"需求理解确认书 + 架构设计"的合并稿。它先回答"我到底理解了什么"，再回答"怎么造"，最后回答"怎么证明造对了"。

---

## 0. 需求理解确认

### 0.1 一句话定义

你要的不是"给 AI 一套流程提示词"，而是一个**能强制约束 AI 交付质量的约束层（底座）**：任何项目套上它，AI 想跳步、想假测试、想交付未完成代码，都会被**可执行门禁**挡住。

### 0.2 失效链与防线（核心需求）

| # | 失效点 | 表现 | 根因 | 底座防线 |
|---|---|---|---|---|
| 1 | 需求漂移 | 做出来的不是要的 | 形容词未量化、假设未标注、边界未划 | G1 DoR 硬门禁 |
| 2 | 设计脱节 | 架构凭空画、不读现有代码 | 无现状快照、无影响面 | G2 设计硬门禁 |
| 3 | 开发跑偏 | 任务太大、边界不清 | 任务卡无四要素 | G3 拆解硬门禁 |
| 4 | 假测试 | 只测 happy path、断言太弱 | 测不出失败 | G5 红→绿 + 契约校验 |
| 5 | 烂尾交付 | 未完成项被藏、无真环境证据 | 缺证据链闭合 | G7 + G8 RTM 闭合 |

### 0.3 目标 / 非目标

**目标**
- 硬门禁：脚本 `exit 1` 真阻断，AI 无法伪装通过
- 证据链：需求↔任务↔代码↔测试四列闭合
- 项目无关：配置驱动，Node/Go/Python/前端都能套
- 团队可用：锁、负责人、评审分配
- 可移植：复制 `.sdd/` + `scripts/` 到任意项目即可用

**非目标（本期不做）**
- 不做可视化看板（后续可加）
- 不做云端多租户 SaaS
- 不替代 CI，而是与 CI 叠加（门禁脚本可被 CI 调用）

### 0.4 已确认决策

| 决策项 | 结论 |
|---|---|
| 门禁强度 | **硬门禁**（可执行脚本，exit 1 阻断） |
| 服务对象 | **团队共用**（锁 / 负责人 / 评审分配） |
| 技术栈 | **项目无关**（`sdd.config.json` 驱动命令） |
| 交付形态 | **项目模板 + 插件**（模板承载门禁，插件承载技能指导与编排） |

---

## 1. 架构总览

四层，各司其职，**下层不能绕过上层**：

```
┌─────────────────────────────────────────────┐
│ 编排层  子 Agent 角色 + orchestrator 技能    │  决定"谁来做"
├─────────────────────────────────────────────┤
│ 规范层  技能（SKILL.md）                     │  决定"怎么做"
├─────────────────────────────────────────────┤
│ 门禁层  可执行校验脚本（scripts/gates/*.py） │  决定"能不能过" ← 核心
├─────────────────────────────────────────────┤
│ 状态层  state.json + 证据库 + RTM            │  记录"做到哪、凭什么是"
└─────────────────────────────────────────────┘
```

**关键约束：AI 只能写规范层产物（文档/代码），不能写状态层。状态层由脚本唯一写入。**

---

## 2. 项目模板结构

```
sdd-foundation/
├── sdd.config.json              # 项目无关配置（每项目改这里）
├── scripts/
│   ├── sdd.py                   # 状态机 CLI（唯一入口）
│   ├── lib/
│   │   ├── common.py            # 退出码 / 输出 / 配置加载
│   │   ├── state.py             # state.json 读写 + 原子写 + 阶段序
│   │   └── rtm.py               # RTM 解析与孤儿检测
│   └── gates/
│       ├── gate_dor.py          # G1 需求准入
│       ├── gate_design.py       # G2 设计评审
│       ├── gate_tasks.py        # G3 任务拆解
│       ├── gate_build.py        # G4 构建
│       ├── gate_test.py         # G5 测试（红→绿）
│       ├── gate_review.py       # G6 审查
│       ├── gate_verify.py       # G7 真环境
│       └── gate_rtm.py          # G8 追溯闭合
├── templates/
│   ├── 00-requirements.md       # 需求模板（含 DoR 表）
│   ├── 01-design.md             # 设计模板（现状/影响面/契约/ADR）
│   ├── 04-tasks.md              # 任务模板（四要素卡）
│   └── task-card.md             # 单张任务卡模板
├── .sdd/                        # 运行时（提交到 git）
│   ├── state.json               # 唯一状态源（脚本写）
│   ├── gates/                   # 各门禁运行记录（含产物 hash）
│   ├── evidence/                # 证据文件（响应体/截图/日志）
│   └── handoff.md               # 交接检查点
└── README.md
```

---

## 3. 状态机与协议

### 3.1 阶段序

```
clarify → design → decompose → build → test → review → verify → archived
```

回退规则：
- `test` 失败 → `build`
- `review` 有 blocker → `build`
- `verify` 失败 → `test`
- 任一门禁失败 → 停留在当前阶段，**不允许 advance**

### 3.2 `state.json` schema

```json
{
  "schema_version": "2.0.0",
  "project": "example",
  "stage": "clarify",
  "status": "in_progress",
  "lock": { "owner": "mengqi", "at": "2026-12-06T22:50:00+08:00" },
  "gates": {
    "dor": { "passed": false, "at": null, "files": {}, "checks": [] }
  },
  "waves": [],
  "rtm": { "closed": false, "gaps": [] },
  "overrides": [],
  "updated_at": ""
}
```

### 3.3 `sdd.py` 命令集

| 命令 | 作用 | 退出码 |
|---|---|---|
| `sdd.py init --project <name>` | 初始化 `.sdd/` | 0 / 2 |
| `sdd.py status [--json]` | 显示阶段 + 门禁状态 | 0 |
| `sdd.py gate run <gate>` | 运行指定门禁脚本 | 透传 0/1 |
| `sdd.py advance` | **门禁全过才推进**，否则 exit 1 | 0 / 1 |
| `sdd.py rollback --to <stage> --reason <txt>` | 回退并记录原因 | 0 |
| `sdd.py lock --owner <user>` / `unlock` | 团队串行控制 | 0 / 1 |
| `sdd.py rtm verify` | 校验四列闭合 | 0 / 1 |

### 3.4 防伪机制（硬门禁的核心）

**产物 Hash 锁定**：门禁通过时，脚本对被校验文件算 SHA256 并写入 `gates/<gate>.json`。`advance` 时重新比对：

- 文件 hash 未变 → 门禁有效
- 文件 hash 变了 → **门禁失效，必须重跑**

这样杜绝"过了门禁再偷偷改文件"。

---

## 4. 八道硬门禁规格

| 门禁 | 脚本 | 输入 | 检查项 | 失败示例 |
|---|---|---|---|---|
| G1 DoR | `gate_dor.py` | `00-requirements.md` | 每需求有 ID + Given/When/Then + In/Out + 假设标注；8 项打勾 | 发现 `FR-03` 无验收标准 → exit 1 |
| G2 设计 | `gate_design.py` | `01-design.md` | 现状快照 / 影响面 / 契约 / ADR 四段齐全 | 缺"影响面"→ exit 1 |
| G3 拆解 | `gate_tasks.py` | `04-tasks.md` | 每卡四要素（入口/数据/断言/证据）+ 依赖无环 + 每需求有任务 | 任务无"运行入口"→ exit 1 |
| G4 构建 | `gate_build.py` | 代码 | 执行 `config.commands.build`，退出码=0 | 编译报错 → exit 1 |
| G5 测试 | `gate_test.py` | 测试 | 红→绿两态记录 + 契约校验 + 覆盖率≥阈值 | 只记录绿、无红 → exit 1 |
| G6 审查 | `gate_review.py` | `07-review/review.md` | 无 blocker + major 有计划 | 存在 blocker → exit 1 |
| G7 真环境 | `gate_verify.py` | `evidence/` | 冒烟响应体 + 截图文件真实存在 | 只有文字"已验证"→ exit 1 |
| G8 RTM | `gate_rtm.py` | 全部 | 四列闭合、无孤儿 | 有需求无测试 → exit 1 |

**统一输出格式**（机器可读）：
```json
{ "gate": "dor", "passed": false, "checks": [{"name": "需求验收标准", "ok": false, "detail": "FR-03 缺失"}] }
```

---

## 5. RTM 追溯矩阵

### 5.1 数据模型

| 需求 ID | 任务 ID | 代码文件 | 测试用例 | 证据文件 |
|---|---|---|---|---|
| FR-01 | FR-01-T1 | `src/auth/login.ts` | `auth.login.spec.ts` | `evidence/FR-01-login.json` |

### 5.2 生成与校验

- `sdd.py rtm build`：从 requirements/tasks/代码/测试扫描生成
- `sdd.py rtm verify`：四列任一为空 → exit 1，输出缺口清单

### 5.3 孤儿检测

- **孤儿需求**：需求无对应任务 → 阻断
- **孤儿任务**：任务无来源需求 → 阻断
- **孤儿代码**：改动文件无对应任务 → 警告（可能是顺手改，需说明）

---

## 6. 角色与子 Agent

### 6.1 角色矩阵

| 阶段 | 子 Agent 角色 | 职责 | 禁止 |
|---|---|---|---|
| clarify | 需求分析师 | 产出需求清单/验收/In-Out/假设 | 不碰技术方案 |
| design | 架构设计者 | 现状快照/影响面/契约/ADR | 不写业务代码 |
| decompose | 规格工程师 | 四件套 + 任务卡 + DAG | 不改需求语义 |
| build | 实现工程师 | 按卡实现 + 单测 + 证据 | 不越卡边界 |
| test | 测试工程师 | 五层测试 + 红绿记录 | 不放宽断言 |
| review | 审查者 | 清单化 + 分级 | 不直接改码 |
| verify | 发布把关人 | 真环境证据 + 归档 | 不拿沙箱冒充真环境 |

### 6.2 派发协议（四要素，缺一不派）

```
【目标】实现 FR-03 登录接口
【边界】只改 src/modules/auth/**，不动其他模块
【口径】验收见 .sdd/04-tasks.md#FR-03-T2
【产出】代码 + 单元测试 + 运行证据到 .sdd/evidence/FR-03/
```

### 6.3 团队协作

- `lock`：同一时刻只有一人可 `advance`，避免状态竞争
- `assignee`：任务卡带负责人，`status` 可查谁在做
- 评审分配：`review` 阶段指定 `reviewers`，支持 ≥1 人
- 通知（可选）：通过 agent-mail 推送阶段变更

---

## 7. 项目无关配置 `sdd.config.json`

```json
{
  "project": { "name": "example", "stack": "node" },
  "commands": {
    "build": "npm run build",
    "test_unit": "npm test",
    "test_integration": "npm run test:int",
    "lint": "npm run lint"
  },
  "thresholds": { "coverage": 0.8, "timeout_sec": 300 },
  "paths": {
    "requirements": ".sdd/00-requirements.md",
    "design": ".sdd/01-design.md",
    "tasks": ".sdd/04-tasks.md",
    "evidence": ".sdd/evidence"
  },
  "team": {
    "roles": ["po", "arch", "fe", "be", "qa", "ops"],
    "reviewers": ["mengqi"]
  }
}
```

---

## 8. 插件层（技能如何调用底座）

插件里的技能不再"自己判断门禁"，而是**调用底座命令**：

```bash
python scripts/sdd.py gate run dor    # 跑了才知道过不过
python scripts/sdd.py advance         # 门禁没过就 exit 1
```

技能只负责"教 AI 怎么产出合格产物"，**合格与否由脚本裁决**。

---

## 9. 建设路线

| 里程碑 | 内容 | 验收标准 |
|---|---|---|
| **M0 内核** | `sdd.py` 状态机 + `sdd.config.json` + `gate_dor` + `gate_rtm` | 能 init / 跑门禁 / advance 被真实阻断 |
| M1 完整门禁 | 补齐 G1–G8 + 四个模板 | 8 道门禁都能 exit 1 |
| M2 插件层 | 技能指向底座命令 + 团队锁/负责人 | 技能调用脚本而非自判 |
| M3 自举验证 | 用底座开发一个 demo 项目 | 三道红队测试通过 |

---

## 10. 底座自验收（红队测试）

证明底座有效，必须能挡住这三种作弊：

1. **漏需求**：故意不写 FR-05 的测试 → `gate_rtm` 必须 `exit 1`
2. **假测试**：只写 `assert True` → `gate_test` 必须拦截（无红态/无有效断言）
3. **过门禁后改文件**：`advance` 必须因 hash 变化拒绝

三条全过，才证明这是"硬底座"而不是"纸门禁"。

---

## 11. 风险与未决项

| 风险 | 影响 | 缓解 |
|---|---|---|
| 门禁脚本误判 | 阻塞正常开发 | 提供 `--override` + 记录到 `overrides`，需人工确认 |
| 团队锁粒度粗 | 并发效率低 | M2 改为按阶段/按任务锁 |
| 红→绿记录依赖人工 | AI 可能伪造 | 用脚本自动跑"改动前/后"两次并对比 |
| 覆盖率门槛过高 | 小型项目难达标 | 按 `config.thresholds` 每项目配置 |

---

## 12. 下一步

按 M0 开始落地：`sdd.config.json` + `scripts/sdd.py` + `scripts/lib/*` + `gate_dor.py` + `gate_rtm.py`，然后用一个最小样例跑通"init → gate → advance"。
