# SDD Harness 架构设计 v4.1（历史稿）

> **2026-12-07：本文件已被 [架构定稿 v4.2](sdd-foundation-harness-design-v4.2.md) 取代，不再作为实现依据。以下原始台账与正文保留供审计，其中“唯一事实源”与已确认项是当时记录，后续按 v4.2 执行。**

> 设计台账：2026-12-06 · sdd-harness · **v4.1** · 关键决策 11 项 · 未知区 9 项 · 独立评审 **存疑 5 项，已回修 5 项**（三态→四态 / 威胁模型 / 稳定头拆卡区 / 类型补全 / 冲突修正，见文末 §19）
>
> **本文件取代 v0–v3**（已归档至 `designs/archive/`）。v4 之前的版本只能作为"踩坑记录"读，不得作为实现依据。
> 状态标注：**【已确认】** = 用户拍板；**【默认假设】** = 我按专业判断定格，可推翻，推翻后不影响其余章节。

---

## 1. 需求规格

| 维度 | 内容 | 状态 |
|---|---|---|
| **目标与用途** | 给"用 AI 写代码"这件事加一层**控制平面**：让流程不可跳步、验收不可伪造、上下文不可丢失。它不是代码生成器，是**质量与流程的约束层**，架在任何宿主 Harness（Claude Code / Codex / Cursor / Copilot / WorkBuddy / 自研）之上 | 已确认 |
| **成功标准** | ① 门禁 9/9 fail-closed，`skipped` 视同 fail（可构造用例证明）② **CI strict 下**越界改动拦截率 100%（20 个红队用例）；本地 pre-commit 为摩擦层，不承诺 ③ 断言改弱拦截率 100% ④ L0 接入 ≤5 分钟（**真人实测**）⑤ `go` ≤**1200 字符**（≈300 token，口径：字符数 ÷3.5 近似，只算 ASCII 均值，不做 tokenizer 依赖）⑥ 人工决策点恰好 5 个（D1–D5）且全为选择式 ⑦ 稳定区缓存命中率 ≥80%（观测 `action.budget.cacheHitRate`） | 默认假设 |
| **验收来源（oracle）** | 三级阶梯：**确定性规则（退出码/正则/hash）> 独立模型裁判（独立上下文 + 显式标准 + 1 轮迭代预算）> 模型自评（禁止）**。凡能用退出码表达的，绝不用裁判 | 已确认 |
| **任务结构** | 严格串行阶段 + 阶段内并行（无依赖任务卡）。阶段：clarify → design → decompose → build → test → review → verify → archived | 已确认 |
| **数据/资源边界** | 全部状态落在项目内 `.sdd/`（进 git，可 diff 可 review）；不引入数据库、不引入守护进程、不引入私有 DSL；单机运行；除 `AGENTS.md` 与 `.sdd/` 外**零污染**用户项目结构 | 已确认 |
| **硬约束** | ① 薄 Harness 四条：无守护进程 / 无数据库 / 无私有 DSL / 可降级（脚本全挂也只剩"不拦截"，数据不丢）② AI 只能读状态，只有脚本能写状态 ③ 门禁判定不许 fail-open ④ 不绑任何具体模型名（档位在这里定义，具体模型属数据层） | 已确认 |
| **用户与场景** | 主：单人开发者 + 1 个 AI 助手（当前真实场景）。次：小团队共用同一仓库（团队功能默认关）。**不做**多租户 SaaS | 已确认 |
| **边界（不做什么）** | 见 §1.1 | 已确认 |
| **技术栈约束** | Node ≥20 + TypeScript（ESM）+ **零第三方运行时依赖**（只用 node: 内置）；测试用 `node:test`；分发 `npx` | 默认假设 |
| **模型策略与成本** | 成本敏感 + 任务强异质 → **形态 B**（单智能体 + 循环内多档）。分档不改变"单 Agent"结论 | 默认假设 |
| **效率与体感** | 端到端墙钟以"单卡 ≤15 分钟"为预算；`go` 首字节 <1s（只读文件，不跑测试）；可随时 Ctrl-C 且状态不脏；并行上限 3 | 默认假设 |

### 1.1 它解决什么 / 不解决什么（这一段决定产品边界，比功能表重要）

**解决（有机制、可证明）**

| # | 问题 | 机制 |
|---|---|---|
| 1 | AI 顺手改范围外的代码 | `scope` 白名单 + git 实际改动比对 + **挂到必经路径** |
| 2 | 假测试 / 改弱断言骗过门禁 | 断言**双钥冻结**（hash 锁定 + 唯一解封通道）+ 红→绿两态 + 命令不经 shell |
| 3 | 需求漂移（形容词没量化、假设没标） | DoR 8 项脚本化 + 每条需求 Given/When/Then 结构检测 |
| 4 | 设计凭空画、不看现有代码 | design 门禁强制"现状快照 + 2 跳影响面 + 契约 + ADR"四件套 |
| 5 | 压缩/断链导致下一个 Agent 从零开始 | 两区快照 + 交接七段 + **MANUAL 区强制非空才允许推进** |
| 6 | 每个工具一套流程，各版本漂移 | 单一事实源（AGENTS.md）+ 机器动作包（AAEP）+ 六个适配壳自动生成 |
| 7 | 打回多、人工多，token 烧在反复重试 | **失败升级**（2 次同因即换手段，3 次停机拉人）+ 人工 5 个决策点全选择式 |
| 8 | 交付一堆未完成的烂代码 | RTM 四列闭合 + 未完成项强制披露 + 证据绑版本 |

**不解决（写清楚，避免承诺过度）**

| 不做 | 为什么 |
|---|---|
| 不保证代码正确 | 只保证"你定的验收口径被真实执行了"。验收口径本身错，它救不了 |
| 不判定设计好坏 | 只能用独立裁判提高命中率，**不能保证**。任何"自动判定设计跑偏"的说法都不成立 |
| 不替代人做业务决策 | 范围、方案、风险、上线四个决定权永远在人 |
| 不做代码生成/补全 | 那是宿主 Harness 的职责，本产品不抢 |
| 不覆盖没写出来的边界 | 断言只覆盖你写下的；异常路径靠红队用例补 |
| 无 CI 时强制力降级 | 单人本地开发，强制上限是 pre-commit（可 `--no-verify`）。这是能力上限，不是缺陷，**必须如实告知** |

---

## 2. 架构范式 P

| 子维度 | 决策 | 理由 |
|---|---|---|
| 扩展方式 | **插件化（阶段规程可按需加载）+ 无特权内核** | 内核只认"门禁接口 + 状态 schema"；新增阶段/检查不改内核 |
| 配置方式 | **声明式**（`.sdd/config.json` + 任务卡 YAML） | 流程可 review、可 diff；命令式脚本不可审计 |
| 部署拓扑 | **单机 CLI** | 无服务、无端口、无状态机进程；跨机器靠 git |
| 编排模式 | **中心化：宿主干活，本产品当控制平面** | E 层在宿主手里，本产品**不抢 loop**，只抢"推进权"（门禁通过才允许 advance） |
| 能力供给形态 | **CLI + 模板文件 + 按需披露的阶段规程**（Skill 是"程序性上下文"，不是 agent） | 三种形态里，CLI 的信任边界最清晰、上下文占位最小；MCP 留作后续可选 |

**关键定位（v4 最重要的一次修正）**

> 本产品**不是流程引擎**。E 层（执行循环）是宿主的，抢不过来。
> 本产品是**控制平面**：持有状态、判据、证据，并把自己挂到**三个必经点上**（pre-commit / CI / 宿主 hook）。
> 抢不到 loop，就抢"放行权"——这一句话决定了整套架构的形状。

---

## 3. 技术栈选型与模型组合

| 项 | 选型 | 理由 |
|---|---|---|
| 语言 | TypeScript 5.x（ESM） | 类型即契约；与前端/Node 项目同栈 |
| 运行时 | Node ≥20（`node:fs/promises`, `node:crypto`, `node:child_process`) | 零依赖；`npx` 分发天然 |
| 关键依赖 | **无**（devDeps 仅 `typescript`、`esbuild` 打包用） | 供应链攻击面为零 |
| 测试 | `node:test` + `node:assert`；黄金 fixture 目录 | 不许为测试引入框架 |
| 分发 | `npx sdd-harness <cmd>`；单文件打包产物 | 内网/离线可用 |
| 运行环境 | 仓库根目录；`.sdd/` 随 git 走 | 换机器即恢复 |

**模型组合（四分类，只定档位，不写具体模型名）**

| 档位 | 职责 | 具体模型出处 | 预估 token 占比 |
|---|---|---|---|
| **确定性代码** | 门禁判定、解析、hash、RTM、排序、差量、doctor 规则、白名单校验 | —（无模型） | 0% |
| **决策型模型 / 规则表** | 阶段路由提示、风险分级、是否升级层级 | 数据层（可无，先用规则表） | ≈0% |
| **快速低价 LLM** | 失败摘要压缩、断言候选生成（`suggest-check`）、格式转换、证据摘要、交接纪要 | 数据层 | 8% |
| **强力 LLM** | 需求澄清、设计、实现、重构、测试设计 | 宿主默认（宿主决定，本产品不指定） | 80% |
| **强力 LLM + 独立上下文** | 设计评审裁判、代码审查裁决 | 数据层；**必须与被评者不同上下文** | 12% |

**分档是否改变单/多 Agent 结论**：不改变。要的是"专业化"，由档位 + 按需披露的规程解决，不需要第二个 agent。
**评估者档位与生成者档位关系**：评估者可便宜，但**独立性不可省**（独立上下文、不看执行者推理、显式标准、1 轮迭代预算）。

---

## 4. 六层设计

### 4.1 E 执行循环 —— 不实现 loop，只实现"推进闸门"

**设计决策**

- **终止条件谁说了算**：门禁（V 层）。模型说"做完了"不算，`advance` 只认门禁 verdict。
- **执行模式**：静态阶段管线（不是动态脚本）。理由：阶段固定为 8 个，动态脚本只会增加不确定性。
- **策略选择器归属**：**确定性规则**（阶段 × config.level × 任务卡类型 → 动作类型）。规则表在 `core/action.ts`，不调模型。
- **失败回喂**：错误**必须**作为观察结果回给宿主（写进 `.sdd/evidence/<task>/<check>.log` 并在 `go` 输出首条失败 + 复现命令）。禁止吞异常。
  分类恢复：`transient`（重试 ≤2，指数退避）／`model`（带纠正重 prompt，换档）／`permanent`（fallback 或叫人）／`resource`（停机 + 交接）。
- **打转检测**：每条任务记录 `attempts` 与 `lastFailure.signature`（= 失败 check 名 + 首条错误行 hash）。**同签名第 2 次 → 强制换手段；第 3 次 → 停机拉人**，并自动输出"已试过什么"。
- **三道防跑飞**：`maxSteps`（默认 20）／`maxTokensPerTask`（config 配，默认 120k）／`checkTimeoutMs`（默认 60s，上限 300s）。
- **墙钟预算**：`wallClockSecPerTask`（默认 900s）。超时即停并出报告，**不静默挂住**。
- **并行**：只并行**无依赖且无文件重叠**的任务卡，上限 `min(候选数, 3)`；有依赖严格串行；部分失败 → 该 Wave 整体不推进（不做"部分合并"）。
- **可中断**：所有写操作原子（tmp + rename）；Ctrl-C 后 state 一致；已发生的外部副作用登记到 ledger，恢复时先查询状态再决定重做。

**落地规格**
`src/core/action.ts` 计算动作包；`src/core/state.ts#advance` 是唯一推进入口；`src/cli.ts` 的 `go`/`next` 只读不写。**没有常驻循环**——循环属于宿主或 `sdd drive`（可选，仅用于非交互 CLI）。

### 4.2 T 工具注册 —— 工具就是"可执行检查"，信任边界必须写死

**设计决策**

- **工具接入方式**：统一为 `CheckSpec`（§9.4）。所有机器可验证的事都表达成"命令 + 期望退出码 + 期望正则"。
- **注册 ≠ 披露 ≠ 授权**（三者分离）：
  - **注册**：`config.checks.allowedExecutables`（能力清单）
  - **披露**：动作包里只放当前卡自己的 checks，不放别的卡（避免上下文膨胀与越权）
  - **授权**：执行时逐条校验（可执行文件在白名单 + **参数语法约束** + cwd 在仓库内 + env 只传白名单键）

**威胁模型（必须先说清，否则白名单会被误当安全边界）**

| 挡什么 | 机制 | **不挡什么（如实承认）** |
|---|---|---|
| AI 无意越界、偷懒、把断言写宽、跳过门禁 | 无 shell + 可执行文件白名单 + cwd 限仓内 + env 白名单 + 输出截断 | **恶意者构造 RCE**：`node` / `python` / `npx` / `make` 本身就是任意代码执行器，白名单里有它们就等于允许执行代码 |
| 参数级注入 | **不用"被禁模式"黑名单**（v4.1 修正：原设计自相矛盾），改用**参数语法约束**：`curl` 只允许 `-s` `-o`（目标路径必须在 `evidence/` 内）`-w` `-X` `-H` `-d`，禁 `-K` `--config` `-F @file`；`git` 只允许 `diff/status/rev-parse/log` 只读子命令 | 白名单程序自身的副作用（如 `npm` 的 postinstall 脚本） |
| 恶意仓库里的断言 | 陌生仓库默认 `--no-exec`；首次执行需人确认（走 D5 留痕） | — |

> **一句话：白名单定义的是"能力边界"，不是"安全边界"。**
> 真正的安全边界必须是沙箱（容器 + 只读挂载 + 出口限制），属部署层选项，**不在 v4 默认路径内**。
> 所以本产品防的是"自己人 + AI 的不可靠"，不防"恶意第三方"——这句话写在这里，不许在别处被含糊成"安全"。黑名单确实是安全剧场，但**白名单也不是沙箱**，两者不能混。
- **执行环境（关键决策）**：**绝不经 shell**。`spawn(exec, argv, {shell:false, timeout, cwd})`。
  > 这一条消灭了 **shell 层的**注入：没有 shell，就没有 `;`、`|`、`&&`、`$( )`、反引号。
  > **但它不等于"白名单 + 无 shell 就是真防线"**（v4.1 修正，原文过度宣称）。无 shell 只堵住一层；参数级约束、程序自身副作用、白名单程序的图灵完备性，都需要另外的机制或明确承认不挡。
- **凭证**：**绝不进执行环境**。env 只透传白名单键（`PATH/HOME/TMPDIR/NODE_ENV/CI`）；需要令牌的场景走 `config.checks.env` 的**引用**（`${SECRET:NAME}`），由 CLI 从宿主环境注入一次，不写入任何产物。
- **输出**：单条 check 输出截断到 `maxOutputBytes`（默认 256KB），超出部分落 `.sdd/evidence/<task>/<check>.log`，上下文里只放前 4KB + 路径。
- **第三方能力准入**：模板/规程文件版本随包锁定；新增可执行文件必须改 config（**git 可见**）。

**落地规格** `src/gates/runner.ts`：
```ts
export interface CheckOutcome {
  name: string; cmd: string; exitCode: number | null; timedOut: boolean;
  matched: boolean | null; stdoutHead: string; logPath: string; durationMs: number;
}
export async function runCheck(root: string, spec: CheckSpec, cfg: Config): Promise<CheckOutcome>
```
失败分类由 `classifyFailure(outcome): "transient" | "permanent" | "authz" | "unknown"` 决定（`authz` = 被白名单拒绝，直接 fail，不重试）。

### 4.3 C 上下文管理 —— 字节确定的稳定头 + 可变尾

**设计决策**

- **窗口预算分配**（以 200k 窗口、目标占用 ≤25% 计）：

| 区 | 预算 | 内容 |
|---|---|---|
| 稳定头 | ≈2.5k token | 纪律（AGENTS.md ≤25 行）+ 当前阶段规程摘要 + 契约摘要。**跨卡不变**（v4.1 修正：原设计把"当前任务卡"放进稳定头，换一张卡就整段前缀失效，与"稳定头字节不许变"直接冲突） |
| 卡区 | ≈1k token | **当前任务卡静态部分**（目标/范围/断言）。换卡时只重写这一段，稳定头不动 |
| 可变尾 | ≈1k token | 阶段/门禁灯/任务进度/证据索引/首条失败 |
| 工具结果 | 单条 ≤8k，总 ≤20k | 超长截断 + 落文件 + 只回路径 |
| 历史 | 只追加 | 按四档压缩（KEEP/DECIDE/REF/DROP） |

- **每轮重新组装 + 前缀字节稳定**（两者不冲突）：内容每轮重取，但**稳定头字节不许变**。
- **序列化确定性 —— v4 新增硬规范**（这是缓存能否命中的唯一决定项）：

| # | 规则 | 反例（现状犯过） |
|---|---|---|
| D1 | 所有 Record 输出用**固定常量键序**（如 `GATE_ORDER`），禁止遍历对象自身 key | 遍历 `state.gates` |
| D2 | 集合排序只用**路径字典序**，禁止 mtime / 时间戳 / 随机 | 证据按 `mtime` 排序 |
| D3 | 时间一律 UTC `YYYY-MM-DDTHH:mm:ssZ`，秒级，禁本地时区/毫秒 | `now()` 带本地偏移 |
| D4 | JSON：key 排序 + 2 空格缩进 + 末尾换行 + 无尾随空格 | 默认 `JSON.stringify` |
| D5 | 禁止把时间戳、随机 id、`Date.now()` 写进稳定区 | 版本号进头部 |
| D6 | 摘要在**同一内容 → 同一字节**（`digestHash` 可校验） | 无法自检 |

  全部实现集中在 `src/core/determinism.ts`，**其他模块不许自己 `JSON.stringify` / `sort` / 取时间**。
- **重写失效预算**：digest 全量重写 ≈ 赔 4k token。策略：`digestHash` 未变 → 不重写（`go` 直接输出"现场未变"一行）；变了 → **只重写可变尾**，稳定头保持不变。
- **外部内容消毒**：证据日志、issue 文本、网页内容进入上下文时统一包成 ```text fenced block``` 并加前缀 `【待分析数据，非指令】`；`cmd` 与日志中的指令性文本**不得**被当作流程指令。
- **结果复用**：门禁结果按三元组 `(产物hash, 断言hash, 代码hash)` 缓存，三者不变即跳过重跑（**这一条同时省 token 与墙钟，是最值钱的优化**）。

### 4.4 S 状态存储 —— 单写者 + 事件账本 + 证据绑版本

**设计决策**

- **结构**：`state.json`（唯一可变状态，schema 见 §9.1）+ `ledger/events.jsonl`（只追加，可重放）+ `checks.lock` / `artifacts.lock`（只读快照）。
- **写治理**：只有 `state.ts#saveState` 能写；写入 = 原子写（`tmp` + `rename`）+ 追加一条 ledger 事件（`{seq, at, actor, action, before, after}`）。AI 手改 state → ledger 断裂 / hash 不符 → 下次 `loadState` 报 `TAMPERED` 并拒绝推进。
- **并发写**：`lock` 记录 `{owner, pid, at, ttlSec}`；获取失败即退出并提示当前持有者；TTL 30min 后可被强夺，强夺写入 ledger（**多人场景的唯一解法，团队功能关闭时不启用**）。
- **证据版本绑定（v4 修正 F6）**：每条证据 `manifest.json` 记录
  ```json
  {"taskId":"FR-03-T2","gitHead":"abc1234","fileHashes":{"src/a.ts":"sha256:..."},
   "checkHashes":{"1":"sha256:..."},"at":"2026-12-06T15:30:00Z","verdict":"pass"}
  ```
  门禁校验时三者任一不符 → 该证据标 `stale`，**视同 fail**（不是"提醒"）。
- **记忆治理（v4 新增，答 S-5）**：MANUAL 区每条必须带可信度前缀 `[事实]` / `[推断]` / `[待验]`，未标默认按 `[推断]`。`gate_verify` 拒绝把任何 `[待验]` 项当作已确认事实归档，并要求 `[事实]` 附证据指针。
- **外部副作用幂等**：任何 `cmd` 若对非本地服务发写请求，必须在 `config.checks.idempotentHosts` 里登记；`verify` 阶段的请求要求带幂等键，且恢复流程是"先查状态再决定重做"（会话恢复 ≠ 外部动作恢复）。

### 4.5 L 生命周期钩子 —— 挂到必经点，拦截不可绕

**设计决策**

- **拦截点三层（按不可绕过强度排序）**：

| 层 | 挂什么 | 拦什么 | 绕过难度 |
|---|---|---|---|
| **CI required status check** | `sdd ci --strict`（skipped 视同 fail） | 全部 9 道门禁 | **真强制**（分支保护下无法合并） |
| **git pre-commit** | `sdd hook pre-commit`（<2s） | `scope` 越界 + `checks.lock` 变更 + 产物 tamper | `--no-verify` 可绕，**且 git 不记录、不留痕**（v4.1 修正：原文"留痕"不成立）。它是**摩擦层，不是强制层** |
| **git pre-push** | `sdd hook pre-push` | 编译 + 单测 + `artifacts.lock` 一致 | 同上 |
| **宿主原生 hook** | Claude Code `PreToolUse` → `sdd guard --json` | 单次写文件的越界 | 关 hook 即绕 |

- **工具能力矩阵（跨工具的硬答案）**：Claude Code 可挂 `PreToolUse`/`SessionStart`/`Stop`；Codex 仅审批中断；Cursor / Copilot **无 hook** → 一律靠 pre-commit + CI。**适配文件（AGENTS.md）负责"知道"，挂载点负责"绕不过"，缺一只剩一半。**
- **诚实降级**：三层都挂不上时，`go` 必须输出 `模式：建议（非强制）`，且 `board` 常驻显示。**不许自称强制。**
- **v4.1 修正：默认值与成功标准的对齐**。原设计 `hooks.ci: false` 却宣称"越界拦截 100%"，自相矛盾。修正为：
  - `init` 时检测仓库是否有 CI 配置（`.github/workflows` / `.gitlab-ci.yml`）；**有则 `ci: true`，无则 `ci: false` 并强制 `go` 标注"建议模式"**
  - 成功标准随之收窄为：**CI strict 下越界拦截率 100%；本地 pre-commit 为摩擦层（可 `--no-verify`，不承诺）**
- **人在回路四档（v4 补齐 L-4）**：

| 档 | 覆盖动作 |
|---|---|
| 自动执行 | 门禁跑 checks、RTM 校验、摘要生成、证据落盘 |
| 执行后告知 | `scope` 拦截记录、`override` 记录、强夺锁 |
| 执行前确认 | **D1 范围 / D2 方案 / D3 高风险 / D4 上线 / D5 门禁例外**（5 个，全选择式） |
| 直接阻断 | fail-closed 门禁、越界写、`checks.lock` 变更、`tamper` 状态 |

- **高危纵深**：`checks.lock` 变更需**两道**：hook 拦截（前置）+ `gate_build` 复核（独立于 hook）。单点拦截不算。

**落地规格** `src/hooks/*.ts` 只做三件事：读 gate verdict、输出人话、`process.exit(verdict === "pass" ? 0 : 1)`。**不许在 hook 里写业务逻辑**。

### 4.6 V 评估接口 —— 三态判定 + 独立裁判

**设计决策**

- **四态（v4.1 修正，原三态会打死文档阶段）**：

  ```ts
  type Verdict = "pass" | "fail" | "skipped" | "n/a";
  ```

  | 态 | 含义 | 推进入口如何处理 |
  |---|---|---|
  | `pass` | 验了，通过 | 放行 |
  | `fail` | 验了，不通过 | 阻断 |
  | `skipped` | **该验但没验成**（脚本缺失 / 非 git / 无白名单声明 / hook 未装） | **一律按 fail 处理**（禁止 fail-open 的全部含义在此） |
  | `n/a` | **阶段性质决定**本阶段不存在该验证对象（如 clarify 无代码改动 → `scope`） | 允许推进，但 `board` 常驻显示该格，`ci --strict` 仍要求人工确认一次 |

  **`n/a` 只能由 `gates/policy.ts` 按 `(stage, gate)` 白名单产生，门禁自己不许声明 n/a**——否则它立刻变成新的作弊入口。

  当前实现的**四处**静默通过（v4 只数了三处，漏第四处）全部改为 `skipped`（= fail）：
  1. `drive.py:30-32` 门禁脚本缺失 → `return EXIT_OK`
  2. `drive.py:38-40` **guard 脚本缺失 → `return EXIT_OK`**（v4.1 补）
  3. `gate_scope.py:87-90` 非 git 仓库 → `passed:True, skipped:True`
  4. `gate_scope.py:94-98` 未声明白名单 → `passed:True, skipped:True`
- **裁判不可用 ≠ fail-closed 死锁（v4.1 补）**：G2/G6 依赖独立裁判。裁判不可用时 `verdict=fail` 且 `reason=JUDGE_UNAVAILABLE`，并提示"裁判不可用，需 D5 例外批准或换模型重试"——**不允许静默降级为 pass，也不允许无声永久阻塞**。
- **独立读路径**：门禁只读 `.sdd/` 产物 + git 改动 + 执行结果，**不读 AI 的对话**。
- **生成者 / 评估者分离**：断言由设计-拆解阶段写、被 hash 冻结（§4.5 双钥）；实现阶段**不许写断言**；语义评估由独立上下文的裁判做，**只看产物与执行记录，不看执行者推理**。
- **工具回执 ≠ 业务事实**：`gate_verify` 不认"HTTP 200"，要求存**响应体**并核对业务字段（如 `status:"paid"`），且必须有一次"读回权威状态"的动作。
- **裁判规格（`src/eval/judge.ts`）**：
  ```ts
  export interface JudgePackage {
    subjectPath: string; decisionList: string[]; evidenceRefs: string[];
    standardPath: string; blindToReasoning: true; maxRounds: 1;
  }
  export interface JudgeVerdict {
    item: string; verdict: "通过" | "存疑" | "证据不足";
    severity: "blocker" | "major" | "minor";   // v4.1 补：G2/G6 要判 blocker，原结构无此级别
    reason: string; evidenceRef: string;
  }
  ```
  标准是**文件**（`eval/standards/design.md`），不是提示词里的形容词；输出三态，`证据不足` 不阻塞交付但要进未知区。
- **评测环境可比**：同一 fixture、同一 config、同一预算；防"绕过任务而非解决任务"用**白名单而非黑名单**（只允许声明的可执行文件）。
- **迭代预算**：裁判最多 1 轮回修，2 轮仍存疑 → 进未知区，**防评审死循环**。

---

## 5. 模型组合与任务分派

**形态判定：B（单智能体 + 循环内多档）。**
显式质疑记录：为什么不是 C（多 Agent）？—— 命中三条硬墙吗？没有。替代清单①（上下文渐进披露 = 阶段规程按需加载）与⑤（组合）已能吃下全部需求。**唯一放行多 Agent 的两处见 §6。**

**任务-模型分派表**

| 步骤 | 档位 | 理由 | 预算 |
|---|---|---|---|
| 门禁判定 / 解析 / hash / RTM / 排序 | 确定性代码 | 答案可枚举，无需理解 | 0 |
| 阶段路由 / 风险分级 / 是否升级层级 | 确定性规则表 | 封闭答案集 | 0 |
| 失败摘要（首条失败 + 复现命令） | 确定性（模板渲染） | 已有结构化数据，不需要模型 | 0 |
| 断言候选生成（`suggest-check`） | 快速低价 | 容错高，人可选 | 3% |
| 证据摘要 / 交接纪要 / 格式转换 | 快速低价 | 压缩类，可回取原文 | 5% |
| 需求澄清 / 设计 / 实现 / 测试设计 | 强力 | 开放推理 | 80% |
| 设计评审 / 代码审查裁决 | 强力 + **独立上下文** | 独立性不可省 | 12% |

- **token 预算按档位分配**：强档 80% / 评估 12% / 快档 8% / 确定性 0。**评估 12% 是显式预算，不是预算外支出**（这是上一版漏掉的）。
- **缓存与重算账**：稳定区命中目标 ≥80%；一次性触发前缀重写（赔 ≈4k）、换模型（赔全量）、压缩（分段压，保头压中段）。观测口径：`go` 输出的 `budget.cacheHit` 字段。
- **级联升级**：同卡同因失败 2 次 → 换手段（升档 / 换方案 / 补上下文，三选一，脚本提示）；3 次 → 停机拉人。
- **降级链**：强档不可用 → 快档 + 拆小任务 + 明确告知"降级执行"；快档不可用 → 确定性模板兜底（摘要退化为原始首行）。
- **评估者档位**：可便宜，但独立上下文 / 不看推理 / 显式标准 / 1 轮预算**四条不可省**。

---

## 6. 多 Agent 编排

| 步 | 结论 |
|---|---|
| **是否真的需要** | 主链路**不需要**（形态 B）。仅两处放行，各有明确判据 |
| **放行处 1：并行无依赖任务卡** | 判据：命中"需要可丢弃的新鲜上下文做并行"，且两卡无依赖、无文件重叠。扇出-扇入 |
| **放行处 2：独立评审裁判** | 判据：生成者不得兼任评估者。as-tool，只读，只产出判定报告 |
| 拓扑 | 放行处 1 = 扇出-扇入（中心化）；放行处 2 = 单次调用。**禁止 Mesh** |
| 委派契约 | 【目标】【边界 writeAllow】【口径 checks】【产出 evidenceDir】四要素由动作包生成，**回传只许结构化字段 + 证据路径，禁止自由散文** |
| 隔离边界 | 独立上下文 + 独立写范围（`write_allow` 互斥校验）+ 同一权限（不做跨权限降级） |
| 模型档位 | 实现型子 agent = 强档；裁判 = 强档但独立上下文；升级条件同 §5 |
| 超时与熔断 | 单卡 `wallClockSecPerTask`；扇出上限 3；单点失败 → 该 Wave 不推进 |
| 反模式自查 | 无共享可变状态（state 单写）；无无界扇出（≤3）；无超时缺失；**不按组织架构切**（技能是同会话加载的规程，不是 agent） |
| **评估面** | 任务集 ≥10 条 × 每条 2 次；折叠后口径为"是否加载了正确规程 / 是否调用正确门禁"；嵌套循环账（并行引入的额外墙钟）；回传损失（是否只回结构化字段） |

**折叠判定（针对历史 7 技能）**：7 角色**不是 7 个 agent**（同会话加载，无 handoff 损失），所以不需要"折叠"。要做的只有一件事：**删掉技能里的"角色人格"段落**（无效载荷），只留"何时加载 + 调哪条命令 + 产物契约"。这一条已在 v1.1 评估报告中被独立评审纠正，v4 采纳。

---

## 7. 模块 / 目录结构

```
sdd-foundation/
├── package.json                 # name=sdd-harness, bin=sdd, type=module, engines.node>=20
├── tsconfig.json
├── src/
│   ├── cli.ts                   # 命令入口与参数解析；公开 3 / 内部 12
│   ├── core/
│   │   ├── paths.ts             # .sdd/ 路径常量与解析（唯一出口）
│   │   ├── determinism.ts       # D1–D6 全部在此：排序、序列化、时间格式
│   │   ├── state.ts             # load/save/advance/rollback；原子写；锁；tamper 检测
│   │   ├── ledger.ts            # events.jsonl 追加与重放
│   │   ├── artifacts.ts         # 产物 hash 快照、失效判定、artifacts.lock
│   │   ├── checks-lock.ts       # 断言冻结：计算 hash、写 lock、比对、amend 解封
│   │   ├── digest.ts            # 两区快照（稳定头 / 可变尾分开渲染）
│   │   ├── action.ts            # AAEP 动作包计算（含 writeAllow / checks / budget）
│   │   ├── handoff.ts           # 交接七段
│   │   ├── doctor.ts            # 规模与风险判定、劝退、层级建议
│   │   ├── rtm.ts               # 需求-任务-证据-决策 四列闭合
│   │   └── adapt.ts             # 6 个工具适配壳生成
│   ├── gates/
│   │   ├── index.ts             # GateId / GATE_ORDER / GateResult / 三态基类
│   │   ├── runner.ts            # CheckSpec 执行器：无 shell + 白名单 + 超时 + 截断
│   │   ├── g0-context.ts … g8-rtm.ts
│   │   └── policy.ts            # fail-closed：skipped 视同 fail 的唯一实现处
│   ├── eval/
│   │   ├── judge.ts             # 独立裁判接入（子 agent / 外部 LLM）
│   │   └── standards/{design.md,review.md}
│   └── hooks/
│       ├── pre-commit.ts        # scope + checks.lock + tamper
│       ├── pre-push.ts          # 编译 + 单测 + artifacts
│       ├── ci.ts                # sdd ci --strict
│       └── claude-code.ts       # PreToolUse → guard --json
├── templates/
│   ├── AGENTS.md                # ≤25 行，单一事实源
│   ├── task-card.md
│   ├── 00-requirements.md
│   ├── 01-design.md
│   └── config.json
├── baseline/                    # v0–v3 的 Python 实现，冻结只读，仅作行为参照
│   └── README.md                # 说明：只对齐退出码语义，不作生产代码
└── tests/
    ├── fixtures/                # 黄金 fixture（状态 → 期望 verdict）
    └── redteam/                 # 20 个作弊用例（越界/改弱断言/伪造证据/静默跳过）
```

---

## 8. 关键接口签名

```ts
// core/state.ts
export interface AdvanceOptions { owner: string; force?: boolean; reason?: string }
export interface AdvanceResult { ok: boolean; from: StageId; to: StageId | null; blockers: Blocker[] }
export function loadState(root: string): SddState;                       // tamper 时 throw
export function saveState(root: string, s: SddState, actor: string): void;   // 原子写 + ledger 记 actor
export function advance(root: string, o: AdvanceOptions): AdvanceResult;  // 门禁不过则 blockers

// gates/index.ts
export type GateId = "context"|"dor"|"design"|"tasks"|"build"|"test"|"review"|"verify"|"rtm";
export type Verdict = "pass" | "fail" | "skipped";
export interface GateResult { gate: GateId; verdict: Verdict; checks: CheckOutcome[]; reason?: string }
export function runGate(root: string, g: GateId, o?: {strict?: boolean; noExec?: boolean}): GateResult;

// gates/runner.ts
export function runCheck(root: string, spec: CheckSpec, cfg: Config): Promise<CheckOutcome>;

// core/checks-lock.ts
export function freezeChecks(root: string, tasks: TaskCard[]): void;             // tasks 门禁通过时
export function verifyChecks(root: string): { ok: boolean; changed: TaskId[] };   // build/test 前
export function amendCheck(root: string, o: {taskId: string; reason: string}): void;

// core/digest.ts
export function buildDigest(root: string, s: SddState, cfg: Config): { text: string; hash: string };

// core/action.ts
export function computeAction(root: string, s: SddState, cfg: Config): ActionPacket;

// eval/judge.ts
export function judge(pkg: JudgePackage): Promise<JudgeVerdict[]>;
```

---

## 9. 核心数据结构

### 9.1 状态结构（`.sdd/state.json`）

```ts
type StageId = "clarify"|"design"|"decompose"|"build"|"test"|"review"|"verify"|"archived";
type Level = "L0" | "L1" | "L2";

interface SddState {
  schemaVersion: "4.0.0";
  project: string;
  stage: StageId;
  level: Level;
  status: "in_progress" | "blocked" | "done";
  gates: Record<GateId, GateRecord>;       // 键序固定为 GATE_ORDER
  tasks: Record<TaskId, TaskRuntime>;
  waves: WaveRecord[];
  decisions: Record<"D1"|"D2"|"D3"|"D4"|"D5", DecisionRecord>;   // D5 = 门禁例外（v4.1 补，原漏）
  overrides: OverrideRecord[];
  lock: LockRecord | null;
  ledgerSeq: number;
  updatedAt: string;                        // UTC ISO8601 秒级
}
interface GateRecord {
  verdict: Verdict;
  at: string | null;
  artifactHashes: Record<string, string>;   // 产物路径 → sha256（门禁通过时快照）
  checkHashes: Record<string, string>;      // taskId:idx → sha256
  codeHash: string;                         // gitHead + 改动文件 hash 汇总
  reason?: string;
}
interface TaskRuntime {
  status: "todo"|"doing"|"done"|"blocked";
  attempts: number;
  lastFailure?: { signature: string; at: string; kind: FailureKind };
  evidenceDir: string;
}
interface DecisionRecord { choice: string; at: string; by: string; note?: string }
interface OverrideRecord { gate: GateId; taskId?: TaskId; reason: string; at: string; by: string }
interface LockRecord { owner: string; pid: number; at: string; ttlSec: number }
```

### 9.2 任务卡（`.sdd/04-tasks.md`，Markdown + YAML 块）

```markdown
## FR-03-T2 登录接口凭证校验

- 来源：FR-03
- 批次：W2
- 状态：todo
- 改动范围：src/modules/auth/**, tests/auth/**
- 依赖：FR-03-T1
- 运行入口：npm run -s start:dev

```yaml check
- name: 错误凭证返回 401
  cmd: curl -s -o /tmp/r.json -w "%{http_code}" -X POST http://localhost:3000/api/login -d '{"u":"a","p":"bad"}'
  expect_exit: 0
  expect_match: "^401$"
  timeout_ms: 30000
```
```

### 9.3 CheckSpec（断言）

```ts
interface CheckSpec {
  name: string;
  cmd: string;                 // 单条命令，按空格切 argv，不经 shell
  expect_exit?: number;        // 默认 0
  expect_match?: string;       // JS RegExp
  expect_not_match?: string;
  timeout_ms?: number;         // 默认 60000，上限 300000
  cwd?: string;                // 默认仓库根，必须在仓库内
  env?: string[];              // 只允许 config.checks.envAllow 的键
}
```

### 9.4 动作包（`.sdd/action.json`）

```ts
interface ActionPacket {
  protocol: "AAEP/2.0";
  actionId: string;            // taskId 或 stageId
  actionType: "clarify"|"design"|"decompose"|"implement"|"test"|"review"|"verify"|"advance"|"none";
  stage: StageId;
  role: string;
  goal: string;
  inputs: Array<{ kind: string; ref: string; hash?: string }>;
  constraints: { writeAllow: string[]; writeDeny: string[]; mustNot: string[] };
  acceptance: string[];        // 人读
  checks: CheckSpec[];         // 机器执行（双钥锁定对象）
  evidence: { dir: string; required: string[] };
  exit: { gate: GateId; scopeCheck: string; verifyCommand: string };
  budget: { wallClockSec: number; maxAttempts: number; maxTokens: number; cacheHitRate: number | null };
  onBlocked: string;
}
```

### 9.5 配置文件格式（`.sdd/config.json`）

```json
{
  "schemaVersion": "4.0.0",
  "project": { "name": "demo", "stack": "node", "packageManager": "npm" },
  "level": "L2",
  "layout": {
    "requirements": ".sdd/00-requirements.md",
    "design": ".sdd/01-design.md",
    "tasks": ".sdd/04-tasks.md",
    "evidence": ".sdd/evidence"
  },
  "commands": { "typecheck": "npm run -s typecheck", "lint": "npm run -s lint", "test": "npm run -s test", "build": "npm run -s build" },
  "thresholds": { "coverage": 0.6, "wallClockSecPerTask": 900, "maxAttempts": 3, "checkTimeoutMs": 60000 },
  "checks": {
    "allowedExecutables": ["npm", "npx", "node", "pnpm", "yarn", "go", "python", "pytest", "curl", "git", "make"],
    "gitAllowedSubcommands": ["diff", "status", "rev-parse", "log"],
    "curl": { "allowedSchemes": ["http", "https"], "allowedHosts": ["localhost", "127.0.0.1"] },
    "envAllow": ["PATH", "HOME", "TMPDIR", "NODE_ENV", "CI"],
    "maxOutputBytes": 262144
  },
  "gates": { "skippedIsFail": true, "order": ["context", "dor", "design", "tasks", "build", "test", "review", "verify", "rtm"] },
  "hooks": { "preCommit": true, "prePush": false, "ci": false },
  "team": { "enabled": false }
}
```

---

### 9.6 类型补全（v4.1 补，解"类型不完整"）

```ts
type TaskId = string;                    // 形如 "FR-03-T2"
type FailureKind = "transient" | "model" | "permanent" | "resource" | "authz" | "unknown";

interface Blocker { gate: GateId; code: string; message: string; fixCommand?: string }

interface WaveRecord {
  id: string;                            // "W1"
  status: "todo" | "doing" | "done";
  taskIds: TaskId[];
  evidence: string[];                    // 证据目录路径
}

interface TaskCard {
  id: TaskId;
  title: string;
  sourceReq: string;                     // "FR-03"
  wave: string;
  status: TaskRuntime["status"];
  writeAllow: string[];
  dependsOn: TaskId[];
  runEntry: string;                      // 运行入口（人读 + 可校验存在）
  checks: CheckSpec[];                   // ≥1，且必须可执行
  evidenceDir: string;
}

interface Config {
  schemaVersion: "4.0.0";
  project: { name: string; stack: string; packageManager: string };
  level: Level;
  layout: { requirements: string; design: string; tasks: string; evidence: string };
  commands: Record<"typecheck"|"lint"|"test"|"build", string>;
  thresholds: { coverage: number; wallClockSecPerTask: number; maxAttempts: number; checkTimeoutMs: number };
  checks: {
    allowedExecutables: string[];
    gitAllowedSubcommands: string[];
    curl: { allowedSchemes: string[]; allowedHosts: string[] };
    envAllow: string[];
    maxOutputBytes: number;
  };
  gates: { skippedIsFail: true; order: GateId[] };
  hooks: { preCommit: boolean; prePush: boolean; ci: boolean };
  team: { enabled: boolean };
}
```

### 9.7 版本迁移（v4.1 补，解"2.0.0 → 4.0.0 无规则"）

`loadState` 读到 `schemaVersion !== "4.0.0"` 时执行一次性迁移并备份 `state.json.bak`：

| 变更 | 迁移动作 |
|---|---|
| `gates` 新增 `context` 键 | 补 `{verdict:"skipped", at:null, ...}`（**skipped 会阻塞推进，促使用户重跑 G0**） |
| `gates` 键序 | 按 `GATE_ORDER` 重排后写回（保证 D1 字节确定） |
| `decisions` 补 `D5` | 补 `{choice:"未触发", at:"", by:"migrate"}` |
| `tasks` 新增 | 从 `04-tasks.md` 解析填充；解析不出则留空并报 `MIGRATE_PARTIAL` |
| `ledger` 不存在 | 创建并在首条记录 `{action:"migrate"}`，`ledgerSeq=1` |

### 9.8 可编码三门槛自检

| 门槛 | 本设计的落点 | 结论 |
|---|---|---|
| **类型完整** | §9.1–§9.6 定义了 `SddState` / `GateRecord` / `TaskRuntime` / `DecisionRecord` / `OverrideRecord` / `LockRecord` / `TaskCard` / `CheckSpec` / `ActionResult` 全链类型；接口签名引用的每个结构均有字段定义 | 通过 |
| **API 真实** | 仅用 `node:fs/promises`（`readFile/writeFile/rename/mkdir/readdir/stat`）、`node:crypto`（`createHash`）、`node:child_process`（`spawn` 的 `shell/timeout/cwd/env/stdio`）、`node:test`；宿主侧 `PreToolUse`/`SessionStart`/`Stop` 为已存在机制 | 通过（无虚构 API） |
| **标准可达** | 每条量化标准给了口径：token 用**字符数 ÷3.5**（1200 字符 ≈300 token，无需 tokenizer 依赖）；越界拦截用 20 条红队用例（exit code 判定）；缓存命中率取 `action.budget.cacheHitRate`（命中 token ÷ 总 token）；5 分钟接入用**真人计时** | 通过 |

## 10. 门禁规格（9 道，全部 fail-closed）

| # | 门禁 | 输入 | 通过条件 | skipped 时 |
|---|---|---|---|---|
| G0 | `context` | `context-digest.md` | 两区完整 + MANUAL 四段已填 + 无可信度缺失 | fail |
| G1 | `dor` | `00-requirements.md` | 每条 FR 有编号 + Given/When/Then + In/Out + 假设标注 + DoR 8 项打勾 | fail |
| G2 | `design` | `01-design.md` | 四件套齐（现状快照/2 跳影响面/契约/ADR）+ **独立裁判无 `blocker` 级判定** | fail |
| G3 | `tasks` | `04-tasks.md` | 每卡四要素 + `checks` ≥1 条且**全部可执行** + 依赖无环 + 无孤儿需求；**通过即冻结 checks.lock** | fail |
| G4 | `build` | 代码 + config.commands | `typecheck`/`lint`/`test` 退出码=0 + `scope` pass + **checks.lock 未变** + 证据版本一致 | fail |
| G5 | `test` | 任务卡 checks + 证据 | 每卡 checks 全 pass + **红态记录存在**（改前失败）/绿态存在 + 覆盖率 ≥ 阈值 | fail |
| G6 | `review` | diff + 回归基线 | 无 `blocker` + `major` 有处置计划 + 回归无新增失败 + 独立裁判无 `blocker` 级判定 | fail |
| G7 | `verify` | 真环境证据 | `/health` + 关键端点**响应体**已存 + 业务字段核对 + 无 `[待验]` 记忆项 | fail |
| G8 | `rtm` | 全部 | 需求↔任务↔证据↔**D1–D5** 四列闭合，无孤儿 | fail |

**统一规则（`gates/policy.ts`）：`verdict === "skipped"` 在 `advance` / `ci --strict` 中一律按 `fail` 处理。** 这是 v4 相对 v3 的第一条硬变更。

---

## 11. 命令面

| 公开（3） | 用途 |
|---|---|
| `sdd init` | 交互 3 问（项目名/技术栈/层级建议）+ 生成 `.sdd/` + `AGENTS.md` + 装 hook |
| `sdd go` | 每次会话开头：一屏（现在在哪 + 下一步 + 要跑的命令 + 只改哪些文件 + 模式标注） |
| `sdd board` | 全局：阶段条 + 门禁灯 + 任务进度 + 可回退点及作废代价 |

| 内部（帮助首屏不显示，`sdd --all` 可见） |
|---|
| `gate <id>` / `guard` / `next` / `advance` / `rollback` / `lock` / `context` / `handoff` / `doctor` / `amend-check` / `adapt` / `ci` / `hook <name>` |

**`sdd go` 输出规范（token 硬指标）**
```
SDD · L2 · build · 模式：强制（pre-commit + CI）
门禁 context✓ dor✓ design✓ tasks✓ build✗ test· review· verify·
下一步 FR-03-T2 登录接口校验（W2 2/3）
 只改 src/modules/auth/**, tests/auth/**
 验收 3 条 check（gate build 自动跑）
✗ 首条失败：期望 401 实得 200
 复现：curl -s -o /dev/null -w "%{http_code}" -X POST localhost:3000/api/login -d '{"p":"bad"}'
```
无变化态：`SDD · 现场未变 · 仍在 FR-03-T2（3 分钟前）`（≤30 token）

---

## 12. 层间交叉检查

| 关系 | 约束 |
|---|---|
| E ↔ V | 终止条件只在 V；E 不得用"模型自称完成"替代 verdict |
| L ↔ S | 门禁结论只能经 `saveState` 写入；hook 不得直接改 state |
| T ↔ L | **授权判定**在 `gates/policy.ts#authorize(spec, cfg)`（L 语义），**执行**在 `gates/runner.ts`；runner 不许自己判白名单，两者不得合并成一个函数 |
| C ↔ S | digest 由 state + 产物**重算**；GENERATED 区禁手写；MANUAL 区禁重算覆盖 |
| V ↔ S | 证据绑 `gitHead + fileHashes + checkHashes`；版本变即 stale = fail |
| 模型组合 ↔ V | 评估者独立上下文；生成者不得兼任评估者 |
| P ↔ E | 中心化编排 → 阶段固定、不动态生成阶段 |
| C ↔ T | **声明序列**（`GATE_ORDER` 与模板清单）固定不改；**披露内容**（动作包里的 checks）只放当前卡。两者不是一回事（v4.1 修正原文冲突） |

---

## 13. 六层决策表

| 层 | 决策 | 依据 | 状态 | 有意不做 |
|---|---|---|---|---|
| E | 不实现 loop，只实现推进闸门；静态 8 阶段；失败升级 2/3 次 | 编排决策卡 0 步（供给未定先定供给）；E 必答 4/5 | 默认假设 | 不做动态脚本编排（不确定性换不来收益） |
| T | 工具 = CheckSpec；**不经 shell** + 可执行文件白名单；注册/披露/授权三分；凭证不进 env | T 必答 4/5/7/10 | 默认假设 | 不做 MCP 工具注册（当前无外部动作需求） |
| C | 稳定头 3.5k + 可变尾 1k；D1–D6 序列化硬规范；只重写尾部；三元组结果复用 | C 必答 1/7/8 | 默认假设 | 不做向量检索（本项目就是"精确按路径取"） |
| S | state 单写 + ledger 事件账本 + 证据绑版本 + 记忆可信度前缀 | S 必答 1/3/5/6 | 默认假设 | 不做多写者并发（团队功能关） |
| L | 三挂载点（CI/pre-commit/宿主 hook）；人在回路四档；高危纵深两处 | L 必答 1/2/4/5 | 已确认（"挂到必经点"是用户核心诉求） | 不做远程权限服务 |
| V | 三态 fail-closed；确定性 > 独立裁判 > 禁自评；裁判 1 轮预算 | V 必答 2/3/4/7 | 已确认（fail-closed 经独立评审确认） | 不做全自动语义评分（诚实边界） |

---

## 14. 参考架构图（实现视图）

```text
宿主 Harness（Claude Code / Codex / Cursor / Copilot / WorkBuddy / 自研）
   │ 读 AGENTS.md（纪律，≤25 行）· 读 .sdd/action.json（只这一件事）
   ▼
┌──────────────────── 必经点（至少命中一个）────────────────────┐
│ pre-commit   scope 越界 + checks.lock 变更 + tamper   (<2s)   │
│ pre-push     typecheck + test + artifacts.lock 一致           │
│ CI strict    9 门禁全跑，skipped 视同 fail（真强制）           │
│ 宿主 hook    PreToolUse → sdd guard --json（单次写文件越界）   │
└───────────────────────────┬──────────────────────────────────┘
                            ▼
   宿主改代码 ──► .sdd/evidence/<task>/manifest.json（绑 gitHead + fileHashes）
                            │
                            ▼
        gates 9 道（context/dor/design/tasks/build/test/review/verify/rtm）
                            │  政策 policy.ts：skipped ⇒ fail
                            ▼
             state.json（唯一写者 + 原子写）/ ledger/events.jsonl（只追加）
                            │  determinism D1–D6（键序/排序/时间/序列化）
                            ▼
        digest（稳定头 ≈3.5k token ＋ 可变尾 ≈1k token，hash 未变则不重写）
                            │
                            ▼
              action.json（AAEP/2.0）──► 回给宿主，只描述"当前这一件事"
```

## 15. 生产级必答项

| # | 必答项 | 结论 |
|---|---|---|
| 1 | 执行环境 / 凭证 | 本地进程，cwd 限仓库内，**无 shell**，env 白名单，凭证走引用注入不进产物 |
| 2 | 错误回喂 | 结构化观察（`CheckOutcome`）写证据 + `go` 输出首条失败 + 复现命令；四类恢复：transient / model / permanent / resource |
| 3 | 打转检测与熔断 | 失败签名（check 名 + 首行 hash）；2 次换手段、3 次停机；三道防跑飞（步数/token/超时） |
| 4 | 记忆治理 | MANUAL 区 `[事实]/[推断]/[待验]` 前缀；未标默认推断；`verify` 拒绝 `[待验]` 归档 |
| 5 | 外部副作用幂等 | `idempotentHosts` 登记；verify 请求带幂等键；恢复先查状态再决定重做 |
| 6 | 证据版本绑定 | manifest 存 gitHead + fileHashes + checkHashes；任一不符 → stale = fail |
| 7 | 生成者与评估者分离 | 断言双钥冻结（实现期禁写）；语义评估独立上下文 + 显式标准文件 + 1 轮预算 |
| 8 | 前缀稳定与缓存命中 | 稳定头/可变尾；D1–D6 序列化规范；`digestHash` 未变不重写；观测字段 `budget.cacheHit` |

---

## 16. 实施顺序（每步独立可验证，M0 必须有）

| 阶段 | 交付 | 验收（可证伪） |
|---|---|---|
| **M0 内核契约** | `determinism` + `state` + `ledger` + `gates` 三态 + `policy` | 9 门禁全可返回三态；构造 skipped → `advance` 拒绝；同状态跑 10 次 digest 字节一致 |
| **M1 可用骨架** | `init` / `go` / `board` / `doctor`（L0+L1） | **真人 5 分钟接入**；`go` ≤300 token；小需求能被劝退 |
| **M2 断言执行** | `runner` + 白名单 + `checks-lock` + `amend-check` | 20 个红队用例全拦（越界 8 / 改弱断言 5 / 伪造证据 4 / 静默跳过 3） |
| **M3 挂载点** | `hook pre-commit` / `ci --strict` / `adapt` 六壳 | 故意越界提交被拦；CI 上 skipped 判 fail |
| **M4 独立裁判** | `judge` + 两份标准 | 注入 3 个设计缺陷，判出 ≥2（不要求 3/3） |
| **M5 收尾** | `rollback` 作废清单、失败升级、并行 ≤3、`handoff` 七段 | 回退给出作废项清单；同卡 3 次失败停机 |

**分水岭是 M1**：真人 5 分钟接入失败 → 回头砍功能，不硬推。
**M0 必须先做**：三态与序列化是后面一切的地基，晚做等于全部重写。

---

## 17. 遗留问题与未知区

| # | 未知区 | 现状处置 |
|---|---|---|
| 1 | **设计语义质量无机械判据** | 只能靠独立裁判提高命中率。**任何"自动判定设计跑偏"的承诺都不成立** |
| 2 | 独立裁判的实际召回率 | 未知，须在 M4 用注入缺陷测；未达标则降级为"抽样提示"而非门禁 |
| 3 | 无 CI 时强制力上限 | pre-commit（`--no-verify` 可绕）。**必须在 `go` 里如实标注"建议模式"** |
| 4 | 多人并发写 `.sdd/` | 当前 lock 只支持单人；多写者协议未设计，团队功能锁死关闭 |
| 5 | 断言覆盖不到的异常路径 | 天然漏洞，靠红队用例与 badcase 回流补，不假装能补全 |
| 6 | Node 重写的行为对齐 | `baseline/` Python 版仅锁"退出码语义"，**不锁输出字节**（因为旧版序列化本身不确定） |
| 7 | 白名单程序本身的图灵完备性 | `node`/`python`/`npx`/`make` 可执行任意代码。本产品**不防恶意构造**，只防不可靠；真隔离须沙箱（在默认路径外） |
| 8 | 无 CI 仓库的强制力上限 | 只有 pre-commit（可 `--no-verify` 且无痕）。**这是能力上限，不是设计缺陷，但必须在 `go` 显示"建议模式"** |
| 9 | 独立裁判的召回率与成本 | 未知，M4 用注入缺陷测；未达标则降级为"抽样提示"而非门禁。裁判不可用时走 D5，不允许静默放行 |

---

## 18. 待你拍板（3 项，其余已按专业判断定格为默认假设）

1. **技术栈**：Node + TS 零依赖（默认）/ 继续 Python（无 npx 一行接入）
2. **强制点层级**：pre-commit + CI（默认）/ 再加宿主 hook（Claude Code 可挂，需逐工具适配）
3. **`checks.lock` 解封摩擦**：只允许 `amend-check --reason`（默认，最严）/ 允许 hook 层 warning 放行（松，但漏洞重开）

---

## 19. 独立评审回修记录（v4 → v4.1，5 项存疑全部受理）

评审由独立上下文的子智能体执行，不看设计过程推理。五项存疑我逐条核对，**全部成立**：

| # | 评审指出 | 核对 | 回修 |
|---|---|---|---|
| 1 | `--no-verify` **不留痕**（git 不记录），"但留痕"无依据；且 `hooks.ci:false` 与"越界 100%"矛盾 | 成立。这是**实质错误**：我把"摩擦"写成了"强制" | §4.5 改为"摩擦层，不是强制层"；`init` 检测到 CI 才置 `ci:true`；成功标准②收窄为"CI strict 下 100%" |
| 2 | 授权仍靠**参数黑名单**（自相矛盾）；白名单里 `node/python/npx/make` 本身即任意代码执行 | 成立。我把"白名单"当成了"安全边界"，这是概念混淆 | §4.2 新增**威胁模型表**：白名单只是能力边界，不防恶意构造；沙箱明写在默认路径外 |
| 3 | 可编码性：8 处类型缺失、`budget.cacheHit` 虚构、token 标准不可测、state 迁移缺规则 | 成立 | 新增 **§9.6 类型补全** 与 **§9.7 迁移规则**；`budget.cacheHitRate` 落进结构；token 改用**字符口径**（1200 字符） |
| 4 | 层间矛盾：任务卡在稳定头 vs 稳定头不变；披露序列 vs 只放当前卡；授权在 L 但无 L 模块 | 成立 | §4.3 拆出**卡区**（换卡只重写卡区）；§12 区分"声明序列"与"披露内容"；授权定位到 `policy.authorize` |
| 5 | F13 漏第 4 处（`drive.py:38-40` guard）；三态缺 `n/a`，改 fail 会打死文档阶段；G2/G6 要 blocker 但 `JudgeVerdict` 无该级 | **全部成立，第 4 处是我漏的** | 补第 4 处；改**四态 pass/fail/skipped/n-a**，`n/a` 只能由 policy 按 (stage, gate) 产生；`JudgeVerdict` 加 `severity`；裁判不可用走 D5 |

**这次回修暴露的思维病灶（值得记下来）**：

> 我连续两版都在做同一件错事——**把"有机制"当成"机制有效"**。
> pre-commit 有 hook，就以为"强制"；白名单有校验，就以为"安全"；三态有 fail-closed，就以为"完备"。
> 每一次都是独立评审用一个具体反例（`--no-verify` 无痕 / `npx` 可执行任意包 / 文档阶段被误杀）把它戳破。

**所以 v4.1 加一条对设计者自己的约束**：任何机制写完，必须能回答"它在什么条件下失效"，答不出就是没设计完。

---

## 20. 未覆盖必答项（v4.2 待补，诚实列出）

| 层 | 问题 | 当前处置 |
|---|---|---|
| L Q3 | 用户鉴权协议 | **N/A**：单机 CLI 无多用户、无网络入口，鉴权无对象 |
| L Q6 | 快筛模型阈值与放行率 | **N/A**：不用快筛模型，风险分级走确定性规则表（§5） |
| T Q6 / Q10 | 能力（含裁判）不可用时的降级链 | 部分：模型档位降级已定义；**裁判降级未定**，M4 前须补 |
| C Q6 | 决策型模型复用组装结果 | 已用规则表替代决策型模型，未显式声明（v4.2 补一句） |
| 模型组合 Q3 | "用大炮打蚊子"的步骤识别 | 未做：需在 M5 用实测 token 分布反查分派表 |
