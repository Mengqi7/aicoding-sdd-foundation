---
name: sdd-orchestrator
description: SDD（Spec-Driven Development）总控路由与人机协同导航技能。当用户提出新功能开发、存量改造、Bug修复，或需要查询/推进当前 SDD 阶段与任务卡微循环时使用。负责调用轻量级 sdd CLI 感知状态、按需渐进加载当前阶段专属 Skill，并在关键咽喉节点管理人工确认（Human Checkpoint）。
---

# `sdd-orchestrator` — SDD 总控路由与人机协同导航器

> **核心定位**：你是主 AI Agent 的“工程副驾驶导航仪”。你**不一次性把所有阶段的规则塞入上下文**，而是通过调用 `sdd` CLI 获取当前精确状态（`ActionPacket`），**只读取当前所处阶段对应的单一专家 Skill 和最小上下文切片**，并在关键节点请人类拍板。

---

## 一、 进场标准动作（Session Entry Protocol）

无论何时收到用户的开发请求或继续之前的任务，按以下顺序执行：

1. **检查工作区状态**：
   在终端运行：
   ```bash
   npx sdd next --json
   ```
   - 若报错 `SDD_NOT_INITIALIZED`：先运行 `npx sdd init` 初始化工作区。
   - 若报错 `NO_ACTIVE_CHANGE`（或用户明确提出了一个全新的需求）：运行 `npx sdd start "<需求简明标题>"` 开启新变更。
   - 若已有进行中的变更：读取 `sdd next --json` 返回的 `ActionPacket`。

2. **严格执行渐进式加载（Progressive Loading —— 防上下文爆炸铁律）**：
   查看 `ActionPacket` 中的两个核心数组：
   - `activeSkillPaths`：**立即且仅读取**该列表中指定的 `SKILL.md` 文件（例如在 `explore_clarify` 阶段只读 `sdd-explore` 和 `sdd-clarify`，绝不提前去读 `sdd-test` 或 `sdd-archive`）。
   - `requiredContextFiles`：**仅读取**该列表中列出的 `.sdd/` 上下文文件（如 `.sdd/project-context.md`、`context-digest.md` 及当前阶段直接依赖的上游产物）。

---

## 二、 三档弹性轨道调度原则（Adaptive Tracks）

根据需求复杂度，支持三档弹性路由（可在 `sdd start --track <fast|standard|epic>` 指定，或在 `Explore` 后切换）：

| 轨道档位 | 适用场景 | 阶段流转路径 |
| :--- | :--- | :--- |
| **`fast`（轻量快车道）** | 改 ≤ 3 个文件的单点 Bug 修复、简单配置或小功能微调 | `explore_clarify` ➔ *(人工确认 1 次，自动合成单卡 T01)* ➔ `implement (T01)` ➔ `verify` ➔ `archive` |
| **`standard`（标准功能流）** | 常规新功能、跨前后端接口开发、中等重构（2~8 张任务卡） | `explore_clarify` ➔ `design` ➔ `decompose` ➔ `implement (T01..Tn 微循环)` ➔ `verify` ➔ `archive` |
| **`epic`（长任务分期流）** | 大型模块从 0 到 1、跨子系统大改造（> 8 张任务卡） | 在 `decompose` 阶段先划分 **Phase 1..N 里程碑**，每次只细化并执行当前 Phase 的任务卡 |

- **弹性跳步与回退**：
  - 若用户明确指示跳过某阶段（如“纯后端脚本，跳过设计直接拆卡”），运行：
    `npx sdd advance --skip-to decompose --reason "用户指定跳过"`
  - 若在编码微循环（`implement`）中途发现原设计契约有漏洞需修改设计，运行：
    `npx sdd advance --back-to design --reason "发现接口契约需补充字段"`

---

## 三、 关键咽喉节点：《阶段决策确认卡》规范（Human Checkpoints）

当你在 `explore_clarify`、`design`、`decompose` 或 `verify` 阶段完成了当前阶段产物，运行 `npx sdd advance`（不带 `--approve`）时，CLI 会返回退出码 `2` 并将状态置为 `waiting_human_approval`。

此时**必须停下来等待人类确认**，严禁自行调用 `--approve` 往前狂奔！向用户展示精炼的 **《阶段决策确认卡》**（不要把几百行文档全文刷屏贴出来，控制在 15~25 行以内）：

```markdown
### 🛑 SDD 阶段确认门：`<当前阶段名称>` 已完成起草
- **产物文件**：`.sdd/changes/<changeId>/<产物文件名>`
- **核心结论摘要**：
  1. ...（用 3~5 条要点概括本阶段最关键的发现、设计选型或拆卡结果）
- **影响文件范围 / 风险提示**：
  - ...
- **请您确认**：
  - 回复 **“通过 / 继续”**：我将运行 `sdd advance --approve` 进入下一阶段；
  - 或直接提出您的修改意见，我将修订上述产物。
```

只有当用户明确表示同意后，才可运行 `npx sdd advance --approve` 进入下一阶段。

---

## 四、 跨会话抗失忆纪律（`sdd note` 实时记录）

在任何阶段（尤其是 `implement` 编码调试期间），只要发生以下两件事，**必须立即调用 `npx sdd note` 固化到 `context-digest.md`**：

1. **拍板了重要技术决定**：
   ```bash
   npx sdd note --decision "[D-x] 选用方案 A 而非方案 B，原因：..."
   ```
2. **踩坑发现了走不通的死路（Dead-end —— 最重要！）**：
   当你尝试了某个写法、某个库或某个接口发现报错/行不通并回滚后，**立即记录死路**，防止上下文压缩后你自己或下一个 Agent 重蹈覆辙：
   ```bash
   npx sdd note --dead-end "[X-x] 严禁使用 xxx 方式处理 yyy，实测会导致 zzz 问题"
   ```

---

## 五、 严禁触碰的红线（Anti-Patterns）

- ❌ **严禁手动直接编辑 `.sdd/changes/<id>/state.json`**：所有状态流转与任务卡同步必须且只能通过 `npx sdd start / check / advance` 完成。
- ❌ **严禁未经用户确认擅自运行 `sdd advance --approve`**：人工确认门是防止方向跑偏的最高护栏。
- ❌ **严禁在 `implement` 阶段一口气把所有任务卡混在一起写**：必须严格遵循 `sdd next` 当前激活的单张任务卡（`activeTask.id`），按 `code -> test -> review` 微循环逐卡推进。
