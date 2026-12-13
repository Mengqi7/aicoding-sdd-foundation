# AI Coding 工作流研究：两篇文章 + 两张信息图 + 一页纸方案

> 更系统、偏方案与决策的版本，见 [`docs/ai-coding/`](../ai-coding/README.md)：三份专业文档分别讲概念与工具、SDFlow 六阶段经验、我们的定位与改造方案。

本目录是一组可直接发布/分享的研究成果，回答三个问题：

1. **SDD、TDD 到底是什么？** OpenSpec、Superpowers、SDFlow 各自怎么用、解决什么问题、有什么坑、怎么选？
2. **一条标准的 AI Coding 流程应该长什么样？** 需求、设计、拆解、开发、评审、验证每个阶段该做什么、该卡什么门？
3. **我们自己的项目该怎么改？** 不重造 OpenSpec，怎么把三家的最强能力接到关键节点上，并用 4 周探索验证？

## 目录

| 文件 | 内容 | 适合谁 |
| :--- | :--- | :--- |
| [`01-sdd-tdd-and-three-toolchains.md`](./01-sdd-tdd-and-three-toolchains.md) | SDD / TDD 的方法论底座；OpenSpec、Superpowers、SDFlow 的机制、优缺点、对比表、决策树 | 想系统理解「为什么要这么用」的工程师、Tech Lead |
| [`02-ai-coding-standard-flow-and-fusion.md`](./02-ai-coding-standard-flow-and-fusion.md) | 三家在六个阶段的具体做法；7 阶段 × 3 轨道 × 4 道门标准流程；我们的差距与融合架构、P0/P1/P2 改造清单 | 要落地流程、做工具选型/架构决策的人 |
| [`03-explore-plan.md`](./03-explore-plan.md) | 4 周探索方案：假设 H1–H6、实验矩阵、指标、判定与 kill criteria | 要验证「组合是否真的有效」的团队 |
| [`04-fusion-one-pager.md`](./04-fusion-one-pager.md) | 一页纸决策版：五个判断、架构、默认路由、P0/P1/P2、需要拍板的三件事 | 团队负责人 / 评审会 |
| [`assets/poster-01-three-layers.png`](./assets/poster-01-three-layers.png) | 信息图：AI Coding 的三层控制面（SDD × TDD × 三个工具） | 文章配图 / 内部分享 |
| [`assets/poster-02-standard-flow.png`](./assets/poster-02-standard-flow.png) | 信息图：7 阶段 × 3 轨道 × 4 道门标准流程 | 文章配图 / 团队墙贴 |
| [`assets/poster-03-sdflow-spec.png`](./assets/poster-03-sdflow-spec.png) | 信息图：SDFlow 的规格方法（怎么问 / 怎么写 / 写成什么样） | 文章配图 / 规格评审培训 |

HTML 源文件在同目录 `assets/` 下，可直接改文案后用 Chrome 无头模式重新导出 PNG。

## 两篇文章的关系

- 第一篇回答 **「是什么、怎么选」**：先把 SDD/TDD 讲清楚，再把三个工具放回「契约层 / 执行层 / 质量层」三层栈里，给出对比与选型决策树；
- 第二篇回答 **「我们怎么改」**：把三家的机制拆到六个阶段，抽象出一条可裁剪的标准流程，再落到 `aicoding-sdd-foundation` 的短板、融合架构（控制面 + Skill Bridge）、改造清单与度量指标。

建议发布顺序：先发第一篇（建立认知），隔一周发第二篇（给出方案）。信息图可作为两篇的封面/配图，也可单独发。

## 发布建议

**第一篇标题备选：**

- 从「会写代码」到「写对代码」：SDD、TDD 与 OpenSpec / Superpowers / SDFlow 全景对比
- AI 写代码为什么总跑偏？因为你缺的不是提示词，是三层控制面
- SDD 和 TDD 到底怎么配合？看完 OpenSpec、Superpowers、SDFlow 就明白了

**第二篇标题备选：**

- 从「堆插件」到「编排能力」：一条 AI Coding 标准流程与我们的工作流改造方案
- 别再重造 OpenSpec 了：用「控制面 + 能力提供方」组合 AI Coding 工作流
- 7 个阶段、3 条轨道、4 道门：我们把 AI Coding 流程拆开重写了一遍

**摘要（第一篇）：**

> AI 写代码越来越快，但返工也越来越多。问题不在模型，而在「契约、执行、证据」三层控制。本文讲清 SDD 与 TDD 的分工，拆解 OpenSpec、Superpowers、SDFlow 的机制、优缺点与适用边界，并给出一张按任务规模选型的决策树。

**摘要（第二篇）：**

> 不要在三家工具之间二选一，也不要把它们重抄一遍。本文拆解三家在需求、设计、拆解、开发、评审、验证六个阶段的做法，给出一条 7 阶段 × 3 轨道 × 4 道门的标准流程，并提出「控制面 + Skill Bridge」的融合架构与 P0/P1/P2 改造清单。

**标签：** `AI Coding` `SDD` `TDD` `OpenSpec` `Superpowers` `SDFlow` `研发效能` `工程化`

## 事实基线

- OpenSpec：本地仓库 `E:\workspace\OpenSpec`，2.4.x（README / docs / skills 源码）
- Superpowers：本地仓库 `E:\workspace\superpowers`，v7.1.0（skills / docs / hooks）
- SDFlow：本地仓库 `E:\workspace\sdflow-skills`，14 个 skill（README / docs/workflow-map.md）
- 我们的项目：`aicoding-sdd-foundation` v4.0（README / designs/01–08）
- 参考文章：老刀《Spec 怎么写，AI 才不会跑偏？》<https://laodao-ai.com/posts/spec-still-off-track/>

## 边界与免责

- 文中的成本数据（如 Superpowers 单次约 13 美元）来自其公开仓库的成本记录，会随模型价格、任务规模变化；
- 三个工具都在快速迭代，skill 名称、命令、行为可能变化；落地前请以各自仓库的当前版本为准；
- 第二篇的 P0/P1/P2 是**方案建议**，不是已交付功能；`sdd bridge`、`sdd import openspec`、`sdd check --gate` 等属于待开发项；
- 4 周探索方案是**设计**，尚未执行；结论需要真实数据验证。
