# 一页纸方案：用「控制面 + 能力提供方」改造 AI Coding 工作流

> 给决策者/团队负责人的 5 分钟版本。完整论证见 [`02-ai-coding-standard-flow-and-fusion.md`](./02-ai-coding-standard-flow-and-fusion.md)，验证方案见 [`03-explore-plan.md`](./03-explore-plan.md)。

## 一句话

**不重造 OpenSpec，不重写 TDD；我们做控制面，把 OpenSpec / Superpowers / SDFlow 当作可替换的能力提供方，在关键节点按契约拉起。**

## 五个判断

1. **OpenSpec 的不可替代性 = 规格的长期记忆**（delta + archive + 30+ 工具）。我们只做导入/导出，不复制它的规格格式。
2. **Superpowers 的不可替代性 = 执行纪律**（TDD 铁律 + fresh 子代理 + 两轴审 + 新鲜证据）。我们在单卡微循环里接它，把 RED/GREEN 证据收进 receipt。
3. **SDFlow 的不可替代性 = 抗自欺**（三问 + decision memo + 多镜 + 验证锚）。只作为 Standard/Epic 的可选增强，Fast 轨道不启用。
4. **我们的护城河 = 控制面**：阶段状态、上下文切片、写域与快照、证据台账、门策略、多宿主适配。这五样不能丢。
5. **融合的关键是契约，不是安装**：一个阶段一个主写者；有界交接包（≤32KB）；返回「文件 + 摘要 + 证据」；失败要预声明降级。

## 架构（五行）

```text
宿主 Agent → SDD 控制面（阶段/切片/写域/证据/门/路由）
              ├─ 内置 skills（默认，保证无外部依赖也能跑）
              ├─ OpenSpec（S1/S2/S7，规格生命周期）
              ├─ Superpowers（S3/S4/S5，TDD + 独立评审）
              └─ SDFlow（S1/S5，可选：拷问 + 多镜审计）
```

## 默认路由（可配置覆盖）

| 阶段 | Fast | Standard | Epic |
| :--- | :--- | :--- | :--- |
| S1 澄清 | 内置 1 问 | SDFlow / Superpowers（可选） | SDFlow `/sdflow-spec` |
| S2 设计 | 内置简版 | 内置 + OpenSpec `design.md` | 内置 + SDFlow 设计审 |
| S3 拆解 | 单卡 | 内置 `sdd-task-decompose` | SDFlow tickets / Superpowers plan |
| S4 实现 | 内置 + TDD | Superpowers TDD + 内置写域 | Superpowers 子代理 + SDFlow 票据 |
| S5 评审 | 内置四维 | Superpowers review | SDFlow 多镜 code review |
| S6 验证 | 内置 sandbox | 内置 + OpenSpec verify | 内置 + CI + 净室 judge |
| S7 归档 | 内置 | 内置 + OpenSpec 导出 | 内置 + archive + retro |

## 改造优先级

| 优先级 | 事项 | 为什么现在做 |
| :--- | :--- | :--- |
| **P0（2 周）** | 能力注册表 + `sdd doctor`；路由配置；**OpenSpec 导入**；decision memo；**review 台账**；门策略 | 补「生态互操作」和「评审可追溯」两个最痛缺口 |
| **P1（1 月）** | 规格质量清单；多镜评审；TDD RED 证据强制；任务卡 v2；指标台账；交接包预算 | 把「质量」从靠人变成靠证据 |
| **P2（1 季）** | SDFlow bridge；跨仓 references；团队模式；插件市场打包 | 平台化，但不提前膨胀 |

## 4 周探索（先验证，再投入）

- **假设**：H1 结构化拷问提升 G1 通过率；H2 TDD 降低单卡返工；H3 OpenSpec 降低恢复成本；H4 多镜提升 Critical 发现；H5 收益集中在 Standard/Epic；H6 控制面影响大于工具选择。
- **设计**：3 类任务（Fast/Standard/Epic）× 4 个臂（基线 / +OpenSpec / +Superpowers / 组合），交叉设计，至少 3 次重复。
- **判定**：主指标改善且周期增幅 ≤15% → Go；只有单点收益 → Pivot；成本 >30% 且质量无改善 → Kill。
- **产出**：实验报告 + 路由默认值 + 改造优先级修订 + 一篇文章（无论正负）。

## 需要拍板的三件事

1. 是否认可「控制面 + 能力提供方」的定位（而不是继续把能力往 CLI 里堆）？
2. 是否同意先做 P0-3（OpenSpec 导入）与 P0-5（review 台账）？
3. 是否批准 4 周探索（人力：1 名主程 + 1 名观察者，任务 8–12 个）？

---

**边界**：文中的 `sdd bridge`、`sdd import openspec`、`sdd check --gate` 等是待开发能力；4 周探索尚未执行。所有结论以真实数据为准。
