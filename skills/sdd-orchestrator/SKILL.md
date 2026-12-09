---
name: sdd-orchestrator
description: SDD（Spec-Driven Development）总控路由与人机协同导航技能。当用户提出新功能开发、存量改造、Bug修复，或需要查询/推进当前 SDD 阶段与任务卡微循环时使用。负责调用轻量级 sdd CLI 感知状态、按需渐进加载当前阶段规程，并在关键节点管理人工确认（Human Checkpoint）。
---

# `sdd-orchestrator` — SDD 总控路由与人机协同协议

## 一、 进场动作与渐进加载纪律（Session Entry）

1. **检查工作区与脏文件基线**：
   - 优先调用全局 `sdd next --json`（无全局命令时调 `node .sdd/bin/sdd.mjs next --json`，本地 Node 包工程亦可用 `npx sdd next --json`）。
   - 若返回 `SDD_NOT_INITIALIZED`：运行 `sdd init`（默认中文产物 `zh-CN`，英文传 `--lang en`）。
   - 若返回 `NO_ACTIVE_CHANGE` 或开启全新需求：在存量 Git 仓库中先看一眼 `git status --short`——若工作区已有用户未提交的脏改动，提醒用户知悉避免后续与任务卡范围混淆，再运行 `sdd start "<需求标题>"`。
2. **零重复渐进加载（Anti-Context-Explosion）**：
   - **内联规程直用**：当 `ActionPacket.activeSkillProtocol` 已内联输出当前阶段专家规程时，**直接遵循该规程，禁止再去磁盘二次 `read` `activeSkillPaths` 中的 `SKILL.md` 文件**（仅当未返回内联规程时按 `activeSkillPaths` 读取）。
   - **精确切片读取**：仅读取 `requiredContextFiles`；若返回了 `contextSelectors`（如 `02-design.md:1-18,65-120`），优先按行号选择器读取或运行 `sdd next --slice`，避免每张卡反复通读数万字设计全文。
   - **产物语言统一**：`artifactLanguage = zh-CN` 时，`01`–`05`、`tasks/T*.md` 与 `project-context.md` 必须使用**纯简体中文标题与正文**（仅保留文件名、`REQ-*`、`T*`、YAML 键名与命令原样）；`en` 则全英文，严禁中英标题混排。

---

## 二、 三档弹性轨道与调优路由（Adaptive Tracks）

| 轨道档位 | 适用场景与设计厚度 | 阶段流转路径 |
| :--- | :--- | :--- |
| **`fast`（快车道）** | 改 ≤ 3 个存量文件的 Bug 修复、配置微调或局部小改 | `explore_clarify` ➔ *(确认门 1 后自动合成单卡 T01，跳过设计/拆卡)* ➔ `implement (T01)` ➔ `verify` ➔ `archive` |
| **`standard`（标准流）** | 2 ~ 6 张任务卡的单期需求（产精炼增量设计 ≤ 120 行） | `explore_clarify` ➔ `design` ➔ `decompose` ➔ `implement (T01..Tn 微循环)` ➔ `verify` ➔ `archive` |
| **`epic`（分期流）** | > 6 张任务卡、从 0 到 1 新建工程或跨子系统重构 | 按 Phase 1..N 分期；每期独立走完 `decompose -> implement -> verify -> archive` 后经用户确认调 `sdd advance --next-phase` |

- **跳步与回退**：用户指定跳过某阶段用 `sdd advance --skip-to <stage> --reason "..."`；编码中途发现设计契约需调整用 `sdd advance --back-to design --reason "..."`。
- **跨窗口无损交接**：对话过长需清屏或切换宿主时，运行 `sdd handoff --note "..."` 生成紧凑接力胶囊。

---

## 三、 四个人工确认门与跨会话记忆铁律

1. **确认门停机铁律**：在 `explore_clarify`、`design`、`decompose`、`verify` 运行 `sdd advance` 返回退出码 `2`（`waiting_human_approval`）时，**必须立即向用户输出 15~25 行的《阶段决策确认卡》并结束当前回复回合等待确认**，严禁在同一轮对话中连续执行 `advance` 与 `advance --approve`！
2. **高信噪比记忆记录（`sdd note`）**：
   - 拍板跨卡架构/接口决定：`sdd note --decision "..."`（单卡局部微调 `writeScope` 写进 `--handoff`，不要污染 `--decision`）。
   - 踩坑排除了走不通的方案（`dead-end`）：**第一时间**运行 `sdd note --dead-end "[T_i] 严禁使用 xxx 处理 yyy，实测会导致 zzz"`。

---

## 四、 停机红线（Hard Stop Rules）
- ❌ 严禁手动编辑 `state.json` 或 `.snapshots.json`。
- ❌ 严禁跨卡抢跑编码或篡改前序已完成卡片锁定的文件（如确需联动修改，必须先声明纳入当前卡 `writeScope`）。
