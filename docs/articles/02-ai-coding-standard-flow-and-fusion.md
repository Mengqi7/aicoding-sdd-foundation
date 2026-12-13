# 从「堆插件」到「编排能力」：一条 AI Coding 标准流程，与我们的工作流改造方案

> **一句话结论**：不要在 OpenSpec、Superpowers、SDFlow 之间二选一，也不要把它们的能力重新抄一遍。正确的做法是：自己做一层**控制面**（阶段、上下文、写域、证据、门），把它们当作**能力提供方**，在关键节点按需拉起，并用统一的产物契约把输入输出接起来。
>
> 本文分三部分：先拆三家在六个阶段的具体做法（谁强在哪），再给一条可落地的标准流程（7 阶段 × 3 轨道 × 4 道门），最后落到我们 `aicoding-sdd-foundation` 的差距、融合方案与改造清单。配套的 4 周探索方案见 `03-explore-plan.md`。

![AI Coding 标准流程：7 阶段 × 3 轨道 × 4 道门](./assets/poster-02-standard-flow.png)

---

## 0. 结论先行

如果你时间有限，先看这五条：

1. **OpenSpec 的不可替代性是「规格的长期记忆」**：delta + archive 让「系统现在是什么样」和「这次改了什么」分开存放，这是跨会话、跨人、跨仓的基础。
2. **Superpowers 的不可替代性是「执行纪律」**：TDD 铁律 + 每任务 fresh 子代理 + 两轴审查 + 新鲜证据门，解决「模型说做完了」的信任问题。
3. **SDFlow 的不可替代性是「抗自欺」**：三问定约束 + decision memo + 多镜评审 + 验证锚点，解决「规格本身也是 AI 写的」这个更隐蔽的问题。
4. **我们的不可替代性应该是「控制面」**：阶段状态、上下文切片、写域约束、证据台账、门策略、多宿主适配。这些是三家用各自方式做了一半、但没人做成通用层的东西。
5. **融合的关键不是安装，是契约**：一个阶段只能有一个主写者；外部能力通过「有界交接包 + 返回契约 + 降级路径」接入；任何跨工具的调用都必须留下证据。

---

## 1. 三家在 AI Coding 六个阶段的具体做法

先回答一个很实际的问题：**需求、设计、拆解、开发、评审、验证，这六件事它们分别是怎么做的？**

### 1.1 需求：谁最会「问」

**OpenSpec 的做法：explore 是姿态，不是流程。**

`/openspec-explore` 明确写着「This is a stance, not a workflow」——它只读代码、和你讨论、权衡方案，不写代码、不强制产物。想清楚了再 `/openspec-propose`，把共识写进 proposal。

- 优点：轻，不逼你在没想清楚时立项；
- 缺点：**它不教你问什么**。问得深不深，全看模型当天的状态。

**Superpowers 的做法：brainstorming 是一套有硬门的对话协议。**

它的机制很细：

- **先查再问**（Look Before You Ask）：项目里能查到的不问用户；
- **一次只问一个问题**：不给你一张十道题的问卷；
- **先让你用自己的话描述**，它复述理解，你纠正，再进入方案；
- **方案必须给 2–3 个真实备选**，每个带取舍和推荐，而不是直接给一个答案；
- **设计未批准前不许写代码**（HARD-GATE），连脚手架、装依赖都不行；
- 设计按尺寸分档：一条消息能装下的改动不写文档，小改短设计，项目级完整设计（intent / goals / non-goals / constraints / approaches / what's left to the builder）；
- 设计落盘到 `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md`，项目级还会派一个 fresh subagent 做 builder check。

- 优点：**体验最好**，它真的在「把需求问出来」，而不是「把需求转成文档」；
- 缺点：**没有决策台账**。设计文档是叙述性的，哪些是拍板的、哪些是假设、哪些被否了，没有结构化记录；跨会话也只剩一份 Markdown。

**SDFlow 的做法：三问定约束 + decision memo。**

SDFlow 把「问」拆成三个判据：

| 答案在哪 | 动作 |
| :--- | :--- |
| 仓库 / 机器 / 公开资料 | AI 自己查，给结论，**不问人** |
| 有候选与依据（选型、路线、工具） | AI 调研后带「推荐 + 依据 + 代价 + 备选」来，人只拍板 |
| 只在人脑子里（偏好、踩过的坑、拍板权、组织约束） | **问人**，注意力全花在这里 |

然后：

- **先问什么**：优先攻「承重约束」——支撑多个候选方案的前提性约束，它被证伪则依赖它的方案整体重估；
- **何时停**：不是「问题问完了」，也不是「问了 N 轮」，而是「人机共识 + 承重约束逐条站稳」，且每条「站稳」都有可核验的证据锚（`file:line`、命令输出、人的确认记录）；
- **先落纪要再成文**：每拍板一条，当场写进 `decision-memo.md`，四件套从纪要一次生成，避免「先生成再局部改」导致四件套互相矛盾；
- **清单兜底**：通用规则（BASE-01…31）+ 领域清单 + 图表规则，按需求触发。

- 优点：**最狠、最可审计**，它把「问」变成了一个有权衡、有证据、有落盘的过程；
- 缺点：**最重**。纪要、清单、证据锚都是固定成本，小改不值得。

**这一阶段的结论：**

- 要**体验和通用性**：Superpowers 的 brainstorming；
- 要**规格质量和可审计**：SDFlow 的 `/sdflow-spec`（B 相位拷问）；
- 要**长期保存共识**：OpenSpec 的 proposal；
- 最佳组合：**SDFlow 的问法 + Superpowers 的对话节奏 + OpenSpec 的落盘格式**。

### 1.2 设计：谁的设计最「可执行」

**OpenSpec** 的 `design.md` 结构自由，通常写技术方案、取舍、风险。它的价值不在模板，而在**和 specs 增量放在同一个 change 里**：设计不是孤立文档，而是「这次变更怎么实现」的说明。

**Superpowers** 的设计文档强调「一个 builder 能据此做计划」：intent/why、goals、non-goals、anti-goals、constraints、approaches、what's left to the builder。它不规定接口字段，但要求把「不做什么」写清楚——这一点非常重要，AI 跑偏很多时候不是做错，而是**多做**。

**SDFlow** 的设计阶段最重：架构/接口/UI 设计 + 设计评审（领域镜、对抗镜、接地读码镜、跨模型第二意见）+ 图表规则（跨 3+ 组件画序列图、多状态画状态机、≥3 依赖画阻塞 DAG、≥2 候选画对比表）+ 人类设计门（`design_approved: true` 才能进实现）。

**这一阶段的结论：**

- OpenSpec 提供「设计放在哪」，Superpowers 提供「设计的边界感」，SDFlow 提供「设计怎么被审」；
- 如果只选一个：**SDFlow 的设计审最强**；如果不想上 SDFlow，至少把「non-goals / anti-goals」和「接口契约」写进 `design.md`。

### 1.3 任务拆解：谁拆得最「可执行」

这是三家差距最大的一环。

**OpenSpec 的 tasks.md 最弱。** 模板只建议「小到一次会话能完成」，没有任务数、文件数、单卡验收命令的机械校验。结果就是颗粒度完全取决于模型：同一个需求，不同模型拆出来的任务可能差三倍。

**Superpowers 的 writing-plans 很强。** 它给了三个硬判据：

- 任务 = 「自带测试循环、值得独立 reviewer gate 的最小单元」；
- 只在「reviewer 可能批准一个任务、却拒绝相邻任务」的地方切分；
- 每个任务必须写精确的文件路径（Create / Modify / Test）、接口签名（Consumes / Produces）、每个命令步的 `Expected:` 输出。

它还有一句很妙的自我约束：「**计划比它描述的代码还长，说明它已经把代码写了**」。

**SDFlow 的 tickets 最强，但方向不同。** 它不预写文件路径，而是要求 3–6 张 **tracer-bullet 垂直切片**：每张票打穿全层、可独立验证；文件路径写死会很快过期，而且抢了实现者的判断权。它用脚本校验票据预算，用 `Blocked-by` 算 frontier 做受限并行，恒有 1 张收尾票逐层列证据。

- Superpowers 的拆解是「**给初级工程师的执行说明书**」；
- SDFlow 的拆解是「**给资深实现者的验收切片**」；
- OpenSpec 的拆解是「**给人和 AI 看的进度清单**」。

**这一阶段的结论：**

- 要「一次执行成功」：Superpowers 的 writing-plans；
- 要「长任务可控 + 可并行」：SDFlow 的 tickets；
- OpenSpec 的 tasks 只能当索引，不能当执行契约。

### 1.4 开发：谁真的能「不跑偏」

**OpenSpec 的 apply 是清单驱动。** `openspec instructions apply --json` 会返回 `contextFiles`、`progress`、`tasks`，agent 按 `sourcePath` + 行号勾选任务，再重跑确认。它管「做了什么」，不管「怎么做的」。

**Superpowers 的开发是子代理流水线。** 每个任务：

1. 用脚本生成 task brief（计划头 + 全局约束 + 该任务全文），**绝不让子代理读整份计划**；
2. 派一个 fresh implementer，它只能看 brief，不能自派子代理或 reviewer；
3. 实现完，用 `review-package BASE HEAD` 生成 diff（禁止用 `HEAD~1`）；
4. 派独立 reviewer，一次读一个文件，出两个 verdict：spec 合规 + 代码质量；
5. reviewer 被明确要求「不要相信实现者的报告」「只读」「不得派子代理」；无法从 diff 判断的标 ⚠️ 上交 controller；
6. 修复最多 5 轮：1–3 轮 resume 原实现者，4–5 轮换更强模型 fresh；到顶由 controller 裁决并写 ledger，**禁止静默丢弃**。

再加上 TDD 铁律：没有失败测试不写生产代码；先写代码就删掉重来；必须亲眼看 RED；GREEN 要跑全套测试。

**SDFlow 的开发是票据 + 门禁。** 逐票实现，`Blocked-by` frontier 算下一张可执行票；Claude 宿主下多候选并行，每个 implementer 用 `isolation: "worktree"`，逐票串行 merge；每票完成打 checkpoint 标签；`ship_gate.py` 管步序，`code_review: blocked` 会返回 `BLOCKED_UPSTREAM(4)`。

**这一阶段的结论：**

- OpenSpec 管「任务清单」；
- Superpowers 管「执行纪律与上下文隔离」；
- SDFlow 管「盘面状态与门禁」；
- 三者叠加时，**写权必须分开**：Superpowers 写代码和测试，SDFlow/OpenSpec 写规格和台账，否则一定打架。

### 1.5 Code Review：谁审得最「独立」

**OpenSpec 没有 code review 机制。** 它的 review 是「人读 proposal → delta → tasks」，或者在你的 PR 里审。`verify-change` 不是 code review。

**Superpowers 的 review 是独立 reviewer + 五维 + 三级严重度。**

- 五维：Plan alignment / Code quality / Architecture / Testing / Production readiness；
- 三级：Critical（bug、安全、数据丢失）/ Important（架构问题、缺功能、错误处理、测试缺口）/ Minor；
- 必须给 Strengths、Declined to judge 清单、`Ready to merge? Yes / No / With fixes`；
- 关键设计是 **reviewer 与 implementer 上下文隔离**，且 reviewer 不信实现者自述。

**SDFlow 的 review 是多镜 + 引文核验 + 处置留痕。**

- 每票完成后并行派两个 fresh 子代理：Standards 轴（代码质量、Fowler 12 smells、测试质量三反模式）+ Spec 轴（对票的验收框和需求编号逐条核）；
- Step 1 先做 **scope-drift 审计**，出圈改动逐条标 `SCOPE-CREEP`；
- 评审结论要过 `findings_ref_check.py`：路径存在 + 行界内 + 引文命中，fail 就机械裁掉；
- 设计审/代码审/收尾都生成静态 HTML 评审页，人在浏览器里划选原文写意见，粘回会话，agent 逐条处置（采纳/部分采纳/不采纳/转 issue），处置记录进 git。

**这一阶段的结论：**

- 要「便宜、够用」：Superpowers 的 requesting-code-review；
- 要「独立、可审计」：SDFlow 的多镜 + 评审页；
- 要「和任务卡绑定」：我们自己的 `sdd-code-review`（契约对齐 + 越界 + 反假测），但需要补独立 reviewer。

### 1.6 验证：谁真的能证明「做完了」

**OpenSpec 的 verify 是 advisory。** 三维检查（Completeness / Correctness / Coherence），输出 CRITICAL/WARNING/SUGGESTION，但不跑测试、不阻断归档。它自己说「Not verified 不等于通过」。

**Superpowers 的验证是证据门。** `verification-before-completion` 规定：没有新鲜的验证证据，不许声称完成。你必须在这条消息里跑过命令、读过输出，才能说「通过」。它把「我确信」直接列为红线。

**SDFlow 的验证是锚点 + 机械判定。** 每条 ✅ 必须附可机验锚点（测试名/commit hash/文件:行）；找不到锚点判 gap；收尾票每层一行 `<层>|<命令原文>|<退出码>|<用例数>|<SHA>`；**0 用例判核心缺口**；所有通过行必须锚同一个 SHA；merge 前 `??` untracked 硬 halt。

**这一阶段的结论：**

- OpenSpec 的 verify 适合「规格完整性」检查，不适合当交付门；
- Superpowers 的证据门适合「单任务完成」；
- SDFlow 的锚点验证适合「整体交付」；
- 三者都需要一个东西：**可复现的证据台账**。这正是控制面应该提供的。

### 1.7 一张表总结：每个阶段谁最强

| 阶段 | 最强 | 次强 | 共同缺口 |
| :--- | :--- | :--- | :--- |
| 需求澄清 | SDFlow（三问 + 纪要） | Superpowers（对话体验） | 缺少「按项目/团队定制的问题库」 |
| 设计 | SDFlow（多镜评审 + 图表） | Superpowers（non-goals 边界） | 设计质量仍依赖模型 |
| 任务拆解 | Superpowers（可执行计划） | SDFlow（tracer-bullet + 预算） | 缺少「按栈/按团队」的粒度校准 |
| 开发 | Superpowers（TDD + fresh 子代理） | SDFlow（票据 + 门禁） | 真实 TDD 无法机械证明 |
| Code Review | SDFlow（多镜 + 留痕） | Superpowers（独立 reviewer） | 严重度校准仍是 LLM 判断 |
| 验证 | SDFlow（锚点 + 0 用例判失败） | Superpowers（新鲜证据） | 端到端环境仍要人搭 |

---

## 2. 一条可执行的标准流程：7 阶段 × 3 轨道 × 4 道门

把三家的做法拆完，我们可以抽象出一条不依赖具体工具的流程。它不是「最佳实践清单」，而是一套**可裁剪、可度量、可交接**的默认值。

### 2.1 总览

```text
S0 受理与分轨
   │  （10 分钟：目标一句话、影响面、轨道建议）
   ▼
S1 探索与澄清 ────────────── G1 需求门（人）
   │  产物：01-explore-and-req.md + decision-memo.md
   ▼
S2 设计与契约 ────────────── G2 设计门（人）
   │  产物：02-design.md（接口/数据/UI 状态/non-goals）
   ▼
S3 拆解与排期 ────────────── G3 拆解门（人）
   │  产物：03-tasks.md + tasks/T*.md（写域/依赖/验收命令）
   ▼
S4 单卡实现（内循环）──────── 机器门：RED 证据 / 测试通过 / 写域 / 反假测
   │  RED → GREEN → REFACTOR → scope check → receipt
   ▼
S5 评审（卡级 + 分支级）───── 机器门：findings 有锚 / 严重度门
   │  产物：review 报告 + 处置记录
   ▼
S6 验证与交付 ────────────── G4 交付门（人 + CI）
   │  产物：04-verify-report.md + 证据台账
   ▼
S7 归档与复盘
      产物：05-summary.md + specs 合并 + ADR + 指标
```

### 2.2 每个阶段做什么、产出什么、卡什么

#### S0 受理与分轨

- **目标**：用最小成本判断「这件事该走多重的流程」。
- **输入**：一句话需求、相关代码位置、最近的 spec/ADR。
- **动作**：
  1. 用一句话写出「目标态」（不是「优化一下」，而是「用户能在 X 情况下做 Y」）；
  2. 粗扫影响面：涉及几个模块、几个接口、是否有数据迁移；
  3. 给出轨道建议：Fast（≤3 文件，≤1 天）/ Standard（2–6 卡）/ Epic（>6 卡或跨期）。
- **产物**：轨道建议 + 影响面清单（可以只写在对话里，Fast 轨道不必落盘）。
- **门**：无（但用户可推翻轨道）。
- **反模式**：需求还没一句话说清就开始拆任务；所有任务都默认走 Standard。

#### S1 探索与澄清

- **目标**：把「要做什么、不做什么、怎么算完成」变成人和 AI 的共识。
- **输入**：S0 的目标态、存量代码、`project-context.md`、最近的 specs/ADR。
- **动作**：
  1. 扫存量：两跳调用链（谁调用我、我调用谁）、可复用组件、受影响的契约；
  2. 分清「事实 / 推荐 / 待拍板」：能查的自己查，有候选的带推荐，只在人脑子里的才问；
  3. 一次只问一个关键问题，最多 3–5 个；每个问题带推荐、依据、代价、备选；
  4. 把拍板写进 `decision-memo.md`（决策、理由、被否选项、证据）；
  5. 把验收写成 Given/When/Then 场景，编号 `REQ-*`。
- **产物**：`01-explore-and-req.md`（目标/边界/影响面/场景）+ `decision-memo.md`。
- **门 G1**：人确认「目标、边界、验收、轨道」；没有确认不许进设计。
- **反模式**：把「没问过的假设」写成「已确认的 Q&A」；把「技术选型」当既成事实；场景写成形容词。

#### S2 设计与契约

- **目标**：把「怎么做」定到实现者不需要猜的程度，同时明确「不做什么」。
- **输入**：S1 的定稿、`decision-memo.md`、存量架构/组件库。
- **动作**：
  1. 模块职责与调用链；
  2. 接口契约：路径、方法、字段、可空性、错误码、兼容性；
  3. 数据模型/迁移方案（如有）；
  4. UI：组件树、状态流、五大状态（Initial/Loading/Empty/Success/Error）；
  5. **non-goals**：这次明确不做什么，防止 AI 顺手加戏；
  6. 关键决策写 ADR（如涉及架构选型、跨模块契约）。
- **产物**：`02-design.md`（含 §1 全局红线，供后续切片强制置顶）。
- **门 G2**：人审设计；涉及跨团队接口时，接口 owner 必须签字。
- **反模式**：设计里没有错误路径；接口字段「大概这样」；UI 只画 happy path；不写 non-goals。

#### S3 拆解与排期

- **目标**：把设计拆成「单次上下文可完成、可独立验证」的任务卡。
- **输入**：`02-design.md`、`01` 的场景、`decision-memo.md`。
- **动作**：
  1. 先判断是否需要分期（Epic）：按里程碑切 Phase，每期独立可交付；
  2. 每张卡声明：目标、覆盖的 `REQ-*`、依赖、读范围、**写域**（允许改的文件）、验收命令、必测场景；
  3. 颗粒度判据：1–4 个修改文件、单次上下文可完成、有独立验证命令、依赖无环；
  4. 对每张卡做「垂直切片」检查：是不是从接口到测试打穿，而不是「先写所有 model，再写所有 service」；
  5. 排 DAG：标 `Blocked-by`，识别可并行的卡（仅限无共享状态的）。
- **产物**：`03-tasks.md` + `tasks/T01..Tn.md`（含 frontmatter）。
- **门 G3**：人确认拆解粒度、顺序、写域；拆解门不过，不许开工。
- **反模式**：按技术分层切（所有后端卡 / 所有前端卡）；一张卡改十个文件；验收命令是 `echo ok`；依赖成环；没有「收尾卡」。

#### S4 单卡实现（内循环）

- **目标**：在最小上下文里，把一张卡做完、验完、锁住。
- **输入**：当前卡、`02-design.md` 的切片、`context-digest.md`、相关测试。
- **动作**：
  1. 读卡 + 读契约切片 + 读死路记忆（同模块的历史坑）；
  2. **RED**：先写失败测试，跑，确认失败原因是缺功能；
  3. **GREEN**：最小实现，跑测试；
  4. **REFACTOR**：在测试保护下重构；
  5. scope check：`git diff` 对比写域，越界要么回滚，要么补进卡里并说明；
  6. 记录 receipt：命令、退出码、用例数、输出摘要、文件哈希；
  7. 更新 `context-digest.md`：决策、死路、交接。
- **产物**：代码 + 测试 + receipt + 更新后的 digest。
- **机器门**：RED 证据存在；测试通过；无 `.skip/.only`/空断言；改动在写域内；receipt 可复现。
- **反模式**：先写实现再补测试；全 Mock 被测体；改测试而非改代码；顺手重构无关文件；一次开三张卡。

#### S5 评审（卡级 + 分支级）

- **目标**：用独立视角发现「测试绿了但做错/做脏」的问题。
- **输入**：diff、任务卡、设计契约、测试、receipt。
- **动作**：
  1. 卡级：每次 `done` 前做一次双轴审（Spec 合规 + 代码质量）；
  2. 分支级：整体交付前做一次全量 review（五维：计划对齐、代码质量、架构、测试、生产可用性）；
  3. 每条 finding 必须有锚（文件:行/命令输出），否则不入账；
  4. 分级：Critical 阻断、Important 修或转 issue、Minor 记录；
  5. 处置留痕：采纳/部分采纳/不采纳/转 issue，写进 review 记录。
- **产物**：review 报告 + findings 台账 + 处置记录。
- **机器门**：findings 有锚；Critical 清零；reviewer 与 implementer 上下文隔离。
- **反模式**：自己审自己；只跑测试不看契约；finding 没有行号；Critical 被「下个版本再说」。

#### S6 验证与交付

- **目标**：证明「整套东西在真实环境里能用」，而不只是单测绿。
- **输入**：全部卡、`04-verify-report.md` 模板、本地环境。
- **动作**：
  1. 拉起真实进程/服务/浏览器（按项目形态）；
  2. 跑端到端主链路 + 关键异常路径；
  3. 记录证据：命令、退出码、关键输出、截图/日志、SHA；
  4. 对照 `REQ-*` 做覆盖检查，未验证项显式列出；
  5. CI 门禁：基于 `git diff <base>...HEAD` 校验改动范围、规格、测试；
  6. 人做最终验收。
- **产物**：`04-verify-report.md` + CI 结果。
- **门 G4**：人确认「本期结论」与「整体未验证项」；未验证项不许写成「通过」。
- **反模式**：只跑单测就交付；用 mock 环境冒充真实环境；把「本期通过」说成「项目完成」。

#### S7 归档与复盘

- **目标**：把这次变更变成下一次的起点，而不是一次性消耗。
- **输入**：全部产物、review 记录、verify 报告、指标。
- **动作**：
  1. 合并规格增量到主规格库（OpenSpec 的 archive，或我们自己的 sync）；
  2. 写 `05-summary.md`：做了什么、关键决策、遗留问题、下次注意；
  3. 更新 ADR / issues / project-context；
  4. 记录指标：周期、返工、人工干预、假测试拦截、成本；
  5. 复盘：哪些门有效、哪些是形式主义、下个迭代砍什么。
- **产物**：归档目录 + 总结 + 指标。
- **门**：无硬门，但「没有总结的归档」视为未完成。
- **反模式**：归档即结束，不复盘；规格不合并，下次重新解释；问题不记 issue，靠记忆。

### 2.3 三条轨道：不是所有任务都值得走全流程

| 轨道 | 适用 | 走哪些阶段 | 门 | 典型耗时 |
| :--- | :--- | :--- | :--- | :--- |
| **Fast** | ≤3 文件、验证路径短、无契约变更 | S0 → S1（简化）→ S3（单卡）→ S4 → S6（轻量） | G1 合并进开工确认；G4 可选 | 0.5–1 天 |
| **Standard** | 2–6 卡、跨前后端、中等重构 | S0 → S1 → S2 → S3 → S4 → S5 → S6 → S7 | G1/G2/G3/G4 | 3–10 天 |
| **Epic** | >6 卡、跨模块、多期 | S0 → S1 → S2（高层）→ 分期 → 每期滚动 Standard | 全局 G2 + 每期 G3/G4 | 2 周–数月 |

轨道的价值不是「分类」，而是**成本控制**：Fast 轨道把规格压缩成一张任务卡，Epic 轨道把设计拆成「全局架构 + 每期详设」，避免一次性写一份没人读的大文档。

### 2.4 四道门与机器门

| 门 | 谁把关 | 看什么 | 不通过怎么办 |
| :--- | :--- | :--- | :--- |
| **G1 需求门** | 人 | 目标、边界、验收场景、轨道 | 回到 S1，补问/补场景 |
| **G2 设计门** | 人（+ 接口 owner） | 契约、数据、UI 状态、non-goals、风险 | 回到 S2，改设计或降范围 |
| **G3 拆解门** | 人 | 粒度、依赖、写域、验收命令 | 回到 S3，重拆 |
| **G4 交付门** | 人 + CI | 端到端证据、未验证项、回归 | 回到 S4/S5，补实现/补测试 |

机器门不替代人门，它的作用是**让人门只看真正需要判断的东西**：

- **写域门**：`git diff` 超出 `writeScope` → 阻断或要求说明；
- **测试门**：`verifyCmd` 失败、`.skip/.only`、空断言、全 Mock → 阻断；
- **证据门**：receipt 缺失/哈希不符/命令未真跑 → 阻断；
- **评审门**：Critical finding 未清零 → 阻断；
- **归档门**：规格未合并、总结缺失 → 警告或阻断（按团队策略）。

### 2.5 上下文协议：每个阶段只读该读的

AI Coding 的质量，很大程度上取决于「模型在当前步骤看到了什么」。默认协议：

| 阶段 | 必须读 | 禁止读 | 上下文预算 |
| :--- | :--- | :--- | :--- |
| S1 | 目标态、两跳调用链、相关 specs/ADR | 全仓、历史对话全文 | ≤30% 窗口 |
| S2 | `01` 定稿、`decision-memo`、存量架构 | 实现细节、测试代码 | ≤40% |
| S3 | `02` 定稿、`01` 场景 | 全部源码 | ≤30% |
| S4 | 当前卡、`02` 切片、digest、相关测试 | 其他卡、完整设计、整段对话 | ≤50% |
| S5 | diff、卡、契约、测试、receipt | 实现过程辩解 | ≤40% |
| S6 | 验收场景、启动命令、环境说明 | 实现细节 | ≤30% |

三条纪律：

1. **阶段边界才清窗**：`/clear` 只用在 S1→S2、S2→S3 这类边界；阶段内部用 `/compact`，不要用「主审需要冷视角」当借口；
2. **用文件交接，不用对话交接**：上游产物落盘，下游只读定稿 + 切片；对话里的试错不带过去；
3. **digest 是承重墙**：`context-digest.md` 只放决策、死路、交接，不放过程；每次压缩后先读它。

### 2.6 证据协议：没有新鲜证据，不许说完成

建议所有阶段统一一条规则：

> **任何「完成/通过/已验证」的声明，必须附一条本次执行产生的证据：命令原文、退出码、关键输出或哈希。**

证据的最小格式：

```text
[evidence] <阶段> | <命令> | exit=<code> | cases=<n> | sha=<hash> | <关键输出一行>
```

这条规则的价值不在于「形式」，而在于它把「模型的自述」降级为「待验证的主张」。Superpowers 的 verification-before-completion、SDFlow 的 verify 锚点、我们自己的 receipt，本质都是这一条。

### 2.7 每个阶段的反模式速查

| 阶段 | 高频反模式 | 后果 |
| :--- | :--- | :--- |
| S0 | 需求没一句话说清就开工 | 方向错，全盘返工 |
| S1 | 把假设写成已确认；只问 AI 想到的 | 规格完整但错误 |
| S2 | 没有 non-goals；接口「大概这样」 | 范围膨胀、联调崩 |
| S3 | 按技术分层切；卡太大；验收命令造假 | 上下文爆炸、假完成 |
| S4 | 先写实现再补测试；全 Mock；顺手改无关文件 | 假绿、越界、回归 |
| S5 | 自己审自己；finding 无锚；Critical 拖延 | 评审形式化 |
| S6 | 只跑单测；mock 环境冒充真实；本期当整体 | 烂尾交付 |
| S7 | 归档不合并规格；不复盘 | 下次从零开始 |

---

## 3. 我们的项目：做对了什么，差在哪

前面是「应然」，这一节是「实然」。

`aicoding-sdd-foundation` 已经不是一个空想框架：它有 11 个阶段 skill、12 个核心 CLI 命令、任务卡与快照、沙箱回滚、反假测、净室验收、多宿主适配，也经历过真实项目的 dogfood（`ai-coding-test` 的 14 张卡、41 项验证）。但把它放到三家面前，差距也很清楚。

### 3.1 已经领先的地方

**第一，控制面是自研的，而且方向正确。**

大多数工具是「能力提供方」：OpenSpec 提供规格容器，Superpowers 提供执行技能。我们做的是「控制面」：阶段状态、产物依赖图、上下文切片、写域、回执、门。这个定位是稀缺的——三家都没有把它做成通用层。

**第二，单卡微循环 + 写域 + 快照，是真正的硬约束。**

任务卡 frontmatter 里有 `writeScope`、`verifyCmd`、`dependsOn`；`sdd done` 会做实测、反假测扫描、基线差分越界检查、LF 归一化回执、快照锁卡。这个组合比「提示词里说不要改无关文件」强一个数量级。

**第三，沙箱与回滚做到了字节级。**

基于 `git hash-object -w` 保存卡前脏文件，`sdd revert-card` 能无损还原；这解决了「AI 探索失败后一键回退、不丢用户未提交代码」的真实痛点。三家都没有同等能力（Superpowers 靠 worktree/commit，SDFlow 靠 checkpoint + git）。

**第四，抗失忆有具体载体。**

`context-digest.md` 的 Decisions / Dead-ends / Handoff 三区、`sdd note --dead-end` 的零参数作用域打标、跨归档召回、`sdd handoff` 胶囊、设计文档切片器——这些是「上下文工程」落到文件与命令上的实现，不是口号。

**第五，反假测 + 净室双盲验收。**

`testGuard` 扫空断言、`.skip/.only`、假 `verifyCmd`；`sdd check --packet` 生成 ≤32KB 的净室包，`sdd-judge` 独立盲审；`sdd check --ci` 基于 `git diff <merge-base>...HEAD` 做零信任门禁。这套东西在开源工具里很少见。

**第六，工程自洽与多宿主。**

`docs-and-skills-claims.test.ts` 自动校验文档/技能里的命令与真实 CLI 对齐；`sdd upgrade` 带指纹对账，保留用户手改文件；21+ 工具适配。这些是产品化能力，不是 Demo 能力。

### 3.2 结构性短板：七个「不如」

但正因为三家把某些层做到了极致，我们的短板也很明显。

| # | 短板 | 现状 | 后果 | 可借谁 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **规格质量层弱** | `sdd-clarify` 最多 3–5 个追问；没有 decision memo、没有 checklist 体系、没有领域/图表规则 | 规格可能「完整但不对」；关键假设没被逼问出来 | SDFlow 的三问 + 纪要 + 清单；Superpowers 的 brainstorming 节奏 |
| 2 | **设计评审弱** | 设计门靠人读 `02-design.md`；没有独立多镜、没有对抗审、没有跨模型第二意见 | 设计缺陷后移到编码/联调才暴露 | SDFlow 的 `/sdflow-spec-review` |
| 3 | **拆解偏文件、缺垂直切片判据** | 1–4 文件 + `verifyCmd` 是硬标尺，但以文件为中心；任务卡没有 interface/expected 字段；没有 `Blocked-by` frontier | 容易按技术分层切（先所有 model、再所有 service）；并行度低 | Superpowers 的 writing-plans；SDFlow 的 tracer-bullet + 预算脚本 |
| 4 | **Review 以单会话自审为主** | `sdd-code-review` 是四维表 + `sdd check`，由主 Agent 自己执行；最终 verify 有 `sdd-judge` 净室盲审，但两者之间缺少 findings 台账与处置闭环 | 自审放水；Critical 被忽略；评审不可追溯 | Superpowers 的独立 reviewer + 两轴审；SDFlow 的多镜 + 引文三查 + 评审页 |
| 5 | **上下文协议不完整** | 有 digest / slicer / handoff，但没有 decision hash、没有模型档位、没有明确的 `/clear` 时机 | 长任务仍可能失忆；关键决策可能被压缩掉 | SDFlow 的 memo + hash + 模型档位；Superpowers 的 fresh subagent |
| 6 | **生态互操作弱** | 没有 OpenSpec 导入/导出；不能把外部 skill 当作能力提供方拉起；用户已有的 `openspec/` 资产无法复用 | 生态孤岛；用户要在两套规格之间二选一 | OpenSpec 的 artifact 契约；Superpowers/SDFlow 的 skill 形态 |
| 7 | **门禁强度不一致、缺度量** | `sdd advance` 对越界/假测有硬拦截，但设计门/验证门偏 advisory；没有阶段指标、没有 retro | 「通过」的含义不稳定；无法证明流程改善有效 | SDFlow 的 gate 台账 + retro；我们自己的 check --ci |

还有一个产品化层面的问题：**安装、升级、文档的复杂度仍然偏高**。四个安装落点、schema 版本门、Windows 复制模式、21+ 工具适配——这些是能力，也是认知负担。好在我们已经有 `docs-and-skills-claims` 这类治理测试，方向是对的。

### 3.3 一个判断：不重造 OpenSpec，做「控制面 + 适配器」

用户的原话很关键：**「我不是需要自己要开发一套 OpenSpec，而是能够在需求阶段用 OpenSpec 的 SDD，在开发阶段用上 TDD，并且做到流程控制与上下文控制。」**

这句话其实已经给出了架构答案：

- **规格层**：不要重造一套 delta/archive。OpenSpec 已经把这件事做得足够好，而且有 30+ 工具生态。我们只需要**兼容它的产物**，能做导入/导出即可。
- **执行层**：不要重写 TDD 与子代理审查。Superpowers 的机制已经非常成熟，我们只需要**在单卡微循环里拉起它**，并把它的 RED/GREEN 证据接进我们的 receipt。
- **质量层**：不要重写多镜评审与纪要。SDFlow 的重型流程适合作为**可选增强**（Standard/Epic 轨道），Fast 轨道不启用。
- **我们自研**：控制面（阶段、切片、写域、证据、门）、任务卡颗粒度、沙箱回滚、死路记忆、多宿主适配。这五样是我们的护城河，不能丢。

用一句话概括：**别人做「能力」，我们做「能力的编排与约束」。**

---

## 4. 融合方案：控制面 + 能力提供方

### 4.1 目标架构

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

三个原则：

1. **单一写者**：每个产物目录只有一个主写者。`.sdd/**` 归我们，`openspec/**` 归 OpenSpec，`docs/superpowers/**` 归 Superpowers，`openspec/adr/**` 归 SDFlow（如果启用）。跨工具只读，不双写。
2. **有界交接**：调用外部能力时，只传「当前阶段需要的切片 + 明确的任务说明」，不传整段会话；外部能力返回「文件 + 摘要 + 证据」，不返回过程。
3. **证据闭环**：任何外部能力的输出，必须能被控制面验证（文件存在、schema 合法、命令退出码、哈希）。验证不过，降级或回滚。

### 4.2 Skill Bridge：把外部能力变成可调用的「提供方」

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

**第二，返回必须是「文件 + 摘要 + 证据」。** 外部 skill 返回的应该是一组可验证的产物：改了哪些文件、新增了哪些测试、RED/GREEN 的命令和输出、剩余风险。控制面据此更新状态，而不是把外部 skill 的整段输出塞回主上下文。

**第三，降级要预声明。** 每个 bridge 都要有 `fallback`。OpenSpec 没装？回退内置 `sdd-propose`。Superpowers 没注入？回退 `sdd-implement` + `sdd-test`。SDFlow 没装？回退单镜 review。降级不是失败，是弹性。

**第四，版本要钉住。** OpenSpec 2.x 的 skill 名与 1.x 的 `/opsx:` 命令不同；Superpowers 的 hook 行为随宿主变化；SDFlow 的 schema 有 CLI 版本门。Bridge manifest 里要写 `requires: openspec>=2.4 <3`，`sdd doctor` 负责检测并给出升级建议。

### 4.3 产物映射：让两套规格可以互相看懂

如果用户已经在用 OpenSpec，不应该逼他迁移。反过来，我们的 `.sdd/` 产物也应该能导出成 OpenSpec 格式。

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

- **导入优先于导出**：先支持「读 OpenSpec change → 生成 `.sdd/` 四件套」，让存量用户能用我们的控制面；
- **导出是快照，不是同步**：一次导出生成一份 OpenSpec change，之后两边各自演进，不搞双向实时同步（冲突成本太高）；
- **REQ 编号要对齐**：OpenSpec 的 Requirement 名可以映射成 `REQ-*`，但不要强行改写用户的 spec；用一张映射表维护。

### 4.4 节点路由：哪个阶段拉起谁

这是一张默认路由表，可按项目配置覆盖：

| 阶段 | Fast | Standard | Epic | 默认 provider |
| :--- | :--- | :--- | :--- | :--- |
| S0 分轨 | 内置 | 内置 | 内置 | `sdd-orchestrator` |
| S1 澄清 | 内置 1 问 | SDFlow 拷问（可选）/ Superpowers brainstorming | SDFlow `/sdflow-spec` | 按可用性 |
| S2 设计 | 内置简版 | 内置 + OpenSpec design | SDFlow spec-review | 内置 |
| S3 拆解 | 单卡 | 内置 `sdd-task-decompose` | SDFlow tickets / Superpowers writing-plans | 内置 |
| S4 实现 | 内置 + TDD | Superpowers TDD + 内置写域 | Superpowers 子代理 + SDFlow 票据 | 内置/外部 |
| S5 评审 | 内置四维 | Superpowers requesting-code-review | SDFlow code-review 多镜 | 内置 |
| S6 验证 | 内置 sandbox | 内置 sandbox + OpenSpec verify | 内置 sandbox + CI + judge | 内置 |
| S7 归档 | 内置 | 内置 + OpenSpec export | 内置 + OpenSpec archive + retro | 内置 |

注意：**Fast 轨道默认不拉起任何外部重流程**。外部能力是「增强」，不是「前置条件」。如果一个工具没装，流程必须能跑完，只是质量保障弱一点。

### 4.4.1 两条最小落地路径（先跑起来）

**路径 A：需求阶段用 OpenSpec（存量项目最划算）**

```text
/openspec-explore                 # 只读探索，不立项
/openspec-propose add-export      # 生成 proposal / specs / design / tasks
sdd import openspec add-export    # 导入 .sdd/，保留任务卡与写域扩展
# G1/G2/G3 人工确认
sdd apply                         # 进入内置单卡微循环
```

收益：规格有长期记忆、可跨会话、可跨人；代价：多一次导入，需要维护映射表。

**路径 B：开发阶段用 TDD（任何项目都能先用）**

```text
sdd status                        # 拿到当前卡（含 verifyCmd / writeScope）
# 拉起 superpowers.test-driven-development，或手工按 RED → GREEN → REFACTOR
sdd done --run-verify             # 收 RED/GREEN 证据、越界检查、快照锁卡
```

收益：单卡返工率下降、假实现变少；代价：每张卡多一次 RED 步骤，对熟手是负担。

两条路径互不依赖：**先上 B**（成本低、收益快），**再上 A**（解决跨会话与长期记忆）。这也是 P0 先做「OpenSpec 导入」、P1 再做「TDD 证据强制」的原因。

### 4.5 失败与降级矩阵

| 失败场景 | 检测方式 | 处置 |
| :--- | :--- | :--- |
| OpenSpec CLI 未安装/版本过低 | `sdd doctor` / bridge manifest | 回退内置四件套；提示安装命令，不阻断 |
| Superpowers 未注入（skill 不触发） | 调用后无产物 / 无 RED 证据 | 回退 `sdd-implement` + `sdd-test`；记录「未启用 TDD 增强」 |
| SDFlow schema 版本门失败 | `openspec` 版本 / schema 检查 | 回退单镜 review；不进入 ship |
| 外部 skill 写越界 | 写域比对 / `git diff` | 阻断，要求回滚或更新任务卡 |
| 外部 skill 输出无证据 | postcondition 校验 | 视为未完成，要求补证据或降级 |
| 两个 provider 抢同一产物 | 写权声明 | 后写者失败；控制面拒绝双写 |
| 宿主不支持子代理 | capability matrix | 降级为主会话执行，review 改为「新开会话 + 评审包」 |

### 4.6 上下文预算：外部调用尤其要克制

外部 skill 往往自带很长的 SKILL.md 和 references。如果不加控制，一次调用就能吃掉半个窗口。建议：

- **只传切片，不传全文**：设计文档按任务卡引用的章节切，强制置顶 §1 全局红线；
- **限制返回长度**：外部 skill 的报告 ≤2KB 摘要 + 文件路径；详细内容落盘，不塞回主上下文；
- **一次只拉起一个重能力**：不要在同一个阶段同时跑 Superpowers 子代理和 SDFlow 多镜；
- **阶段边界清窗**：S1→S2、S2→S3 用 `/clear`，阶段内用 `/compact`；
- **模型分档**：规格/评审/验证用强模型，实现用中档，机械步骤用轻档。带门禁、无人逐条复核的步骤不许降档。

### 4.7 安全与边界

- **不执行配置里的 Shell**：`.sdd/config.json` 进 Git，任何自动 Shell 都是 RCE 风险；bridge 只允许声明式指令；
- **写权最小化**：外部 skill 只能写它声明的目录；跨目录写入必须经控制面；
- **密钥不落盘**：交接包里不传 `.env`、token、连接串；
- **可关闭**：所有 bridge 都要有 `enabled: false` 的开关，且默认对 Fast 轨道关闭。

### 4.8 怎么在「这么多插件」里做选择

最后给五条选型原则，适用于任何新插件：

1. **按层选，不按名气选**：先问「它补的是契约层、执行层还是证据层」，再看它是否和我们已有的层冲突；
2. **一个阶段一个主写者**：同一份产物只能有一个工具写；其他工具只读；
3. **契约优先于集成**：先定义输入输出和证据格式，再谈「一键拉起」；
4. **证据优先于自述**：不能产出可验证证据的能力，一律降级为「建议」；
5. **定期退役**：每季度审计一次「哪些 bridge 真的被用、哪些只是装着好看」，砍掉低价值集成。

---

## 5. 改造清单：P0 / P1 / P2

下面是我们建议的落地顺序。原则是：**先接生态，再补质量，最后做平台**。

### P0（2 周内，立即可做）

| 编号 | 事项 | 交付物 | 验收标准 |
| :--- | :--- | :--- | :--- |
| P0-1 | **能力注册表 + doctor 检测** | `.sdd/bridges/*.yaml` + `sdd doctor` 输出「已安装/版本/宿主支持/建议」 | 能检测 OpenSpec / Superpowers / SDFlow 是否存在；缺失时给出安装命令，不阻断 |
| P0-2 | **路由配置** | `.sdd/config.json` 增加 `bridge.routes`（stage × track → provider） | 可用配置切换「S1 用内置还是 sdflow」；Fast 轨道默认全内置 |
| P0-3 | **OpenSpec 导入** | `sdd import openspec <change>` → 生成 `01/02/03` | 导入一个真实 change，四件套字段不丢；导入后可跑 `sdd status` |
| P0-4 | **decision memo 模板 + digest 集成** | `templates/decision-memo.md` + `context-digest` 增加 Decisions 索引 | G1 前必须有一份非空 memo；digest 能引用 memo 的决策编号 |
| P0-5 | **review 台账** | `.sdd/changes/<id>/review/findings.md` + 处置字段 | 每条 finding 有文件:行/严重度/处置；Critical 未清零时 `sdd done` 警告或阻断 |
| P0-6 | **门策略配置** | `gate.policy: advisory \| hard`（按门） | 可把 G1/G2 设为 hard；`sdd check --gate` 返回明确退出码 |

**P0 的验收场景**：拿一个中等需求（2–4 张卡），用「OpenSpec 导入 + 内置澄清 + Superpowers TDD + 内置 review + sandbox verify」跑通一遍，产出完整的 receipt / findings / verify 报告。

### P1（1 个月内）

| 编号 | 事项 | 交付物 | 验收标准 |
| :--- | :--- | :--- | :--- |
| P1-1 | **规格质量清单** | `checklists/base.md` + `domains/*.md` + `diagrams.md`；`sdd check --spec-quality` | 能对 `01/02` 打分并列出缺口；至少覆盖通用 12 条 + 2 个领域 |
| P1-2 | **多镜评审** | 3 面镜（Spec / Standards / Adversarial）+ 评审包 ≤32KB | 每面镜独立子代理；findings 有锚；汇总报告可落盘 |
| P1-3 | **TDD 证据强制** | receipt 增加 `red_evidence` / `green_evidence` 字段 | 路由到 Superpowers 时，缺 RED 证据不允许 `done`；内置路径警告 |
| P1-4 | **任务卡 v2** | 增加 `interfaces`（Consumes/Produces）、`expected`、`blockedBy`、`slice: vertical` | 新卡可声明接口与预期输出；`sdd check` 校验 blockedBy 无环 |
| P1-5 | **指标台账 + retro** | `.sdd/metrics.jsonl` + `sdd retro` | 记录阶段墙钟、返工、人工干预、假测拦截；能出周报 |
| P1-6 | **交接包预算守卫** | `sdd handoff --packet` 限制 ≤32KB | 超限时自动切片/拒绝，并提示 |

**P1 的验收场景**：同一类需求跑 3 次，能拿出「规格缺口数、单卡返工率、review findings 数、人工干预次数」的对比数据。

### P2（一个季度）

| 编号 | 事项 | 说明 |
| :--- | :--- | :--- |
| P2-1 | **SDFlow bridge** | 把 `/sdflow-spec` 的拷问、`/sdflow-spec-review` 的多镜作为 Epic 轨道可选增强；不默认启用 |
| P2-2 | **跨仓 references / stores** | 支持只读引用其他仓的 `.sdd/specs` 或 OpenSpec store |
| P2-3 | **团队模式** | PR review 导入、共享规格、多人 gate 记录 |
| P2-4 | **插件市场打包** | 一键安装、版本升级、能力矩阵可视化 |

---

## 6. 怎么衡量「改好了」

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
- **不要只看速度**：AI 流程改造最常见的失败是「快了，但返工更多」；质量指标（返工、缺陷、假测）优先于速度指标。

---

## 7. 风险与边界

**第一，工具版本漂移。** OpenSpec 2.x 的 skill 名、Superpowers 的 hook 行为、SDFlow 的 schema 门都会变。对策：bridge manifest 钉版本；升级前跑契约测试；`sdd doctor` 给出兼容性报告。

**第二，宿主差异。** Claude Code 有 hook 和子代理，Codex 的 skill 调用方式不同，Copilot 可能没有子代理。对策：能力矩阵 + 降级路径；不假设「所有宿主都一样」。

**第三，过度编排。** 如果每个阶段都要拉起外部 skill，流程会变成一堆命令的拼接，上下文反而更乱。对策：Fast 轨道全内置；Standard 只接 1–2 个关键节点；Epic 才开重能力。

**第四，prompt 合规不可机械证明。** 外部 skill 是否真的执行了 TDD、评审镜是否真的独立跑过，控制面只能看证据，不能看过程。对策：证据门 + 抽样人工复核 + 定期 red-team（故意造一个假绿，看流程能不能抓到）。

**第五，小样本与学习效应。** 4 周探索的样本量有限，同一批人用不同流程会有学习效应。对策：交叉设计（同一任务类型轮流用不同流程）、至少 3 次重复、记录主观反馈。

**第六，维护成本。** 每接一个外部工具，就多一份版本兼容、文档、降级逻辑。对策：只接「不可替代」的能力，最多 3 个；其余通过「导出/导入」而不是「实时集成」。

**第七，锁定风险。** 不要让 `.sdd/` 变成只有我们能读的私有格式。对策：所有产物用 Markdown + YAML frontmatter；提供 OpenSpec 导出；保留「不用我们也能读」的底线。

---

## 8. 结语：从「工具使用者」到「流程设计者」

回到最初的问题：AI 插件这么多，怎么用好？

答案不是「找到最强的那个」，而是**知道自己每个阶段缺什么，然后只接那个缺口上最强的能力**。

- 缺「共识的长期记忆」→ 接 OpenSpec；
- 缺「执行纪律」→ 接 Superpowers；
- 缺「抗自欺的规格质量与审计」→ 接 SDFlow；
- 缺「阶段、上下文、写域、证据、门的统一控制」→ 这是我们自己要做的事。

我们不需要再造一个 OpenSpec。我们需要的是一个**控制面**：它知道现在在第几阶段、该读哪几个文件、谁能改哪些文件、什么证据才算完成、下一个动作该拉起谁。然后把 OpenSpec、Superpowers、SDFlow 当作可替换的能力提供方，用契约接进来，用证据管住。

这才是「组合」的真正含义：不是把三个插件装在一起，而是让它们在正确的时间、以正确的输入输出、出现在正确的位置上。

配套的 4 周探索方案（假设、实验矩阵、指标、kill criteria）见 [`03-explore-plan.md`](./03-explore-plan.md)。如果你只想先做一件事：从 **P0-3（OpenSpec 导入）** 和 **P0-5（review 台账）** 开始——它们分别补上「生态互操作」和「评审可追溯」这两个最痛的缺口。

---

### 参考

- 本仓库：`README.md`、`designs/01-architecture-and-positioning.md`、`designs/05-evolution-backlog.md`、`designs/07-dogfood-issues.md`、`designs/08-productization-and-openspec-fusion-design.md`
- OpenSpec：<https://github.com/Fission-AI/OpenSpec>
- Superpowers：<https://github.com/obra/superpowers>
- SDFlow：<https://github.com/laodao-ai/sdflow-skills>
- 老刀：《Spec 怎么写，AI 才不会跑偏？》<https://laodao-ai.com/posts/spec-still-off-track/>

