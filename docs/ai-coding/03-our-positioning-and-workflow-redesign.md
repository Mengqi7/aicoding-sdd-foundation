# 我们的定位与工作流改造：从 SDD 插件到 AI Coding 控制面

> **文档定位**：这是一份面向团队决策的改造方案，不是功能介绍。它回答四个问题：
>
> 1. 我们到底在解决什么问题，和 OpenSpec / Superpowers / SDFlow 是什么关系？
> 2. 我们的定位应该是什么，做什么、不做什么？
> 3. 目标工作流长什么样，每个阶段谁做什么、卡什么门？
> 4. 未来 2 周、1 个月、1 个季度分别改什么，怎么验收？
>
> 事实基线：本仓库 `aicoding-sdd-foundation` v4.0（README、`designs/01–08`、`skills/`、`src/`、CLI `--help`）。文中标为“待开发”的能力是设计建议，不是已交付功能。

---

## 0. 结论先行

1. **我们不应该做“更好的 OpenSpec”，也不应该做“中文版 Superpowers”。** 规格格式已经有人做到足够好，执行方法也已经有人做到足够硬；我们再做一遍，只会得到两套不兼容的账本。
2. **我们的定位是 AI Coding 的控制面（Control Plane）**：不取代宿主 Agent，不重造规格格式，不发明执行方法；负责阶段、上下文、边界、证据、门，把最强的外部能力在正确的节点接进来。
3. **我们的护城河是五样东西**：单卡微循环、写域与快照、沙箱无损回滚、死路记忆、证据与门。这五样不能丢，也不应该被“接生态”冲淡。
4. **当前最短的板不是“能力少”，而是“质量层弱 + 生态互操作弱 + 度量缺失”。** 所以 P0 不是继续加命令，而是补 OpenSpec 导入、review 台账、决策纪要与门策略。
5. **先验证再投入**：用 4 周、3 类任务、4 个实验臂，验证“组合是否真的优于单工具 + 自研”；没有数据，不加重型集成。

---

## 1. 重新回答：我们到底在解决什么问题

### 1.1 三类真实痛点

把用户的原话翻译成工程问题，其实是三类：

**第一类：需求跑偏。**

AI 拿到一句“加个导出”，会自动补全假设：导出全部还是筛选结果？CSV 还是 Excel？同步还是异步？权限怎么算？这些假设没有被写下来，也没有被确认。代码写完，你发现它做的是“另一个需求”。

**第二类：执行失控。**

AI 一次改几十个文件，测试全绿，但说不清哪条需求做到了、哪些测试是后补的。长任务做到第三个小时，上下文被压缩，前面的决策、试错、被否决的方案全部丢失，开始重走死路、顺手改无关文件。

**第三类：验证失真。**

单测是绿的，但断言是空的；接口是通的，但 mock 把被测对象本身也 mock 了；“本地验证通过”是真的，但验的是上一个版本的进程。模型说“完成了”，你追问一句“你跑了吗”，它说“我确信应该没问题”。

### 1.2 现有工具的空位

三家各解决了一部分：

- **OpenSpec** 解决了“需求与规格的长期记忆”，但不解决“执行纪律”和“验证证据”；
- **Superpowers** 解决了“单会话执行纪律”，但不解决“规格生命周期”和“跨会话归档”；
- **SDFlow** 把两者串起来，并补上质量门与审计，但重、贵、安装复杂，且强绑定 OpenSpec / Claude Code / Codex。

它们之间的空位是：**没有一个轻量的、跨宿主的、以“控制”而不是“能力”为核心的层。**

这个层要管的是：

- 现在在哪个阶段？
- 这一步该读哪几个文件、不该读什么？
- 谁能改哪些文件？
- 什么证据才算这一步完成？
- 下一步该拉起哪个能力？
- 出了问题怎么回滚、怎么降级？

这就是“控制面”。

### 1.3 为什么不是“更好的 OpenSpec”

因为规格格式的竞争已经结束了：

- OpenSpec 有 30+ 工具适配、成熟的 delta/archive 语义、活跃的生态；
- 我们再定义一套 `.sdd/specs` 格式，用户就要在两套账之间二选一；
- 两套账的同步成本，会吃掉我们所有“轻量”的优势。

正确的做法是：**兼容它的产物，而不是复制它的格式。** 我们能读 `openspec/changes/**`，能导出 `openspec/changes/**`，就够了；主规格库仍然归 OpenSpec。

---

## 2. 定位：AI Coding 控制面

### 2.1 一句话定义

> **我们不是“更聪明的 AI”，也不是“更全的规格工具”；我们是 AI Coding 的控制面：在不取代宿主 Agent、不重造规格格式的前提下，负责阶段、上下文、边界、证据与门，把最强的外部能力在正确的节点接进来。**

三个关键词：

- **控制面（Control Plane）**：管“怎么流转、看什么、改哪里、凭什么算完成”，不管“具体怎么写”；
- **能力提供方（Capability Provider）**：OpenSpec、Superpowers、SDFlow、内置 skills 都是可替换的能力；
- **契约（Contract）**：能力之间通过产物、证据、写权、降级路径连接，而不是靠“装在一起”。

**对外一句话**：

> 给 AI Coding 加一层“工程导航 + 质量护栏”：不换工具、不重造规格，让 OpenSpec / Superpowers 在你的项目里各就各位。

**对内一句话**：

> 控制面 + 能力提供方；五件护城河（单卡微循环、写域快照、沙箱回滚、死路记忆、证据与门）；三期路线图。

**定位三角**：

| 维度 | 我们的选择 | 不是什么 |
| :--- | :--- | :--- |
| **用户** | 1–10 人团队、存量项目、多宿主、需求变更频繁 | 不是只服务个人 Demo，也不是服务超大型合规组织 |
| **场景** | 从需求到归档的“流程控制 + 证据留存” | 不是“帮你写更多代码”的生成器 |
| **差异** | 控制面、轻量、兼容、可降级 | 不是“更好的 OpenSpec”，也不是“中文版 Superpowers” |

### 2.2 与三家的关系

| 工具 | 它是什么 | 我们怎么用它 | 我们不做什么 |
| :--- | :--- | :--- | :--- |
| **OpenSpec** | 规格账本（spec-anchored） | 规格层：导入/导出、读 delta、复用 archive 语义 | 不重定义规格格式，不做第二套 delta |
| **Superpowers** | 过程纪律层 | 执行层：在 S4 接 TDD/子代理，在 S5 接独立评审 | 不重写它的 TDD/子代理，不强制所有任务走它 |
| **SDFlow** | 编排 + 闸门 + 审计 | 质量层：Epic 轨道可选接拷问、多镜、验证锚点 | 不复制它的 14 个 skill，不默认启用重流程 |
| **我们** | 控制面 | 阶段、切片、写域、证据、门、多宿主 | 不与宿主争控制权，不做重型状态机 |

### 2.3 产品边界：做什么、不做什么

**做：**

- 阶段状态与产物图：现在在哪、下一步读什么、还缺什么；
- 上下文切片：只给当前任务需要的文件与章节；
- 写域与快照：谁能改哪些文件，越界预警，单卡无损回滚；
- 证据台账：receipt、findings、verify anchor、handoff；
- 门策略：advisory / hard / human 三档，可按轨道配置；
- 多宿主适配：Claude Code、Codex、Cursor、Copilot 等；
- 能力路由：按阶段、轨道、可用性选择内置或外部能力；
- 轻量归档：四向增量合并、归档摘要、死路沉淀。

**不做：**

- 不定义新的规格格式（兼容 OpenSpec）；
- 不重写 TDD/子代理/多镜评审（接能力）；
- 不做 CAS 文件锁、复杂状态机、进程树监控；
- 不做零 AST 的多语言调用图（误报高、负收益）；
- 不把“装了多少插件”当卖点；
- 不追求“所有任务一套流程”，坚持分轨。

### 2.4 目标用户与非目标

**目标用户：**

- 1–10 人的研发团队，或独立开发者；
- 使用 Claude Code / Codex / Cursor / Copilot 等至少一个宿主；
- 以存量项目为主，需求变更频繁，交付需要可追溯；
- 已经有基本的 Git / 测试 / PR 习惯；
- 愿意为“少返工”付出一点流程成本，但不想上重型平台。

**非目标：**

- 纯 Vibe Coding、一次性脚本、临时原型；
- 需要合规级签名、审计链、强门禁的超大型组织（那需要自建平台）；
- 不愿意读规格、不愿意写测试的团队；
- 希望“装一个插件就自动变好”的用户。

### 2.5 适配原则：没有普遍最优，只有约束下的最优

AI Coding 没有“标准答案”，因为每个团队的约束不同：团队规模、存量代码、宿主工具、合规要求、预算、人的耐心。同一套流程，在一个 3 人小组是“刚刚好”，在一个 30 人团队可能是“形式主义”。

三种典型配置：

| 团队画像 | 推荐配置 | 不建议 |
| :--- | :--- | :--- |
| **个人 / 3 人以下** | Fast 轨道 + TDD + 一次 review；需要记忆时补 OpenSpec | 上多镜评审、全量 gate、复杂台账 |
| **5–15 人 / 存量项目** | Standard 轨道 + OpenSpec 规格 + Superpowers TDD/独立评审 + 轻量证据台账 | 两套规格双写、每个任务都多镜 |
| **多仓 / 多团队 / 强审计** | Epic 轨道 + 控制面 + OpenSpec stores/references + SDFlow 式多重门 + CI 证据链 | 只靠单工具、只靠人盯 |

我们的产品应该**默认服务第二种**，同时让第一种觉得“不重”、第三种觉得“能扩展”。这就是分轨、可配置门策略、能力可插拔的原因。

---

## 3. 现状盘点：我们有什么、缺什么

### 3.1 已经有的资产

按 v4.0 的仓库与 CLI，我们已经有：

1. **双引擎结构**：轻量 Harness（CLI + `.sdd/` 状态/切片/写域/回执）+ 11 个阶段 skill；
2. **三档轨道**：Fast / Standard / Epic，避免“小改也走八阶段”；
3. **单卡微循环**：任务卡带 `writeScope` / `verifyCmd` / `dependsOn`，`sdd done` 做实测、反假测、越界检查、回执签发、快照锁卡；
4. **沙箱与回滚**：基于 `git hash-object -w` 保存卡前脏文件，`sdd revert-card` 字节级无损回滚；
5. **抗失忆**：`context-digest.md` 的 Decisions / Dead-ends / Handoff，`sdd note --dead-end` 零参数作用域打标，`sdd handoff` 胶囊，设计文档切片器；
6. **验证与审计**：反假测扫描、`sdd check --packet` 净室包 + `sdd-judge` 独立盲审、`sdd check --ci` 基于 merge-base diff 的 CI 门禁；
7. **工程化与多宿主**：内容指纹升级、保留用户手改、文档/技能/CLI 声明自检、21+ 工具适配；dogfood 过 14 张卡、41 项验证。

这些资产里，**单卡微循环、写域与快照、沙箱回滚、死路记忆、证据与门**是真正的护城河。它们不是“提示词”，是确定性机制。

### 3.2 结构性短板

但把三家放到旁边，差距也很清楚。

| # | 短板 | 现状 | 后果 | 可借谁 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **规格质量层弱** | `sdd-clarify` 最多 3–5 个追问；没有 decision memo、没有 checklist 体系、没有领域/图表规则 | 规格可能“完整但不对”；关键假设没被逼问出来 | SDFlow 的三问 + 纪要 + 清单；Superpowers 的 brainstorming 节奏 |
| 2 | **设计评审单点** | 设计门靠人读 `02-design.md`；没有独立多镜、没有对抗审、没有跨模型第二意见 | 设计缺陷后移到编码/联调才暴露 | SDFlow 的 `/sdflow-spec-review` |
| 3 | **拆解偏文件、缺垂直切片判据** | 1–4 文件 + `verifyCmd` 是硬标尺，但以文件为中心；任务卡没有 interface/expected 字段；没有 `Blocked-by` frontier | 容易按技术分层切；并行度低 | Superpowers 的 writing-plans；SDFlow 的 tracer-bullet + 预算脚本 |
| 4 | **Review 以单会话自审为主** | `sdd-code-review` 是四维表 + `sdd check`，由主 Agent 自己执行；最终 verify 有 `sdd-judge` 净室盲审，但两者之间缺少 findings 台账与处置闭环 | 自审放水；Critical 被忽略；评审不可追溯 | Superpowers 的独立 reviewer + 两轴审；SDFlow 的多镜 + 引文三查 + 评审页 |
| 5 | **上下文协议不完整** | 有 digest / slicer / handoff，但没有 decision hash、没有模型档位、没有明确的 `/clear` 时机 | 长任务仍可能失忆；关键决策可能被压缩掉 | SDFlow 的 memo + hash + 模型档位；Superpowers 的 fresh subagent |
| 6 | **生态互操作弱** | 没有 OpenSpec 导入/导出；不能把外部 skill 当作能力提供方拉起；用户已有的 `openspec/` 资产无法复用 | 生态孤岛；用户要在两套规格之间二选一 | OpenSpec 的 artifact 契约；Superpowers/SDFlow 的 skill 形态 |
| 7 | **门禁强度不一致、缺度量** | `sdd done` 对越界/假测有硬拦截，但设计门/验证门偏 advisory；没有阶段指标、没有 retro | “通过”的含义不稳定；无法证明流程改善有效 | SDFlow 的 gate 台账 + retro；我们自己的 `check --ci` |

还有一个产品化层面的问题：**安装、升级、文档的复杂度仍然偏高**。多落点安装、schema 版本门、Windows 复制模式、21+ 工具适配——这些是能力，也是认知负担。好在我们已经有 `docs-and-skills-claims` 这类治理测试，方向是对的。

### 3.3 一个判断：能力不弱，缺的是“质量层 + 互操作 + 度量”

我们不需要再证明“单卡微循环有用”——dogfood 已经证明了。现在缺的是：

- **上游**：怎么把规格问对、审对（质量层）；
- **中游**：怎么让评审独立、可追溯（独立评审 + findings 台账）；
- **下游**：怎么证明“改完了”（指标 + retro）；
- **外围**：怎么和 OpenSpec / Superpowers / SDFlow 互操作，而不是另起炉灶。

这四件事，正好对应 P0/P1/P2。

---

## 4. 目标工作流：7 阶段 × 3 轨道 × 4 道门

### 4.1 总览

```mermaid
flowchart LR
  S0["S0 受理与分轨"] --> S1["S1 探索与澄清<br/>G1 需求门"]
  S1 --> S2["S2 设计与契约<br/>G2 设计门"]
  S2 --> S3["S3 拆解与排期<br/>G3 拆解门"]
  S3 --> S4["S4 单卡实现<br/>机器门"]
  S4 --> S5["S5 评审<br/>机器门"]
  S5 --> S6["S6 验证与交付<br/>G4 交付门"]
  S6 --> S7["S7 归档与复盘"]
```

三条轨道：

| 轨道 | 适用 | 走哪些阶段 | 门 | 典型耗时 |
| :--- | :--- | :--- | :--- | :--- |
| **Fast** | ≤3 文件、验证路径短、无契约变更 | S0 → S1（简化）→ S3（单卡）→ S4 → S6（轻量） | 合并为 1 次开工确认 | 0.5–1 天 |
| **Standard** | 2–6 卡、跨前后端、中等重构 | S0 → S1 → S2 → S3 → S4 → S5 → S6 → S7 | G1/G2/G3/G4 | 3–10 天 |
| **Epic** | >6 卡、跨模块、多期 | S0 → S1 → S2（高层）→ 分期 → 每期滚动 Standard | 全局 G2 + 每期 G3/G4 | 2 周–数月 |

### 4.2 每个阶段做什么

| 阶段 | 做什么 | 产物 | 门 | 外部能力（可选） |
| :--- | :--- | :--- | :--- | :--- |
| **S0 受理与分轨** | 一句话写清目标态；粗扫影响面；给轨道建议 | 轨道建议 + 影响面 | 无 | 无 |
| **S1 探索与澄清** | 两跳调用链、可复用资产；分“事实/推荐/待拍板”；一次一问；写 Given/When/Then；落 decision memo | `01-explore-and-req.md` + `decision-memo.md` | **G1** | Superpowers brainstorming；SDFlow `/sdflow-spec`（Epic） |
| **S2 设计与契约** | 接口字段/错误码/数据迁移/UI 五态/non-goals；跨团队接口要 owner 签字 | `02-design.md`（§1 全局红线） | **G2** | OpenSpec `design.md`；SDFlow 设计审（可选） |
| **S3 拆解与排期** | 1–4 文件/卡；写域、验收命令、必测场景；垂直切片；`Blocked-by` 无环 | `03-tasks.md` + `tasks/T*.md` | **G3** | Superpowers writing-plans；SDFlow tickets（Epic） |
| **S4 单卡实现** | RED → GREEN → REFACTOR → scope check → receipt；只读当前卡 + 契约切片 + digest | 代码 + 测试 + 回执 | 机器门 | Superpowers TDD / 子代理 |
| **S5 评审** | 卡级双轴（Spec + Standards）+ 分支级五维；findings 有锚；Critical 清零 | review 报告 + 处置记录 | 机器门 | Superpowers review；SDFlow code review（Epic） |
| **S6 验证与交付** | 真实进程/服务/浏览器 E2E；CI 基于 merge-base diff；未验证项显式列出 | `04-verify-report.md` + CI | **G4** | OpenSpec verify；`sdd-judge` 盲审 |
| **S7 归档与复盘** | 规格增量合并；ADR/issues/project-context 更新；记录周期、返工、成本 | `05-summary.md` + specs 合并 + 指标 | 无 | OpenSpec archive/export；retro |

### 4.3 四道门与机器门

| 门 | 谁把关 | 看什么 | 不通过怎么办 |
| :--- | :--- | :--- | :--- |
| **G1 需求门** | 人 | 目标、边界、验收场景、轨道 | 回到 S1，补问/补场景 |
| **G2 设计门** | 人（+ 接口 owner） | 契约、数据、UI 状态、non-goals、风险 | 回到 S2，改设计或降范围 |
| **G3 拆解门** | 人 | 粒度、依赖、写域、验收命令、垂直切片 | 回到 S3，重拆 |
| **G4 交付门** | 人 + CI | 端到端证据、未验证项、回归 | 回到 S4/S5，补实现/补测试 |

机器门不替代人门，它的作用是**让人门只看真正需要判断的东西**：

- **写域门**：`git diff` 超出 `writeScope` → 阻断或要求说明；
- **测试门**：`verifyCmd` 失败、`.skip/.only`、空断言、全 Mock → 阻断；
- **证据门**：receipt 缺失/哈希不符/命令未真跑 → 阻断；
- **评审门**：Critical finding 未清零 → 阻断；
- **归档门**：规格未合并、总结缺失 → 警告或阻断（按团队策略）。

### 4.4 上下文协议：每个阶段只读该读的

| 阶段 | 必须读 | 禁止读 | 上下文预算 |
| :--- | :--- | :--- | :--- |
| S1 | 目标态、两跳调用链、相关 specs/ADR | 全仓、历史对话全文 | ≤30% 窗口 |
| S2 | `01` 定稿、`decision-memo`、存量架构 | 实现细节、测试代码 | ≤40% |
| S3 | `02` 定稿、`01` 场景 | 全部源码 | ≤30% |
| S4 | 当前卡、`02` 切片、digest、相关测试 | 其他卡、完整设计、整段对话 | ≤50% |
| S5 | diff、卡、契约、测试、receipt | 实现过程辩解 | ≤40% |
| S6 | 验收场景、启动命令、环境说明 | 实现细节 | ≤30% |

三条纪律：

1. **阶段边界才清窗**：`/clear` 只用在 S1→S2、S2→S3 这类边界；阶段内部用 `/compact`；
2. **用文件交接，不用对话交接**：上游产物落盘，下游只读定稿 + 切片；
3. **digest 是承重墙**：只放决策、死路、交接，不放过程。

模型分档：

- **strong**：规格、设计评审、对抗裁决、verify；
- **mid**：领域镜、实现、archive；
- **light**：接地镜、历史镜、commit message。

铁律：**带门禁、无人逐条复核的步骤，不许降档。**

### 4.5 证据协议：没有新鲜证据，不许说完成

统一一条规则：

> **任何“完成/通过/已验证”的声明，必须附一条本次执行产生的证据：命令原文、退出码、关键输出或哈希。**

最小格式：

```text
[evidence] <阶段> | <命令> | exit=<code> | cases=<n> | sha=<hash> | <关键输出一行>
```

这条规则的价值不在于“形式”，而在于它把“模型的自述”降级为“待验证的主张”。

---

## 5. 目标架构：控制面 + 能力提供方

### 5.1 能力取舍：保留、借、建、砍

| 决策 | 内容 | 理由 |
| :--- | :--- | :--- |
| **保留并强化** | 单卡微循环、写域/快照、沙箱回滚、死路记忆、证据台账、多宿主 | 这是确定性机制，是护城河 |
| **借** | OpenSpec 的 artifact 生命周期、Superpowers 的 TDD/子代理/独立评审、SDFlow 的三问/纪要/多镜/锚点 | 别人已经做到足够好，重复造不如接 |
| **自建** | 能力注册表、decision memo、规格质量清单、findings 台账、指标/retro、门策略 | 这些是“控制面”独有的，没人替我们做 |
| **砍/避免** | 新规格格式、CAS 锁、复杂状态机、零 AST 调用图、顶层命令爆炸、双写 | 违反轻量原则，或已被证明负收益 |

### 5.2 分层架构

```text
┌──────────────────────────────────────────────────────────────┐
│  宿主 Agent（Claude Code / Codex / Cursor / Copilot / ...）   │
│  只做两件事：执行当前指令；在门口等人拍板                        │
└───────────────┬──────────────────────────────────────────────┘
                │ /sdd-propose /sdd-apply /sdd-verify ...
                ▼
┌──────────────────────────────────────────────────────────────┐
│  SDD 控制面（sdd CLI + sdd-orchestrator skill）               │
│  · 阶段状态与产物图（现在在哪、下一步读什么）                   │
│  · 上下文切片（只给当前卡 + 契约切片 + digest）                 │
│  · 写域与快照（谁能改哪些文件）                                 │
│  · 证据台账（receipt / findings / verify anchors）             │
│  · 门策略（advisory / hard / human）                           │
│  · 能力路由（Capability Router）                               │
└───────┬──────────────────┬──────────────────┬────────────────┘
        │                  │                  │
        ▼                  ▼                  ▼
┌───────────────┐  ┌───────────────┐  ┌───────────────┐
│ 内置 Skills    │  │ OpenSpec      │  │ Superpowers   │
│ explore/clarify│  │ 规格生命周期   │  │ TDD/子代理/审  │
│ design/decompose│ │ delta/archive │  │ 证据门        │
│ implement/test │  │ 30+ 宿主      │  │ 15 宿主       │
│ review/verify  │  └───────────────┘  └───────────────┘
│ archive        │           │                  │
└───────────────┘           ▼                  ▼
                    ┌───────────────┐  ┌───────────────┐
                    │ SDFlow（可选） │  │ 其他未来的     │
                    │ 拷问/多镜/审计 │  │ 能力提供方     │
                    └───────────────┘  └───────────────┘
```

五个核心模块：

| 模块 | 职责 | 现状 |
| :--- | :--- | :--- |
| **Stage Engine** | 阶段状态、产物图、下一步指令、门策略 | 已有（`state.json` / `navigator` / `instructions`），需补 bridge 路由 |
| **Context Slicer** | 按需切片、digest、handoff、预算守卫 | 已有（`slicer` / `digest` / `handoff`），需补 decision hash 与模型档位 |
| **Scope & Sandbox** | 写域、快照、越界检查、无损回滚 | 已有（`writeScope` / `snapshots` / `sandbox` / `revert-card`） |
| **Evidence Ledger** | receipt、findings、verify anchor、CI 门禁 | 部分（receipt / `check --packet` / `check --ci`），需补 findings 台账 |
| **Capability Router** | 能力注册、检测、路由、降级 | **待建**（P0 重点） |

### 5.3 Skill Bridge：把外部能力变成可调用的提供方

不要为每个工具写一套硬编码逻辑。定义一个轻量的 **Skill Bridge 契约**：每个外部能力有一份 manifest，声明它在哪个阶段、需要什么输入、产出什么、怎么验证、失败怎么降级。

```yaml
# .sdd/bridges/superpowers.tdd.yaml（示意）
id: superpowers.test-driven-development
stage: implement
track: [standard, epic]
provides: [tdd_loop, red_green_evidence]
inputs:
  - task_card            # 当前任务卡（含 writeScope / verifyCmd）
  - design_contract      # 02-design.md 的契约切片（≤8KB）
  - test_conventions     # 项目测试约定（可选）
outputs:
  - code_diff
  - test_diff
  - red_evidence         # 命令 + 退出码 + 失败输出摘要
  - green_evidence       # 命令 + 退出码 + 用例数
preconditions:
  - verify_cmd_defined
  - write_scope_declared
postconditions:
  - tests_pass
  - no_skip_or_only
  - red_before_green
fallback: sdd-test          # 外部不可用时回退内置
hosts: [claude, codex, cursor]
requires: "superpowers>=7.1 <8"
cost: medium
```

调用协议（控制面视角）：

```text
1. route(stage, track, config) → 选 provider
2. build_handoff_packet(provider, stage, change) → 有界包（文件路径 + 切片 + 约束）
3. invoke(provider, packet) → 宿主原生方式（slash command / skill / 指令）
4. validate(outputs, postconditions) → 文件、schema、证据
5. on_success: 写 receipt、更新 stage、刷新 digest
6. on_failure: 缩小范围重试一次 → 仍失败则 fallback → 记录降级原因
```

四个关键设计：

**第一，交接包必须有界。** 建议 ≤32KB，只含：当前任务卡、设计切片（强制保留 §1 全局红线）、相关测试约定、上一步的 receipt。不要塞整份 `02-design.md`，更不要塞对话历史。

**第二，返回必须是“文件 + 摘要 + 证据”。** 外部 skill 返回的应该是一组可验证的产物：改了哪些文件、新增了哪些测试、RED/GREEN 的命令和输出、剩余风险。控制面据此更新状态，而不是把外部 skill 的整段输出塞回主上下文。

**第三，降级要预声明。** 每个 bridge 都要有 `fallback`。OpenSpec 没装？回退内置 `sdd-propose`。Superpowers 没注入？回退 `sdd-implement` + `sdd-test`。SDFlow 没装？回退单镜 review。降级不是失败，是弹性。

**第四，版本要钉住。** OpenSpec 2.x 的 skill 名与 1.x 的 `/opsx:` 命令不同；Superpowers 的 hook 行为随宿主变化；SDFlow 的 schema 有 CLI 版本门。Bridge manifest 里要写 `requires`，`sdd doctor --bridges` 负责检测并给出升级建议。

### 5.4 产物映射：让两套规格可以互相看懂

| SDD 产物 | OpenSpec 对应 | 映射说明 |
| :--- | :--- | :--- |
| `01-explore-and-req.md` §1–§3 | `proposal.md`（Why / What Changes / Impact） | 目标、边界、影响面 |
| `01` §4 的 `REQ-*` 场景 | `specs/<capability>/spec.md` 的 ADDED/MODIFIED | Given/When/Then → Requirement/Scenario |
| `02-design.md` | `design.md` | 技术方案、契约、取舍 |
| `03-tasks.md` + `tasks/T*.md` | `tasks.md` | 我们的任务卡更细，作为 OpenSpec tasks 的扩展（附 `writeScope`/`verifyCmd`） |
| `04-verify-report.md` | 无对应（OpenSpec verify 不落盘） | 我们保留落盘，作为证据 |
| `05-summary.md` | `changes/archive/<date>-<name>/` | 归档摘要 |
| `context-digest.md` | 无对应 | 我们独有，导出时可忽略 |
| `decision-memo.md` | 无对应（可放 `design.md` 指针） | 我们独有，导出时附在 proposal 的 Impact 后 |

映射原则：

- **导入优先于导出**：先支持“读 OpenSpec change → 生成 `.sdd/` 四件套”，让存量用户能用我们的控制面；
- **导出是快照，不是同步**：一次导出生成一份 OpenSpec change，之后两边各自演进，不搞双向实时同步（冲突成本太高）；
- **REQ 编号要对齐**：OpenSpec 的 Requirement 名可以映射成 `REQ-*`，但不要强行改写用户的 spec；用一张映射表维护。

### 5.5 写权与冲突

| 目录 | 主写者 | 其他工具 |
| :--- | :--- | :--- |
| `.sdd/**` | 我们 | 只读 |
| `openspec/**` | OpenSpec | 我们只读；导出时写新 change，不改主规格 |
| `docs/superpowers/**` | Superpowers | 只读 |
| `openspec/adr/**` | SDFlow（如果启用） | 只读 |
| `.sdd/bridges/**` | 我们 | 只读 |

原则：**一个产物只有一个主写者；跨工具只读，不双写。** 如果确实需要两边都有，用“导入/导出快照”，不用“实时同步”。

### 5.6 失败与降级矩阵

| 失败场景 | 检测方式 | 处置 |
| :--- | :--- | :--- |
| OpenSpec CLI 未安装/版本过低 | `sdd doctor --bridges` | 回退内置四件套；提示安装命令，不阻断 |
| Superpowers 未注入（skill 不触发） | 调用后无产物 / 无 RED 证据 | 回退 `sdd-implement` + `sdd-test`；记录“未启用 TDD 增强” |
| SDFlow schema 版本门失败 | `openspec` 版本 / schema 检查 | 回退单镜 review；不进入 ship |
| 外部 skill 写越界 | 写域比对 / `git diff` | 阻断，要求回滚或更新任务卡 |
| 外部 skill 输出无证据 | postcondition 校验 | 视为未完成，要求补证据或降级 |
| 两个 provider 抢同一产物 | 写权声明 | 后写者失败；控制面拒绝双写 |
| 宿主不支持子代理 | capability matrix | 降级为主会话执行，review 改为“新开会话 + 评审包” |

---

## 6. 改造路线图

原则：**先接生态，再补质量，最后做平台。** 每一期都要有可验收的产物，不做“大而全”的重构。

### 6.1 P0（2 周内，立即可做）

| 编号 | 事项 | 交付物 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **P0-1** | 定位与文档对齐 | 本文档 + README/AGENTS 的定位段落 | 团队对“控制面 + 能力提供方”达成一致；不再对外宣称“替代 OpenSpec” |
| **P0-2** | 能力注册表 + 检测 | `.sdd/bridges/*.yaml`；`sdd doctor --bridges` 输出“已安装/版本/宿主支持/建议” | 能检测 OpenSpec / Superpowers / SDFlow；缺失时给出安装命令，不阻断 |
| **P0-3** | OpenSpec 导入 | `sdd propose --from openspec <change>` → 生成 `01/02/03`，保留 REQ 映射 | 导入一个真实 change，字段不丢；导入后可跑 `sdd status` |
| **P0-4** | decision memo + G1 清单 | `templates/decision-memo.md`；`sdd-clarify` 增加 G1 检查表；digest 引用决策编号 | G1 前必须有一份非空 memo；digest 能引用 memo 的决策 |
| **P0-5** | review 台账 | `.sdd/changes/<id>/review/findings.md`；`sdd check --review` 校验每条 finding 有锚/严重度/处置 | Critical 未清零时 `sdd done` 警告或阻断；报告可追溯到文件:行 |
| **P0-6** | 门策略配置 | `gate.policy: advisory \| hard`（按门）；`sdd check --gate` 返回明确退出码 | 可把 G1/G2 设为 hard；Fast 轨道默认 advisory |

**P0 的验收场景**：拿一个中等需求（2–4 张卡），用“OpenSpec 导入 + 内置澄清 + Superpowers TDD（可选）+ 内置 review + sandbox verify”跑通一遍，产出完整的 receipt / findings / verify 报告。

导入的三条安全规则：

1. **只读 `openspec/`**：导入过程不修改、不删除原 change；
2. **不覆盖已有 `.sdd/` change**：同名冲突要求显式 `--force` 或换 ID；
3. **导入后必须过 G1**：不能跳过人工确认直接进入实现。

### 6.2 P1（1 个月内）

| 编号 | 事项 | 交付物 | 验收标准 |
| :--- | :--- | :--- | :--- |
| **P1-1** | 规格质量清单 | `checklists/base.md` + `domains/*.md` + `diagrams.md`；`sdd check --spec-quality` | 能对 `01/02` 打分并列出缺口；覆盖通用 12 条 + 2 个领域 |
| **P1-2** | 多镜评审 | 3 面镜（Spec / Standards / Adversarial）+ 评审包 ≤32KB | 每面镜独立子代理；findings 有锚；汇总报告可落盘 |
| **P1-3** | TDD 证据强制 | receipt 增加 `red_evidence` / `green_evidence` 字段 | 路由到 Superpowers 时，缺 RED 证据不允许 `done`；内置路径警告 |
| **P1-4** | 任务卡 v2 | 增加 `interfaces`（Consumes/Produces）、`expected`、`blockedBy`、`slice: vertical` | 新卡可声明接口与预期输出；`sdd check` 校验 blockedBy 无环 |
| **P1-5** | 指标台账 + retro | `.sdd/metrics.jsonl`；`sdd status --metrics` / `sdd status --retro` | 记录阶段墙钟、返工、人工干预、假测拦截；能出周报 |
| **P1-6** | OpenSpec 导出 | `sdd sync --to openspec` | 导出后可被 OpenSpec CLI 读取；不修改 `openspec/specs/` 主规格 |

**P1 的验收场景**：同一类需求跑 3 次，能拿出“规格缺口数、单卡返工率、review findings 数、人工干预次数”的对比数据。

### 6.3 P2（一个季度）

| 编号 | 事项 | 说明 |
| :--- | :--- | :--- |
| **P2-1** | SDFlow bridge | 把 `/sdflow-spec` 的拷问、`/sdflow-spec-review` 的多镜作为 Epic 轨道可选增强；不默认启用 |
| **P2-2** | 跨仓 references / stores | 支持只读引用其他仓的 `.sdd/specs` 或 OpenSpec store |
| **P2-3** | 团队模式 | PR review 导入、共享规格、多人 gate 记录 |
| **P2-4** | 插件市场打包 | 一键安装、版本升级、能力矩阵可视化 |

---

## 7. 度量体系：怎么知道改好了

没有度量，流程改造就会变成信仰之争。建议至少跟踪这九个指标：

| 指标 | 定义 | 基线 | 目标 |
| :--- | :--- | :--- | :--- |
| **G1 一次通过率** | 需求门首次确认通过的比例 | 待测 | +20pp |
| **G2 后规格变更率** | 设计门通过后，因需求/设计变更导致的返工比例 | 待测 | -30% |
| **单卡返工率** | 一张卡 `done` 后又被重开的比例 | 待测 | -25% |
| **假测试拦截数** | 每任务被 `testGuard` 拦截的假测试/空断言数 | 待测 | ≥0.5/任务 |
| **人工干预次数** | 每个任务人需要介入的次数（不含 gate） | 待测 | -20% |
| **上下文峰值** | 单阶段上下文占窗口比例 | 待测 | <50% |
| **交付后 2 周缺陷** | 上线两周内与本变更相关的缺陷数 | 待测 | -30% |
| **周期时间** | 从 S0 到 S7 的墙钟时间 | 待测 | -15% |
| **单任务成本** | token/模型成本折算 | 待测 | 增幅 ≤10% |

注意两点：

- **先有基线，再谈目标**：没有基线的数字都是自嗨；建议先用 3 个任务采集基线，再定目标；
- **不要只看速度**：AI 流程改造最常见的失败是“快了，但返工更多”；质量指标（返工、缺陷、假测）优先于速度指标。

---

## 8. 4 周探索方案（先验证，再投入）

### 8.1 假设

| 编号 | 假设 | 主要指标 |
| :--- | :--- | :--- |
| H1 | 结构化拷问（SDFlow 三问 / Superpowers brainstorming）提升 G1 通过率 | G1 首次确认通过率 |
| H2 | Superpowers TDD 降低单卡返工率 | 单卡重开率 |
| H3 | OpenSpec 导入降低跨会话/跨人恢复成本 | 恢复时间 |
| H4 | 多镜评审提升 Critical/Important 发现率，周期增幅可控 | Critical 发现数 / 周期 |
| H5 | 组合收益集中在 Standard/Epic，Fast 为负或持平 | 分轨道周期/返工 |
| H6 | 控制面对结果的影响大于“选哪个工具” | 越界/假测/返工 |

### 8.2 实验设计

- **任务**：T1 小修（Fast，3 次）、T2 标准功能（Standard，3 次）、T3 跨模块（Epic，2 次）；
- **臂**：A 基线（全内置）、B +OpenSpec、C +Superpowers、D +OpenSpec+Superpowers、E +SDFlow（可选）；
- **方法**：交叉设计，拉丁方轮换；同一模型版本、同一宿主；每任务设时间盒；
- **样本**：至少 8 个任务、16 个实验单元；结论只做方向性判断。

### 8.3 判定

- **Go**：H1 或 H2 成立，周期增幅 ≤15%，bridge 维护 ≤2 小时/周/工具；
- **Pivot**：只有单点收益，或收益不能泛化；缩小接入范围；
- **Kill**：周期增幅 >30% 且质量无改善，或版本漂移导致 >10% 运行失败。

---

## 9. 风险与边界

**第一，过度编排。** 如果每个阶段都拉起外部 skill，流程会变成一堆命令的拼接，上下文反而更乱。对策：Fast 全内置；Standard 只接 1–2 个关键节点；Epic 才开重能力。

**第二，版本漂移。** OpenSpec 2.x 的 skill 名、Superpowers 的 hook 行为、SDFlow 的 schema 门都会变。对策：bridge manifest 钉版本；升级前跑契约测试；`sdd doctor --bridges` 给出兼容性报告。

**第三，宿主差异。** Claude Code 有 hook 和子代理，Codex 的 skill 调用方式不同，Copilot 可能没有子代理。对策：能力矩阵 + 降级路径；不假设“所有宿主都一样”。

**第四，prompt 合规不可机械证明。** 外部 skill 是否真的执行了 TDD、评审镜是否真的独立跑过，控制面只能看证据，不能看过程。对策：证据门 + 抽样人工复核 + 定期 red-team（故意造一个假绿，看流程能不能抓到）。

**第五，小样本与学习效应。** 4 周探索样本量有限，同一批人用不同流程会有学习效应。对策：交叉设计、至少 3 次重复、记录主观反馈。

**第六，维护成本。** 每接一个外部工具，就多一份版本兼容、文档、降级逻辑。对策：只接“不可替代”的能力，最多 3 个；其余通过“导出/导入”而不是“实时集成”。

**第七，锁定风险。** 不要让 `.sdd/` 变成只有我们能读的私有格式。对策：所有产物用 Markdown + YAML frontmatter；提供 OpenSpec 导出；保留“不用我们也能读”的底线。

**第八，人的门少了，对证据的要求就更高。** 如果设计门/交付门被设成 advisory，却又没有证据门兜底，流程会退化成“AI 自己说完成”。对策：门策略必须成对配置——放宽人门，就收紧机器门。

---

## 10. 需要拍板的三件事

1. **是否认可“控制面 + 能力提供方”的定位**，而不是继续把能力往 CLI 里堆？
2. **是否同意先做 P0-3（OpenSpec 导入）与 P0-5（review 台账）**？它们分别补“生态互操作”和“评审可追溯”两个最痛的缺口。
3. **是否批准 4 周探索**（1 名主程 + 1 名观察者，8–12 个任务）？

---

## 11. 结语：让三家各就各位

我们不需要再造一个 OpenSpec。我们需要的是一个**控制面**：它知道现在在第几阶段、该读哪几个文件、谁能改哪些文件、什么证据才算完成、下一个动作该拉起谁。

然后把 OpenSpec、Superpowers、SDFlow 当作可替换的能力提供方，用契约接进来，用证据管住。

这才是“组合”的真正含义：不是把三个插件装在一起，而是让它们在正确的时间、以正确的输入输出、出现在正确的位置上。

用一句话收尾：

> **工具可以换，控制面不能省；能力可以借，证据必须自己留。**

---

### 参考

- 本仓库：`README.md`、`designs/01-architecture-and-positioning.md`、`designs/05-evolution-backlog.md`、`designs/07-dogfood-issues.md`、`designs/08-productization-and-openspec-fusion-design.md`
- OpenSpec：<https://github.com/Fission-AI/OpenSpec>
- Superpowers：<https://github.com/obra/superpowers>
- SDFlow：<https://github.com/laodao-ai/sdflow-skills>
- 老刀AI工坊 SDFlow 系列：<https://laodao-ai.com/posts/>

