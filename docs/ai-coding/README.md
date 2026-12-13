# AI Coding 专业文档集：概念、样本、方案
superpowersOpenSpec 不写代码还是只进行方案的探索， 1.写一篇文章详细讲一下什么是SDD  TDD ,详细介绍一下openspec 跟superpowers的用法，他们的作用以及存在的问题，他们各自都有什么特点以及区别 以及各自的优缺点等什么时候用openspec 什么时候用superpowers ,2sdflow-skills详细介绍一下 sdflow-skills [https://laodao-ai.com/posts/](https://laodao-ai.com/posts/)可以学习一下这个博主讲解的内容或者思路    通过这些比较官方的插件openspec supowers或者工作流sdflow-skills对于我们的项目能有什么启发，或者说对于我们的项目能有什么改善之处，最好能写一个比较标准的开发流程，比如在哪个阶段应该注意什么，能够找到一个比较标准的流程去针对AICoding 的各个阶段需要干什么事情，希望能写一份比比较标准的方案，然后就是我们的这个项目能有什么启发，其实我不是需要自己要开发一套openspec ,但是能够在比如需求阶段用openspec 的SDD,比如在卡覅阶段用上TDD, 并且做到流程的控制上下文档控制，现在看了很多文章 或者这种工作流其实我们的思路我觉得是ok的但是在这个项目的每个阶段但是还不如openspec superpowers ,那么我们能够仅仅去做控制或者组合这些插件各个的能力最大的强处目前需要你输出一个方案去改善我们的工作流，像这种Ai的插件这么多如何用好呢，如何解决AIcoding中的问题呢，写两篇文章第一是介绍 openspec superpowers 和 sdflow-skills中他们对AIcoding的理解或者是做法，比如 如何做需求  如何做设计  如何做开发如何任务拆解 如何code_review他们的特点是什么给讲清楚，写道能出一片文章发表可以分享的底部  2.第二接下来如何做，我们的工作流在哪里需要调整或者在哪里需要调整，如何深度的融合openspec superpowers 这种插件最好是在关键的节点能够直接拉起他们的skill的流程 或者说我们的项目接下来还要优化什么哪里做到好哪里做到不好，需要再次给一个explore的探索性的方案

本目录是三份 **专业文档**，对应三个层层递进的问题：

| 文档 | 回答的问题 | 读者 |
| :--- | :--- | :--- |
| [`01-sdd-tdd-and-openspec-superpowers.md`](./01-sdd-tdd-and-openspec-superpowers.md) | SDD、TDD 是什么？OpenSpec、Superpowers 各自怎么用、解决什么、有什么硬伤、能不能组合、什么时候用哪个？ | 工程师、Tech Lead、刚接触 AI Coding 工作流的人 |
| [`02-sdflow-six-stage-experience.md`](./02-sdflow-six-stage-experience.md) | SDFlow 在需求、设计、拆解、开发、评审、验证这六件事上具体怎么做？三家分别怎么做？哪些经验能偷，哪些不能照抄？ | 要设计/优化团队工作流的人 |
| [`03-our-positioning-and-workflow-redesign.md`](./03-our-positioning-and-workflow-redesign.md) | 我们的项目应该怎么定位？工作流怎么改？未来 2 周/1 个月/1 个季度分别做什么，怎么验收？ | 团队负责人、架构决策者、本项目贡献者 |

## 三份文档的关系

```text
01 概念与工具      →  02 样本与经验      →  03 我们的定位与方案
SDD / TDD 是什么      SDFlow 六阶段怎么做      控制面 + 能力提供方
OpenSpec / Superpowers 怎么用   三家对比          7 阶段 × 3 轨道 × 4 门
能不能组合            哪些能偷、哪些不能        P0 / P1 / P2 + 度量 + 探索
```

- **01 是“看懂”**：把概念、工具、边界讲清楚，不做方案；
- **02 是“看透”**：用一个真实项目（SDFlow）拆六阶段，提炼可迁移的工程经验；
- **03 是“看我们”**：把前两份的结论落到本仓库的定位、架构、路线图与验收标准。

## 建议阅读顺序

1. 先读 01 的 §0–§4（问题、四概念、SDD、TDD），建立共同语言；
2. 再读 02 的 §2–§8（六阶段），看一个成熟样本怎么做；
3. 最后读 03 的 §2–§6（定位、工作流、架构、路线图），进入决策。

如果时间有限，只读 03 的 §0（结论先行）、§2（定位）、§6（路线图）和 §10（待拍板事项）。

## 与 `docs/articles/` 的区别

`docs/articles/` 下是**对外发布版**（两篇长文 + 三张信息图 + 一页纸），偏叙事与传播；本目录是**专业文档版**，偏定义、判据、流程与方案。两者事实基线一致，但本目录更强调“怎么做、怎么验收、边界在哪”。

## 事实基线

- OpenSpec：本地仓库 `E:\workspace\OpenSpec`，2.4.x（`README.md`、`docs/`、`skills/`）
- Superpowers：本地仓库 `E:\workspace\superpowers`，v7.1.0（`skills/`、`docs/`、`hooks/`）
- SDFlow：本地仓库 `E:\workspace\sdflow-skills`，14 个 skill（`README.md`、`docs/workflow-map.md`）
- 我们的项目：`aicoding-sdd-foundation` v4.0（`README.md`、`designs/01–08`、CLI `--help`）
- 作者实测数据（SDFlow 成本、召回率等）来自 <https://laodao-ai.com/posts/>，会随模型、任务、配置变化

## 边界

- 文中标注“待开发/建议”的能力，是设计提案，不是已交付功能；
- 三家的 skill 名、命令、行为会随版本变化，落地前以各自仓库当前版本为准；
- 4 周探索方案尚未执行，结论需要真实数据验证；
- 本文档集不构成对任何工具的“官方评价”，只是基于公开源码与文档的工程分析。
