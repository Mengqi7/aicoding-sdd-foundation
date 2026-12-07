# SDD 交付控制平面：架构定稿 v4.2

> 日期：2026-12-07。状态：**架构定稿；本项目自举开发按切片启用，未验证集成能力仍为 HOLD**。
> 本文是后续实现的唯一规范，取代 [v4.1](sdd-foundation-harness-design-v4.md) 的实现约定；旧稿留作历史，不混用。配套 [开工准入与首版实施计划](sdd-foundation-admission-v4.2.md) 和 [本项目自举执行规格](sdd-foundation-self-bootstrap.md) 组织实验与交付，不另定义产品语义。
> 授权演进：初次定稿仅允许设计；2026-12-07 用户要求以开发本项目验证方案，并按可编码切片实施。允许本工作区内需求/任务/测试/产品内核开发；不包含自动提交、推送、部署、生产资源或宿主全局配置修改。未通过的实验不补写PASS。

## 1. 定位、目标与不可承诺事项

**定位：以变更为单位，组织有效工程事实、约束交付范围、取得可核验结果，并据此决定下一步与交付资格的轻量控制平面。** 宿主负责模型、编辑与工具循环；本产品负责计划版本、转换资格、运行证据和交付判定。

目标不是更多门禁，而是降低“从真实意图到可信交付”的人工净成本。分别保证过程可解释、已批准验法真实执行、证据适用；不把其中任何一项等同业务绝对正确。

- 不保证需求本身正确、所有边界被覆盖或独立模型判断必然正确。
- 不承诺本地同权限文件不可伪造、任意工具都不能跳步、压缩永不丢失信息。
- 只重建已持久化且当前有效的事实；丢失的未提交工作和不可取得原件不能凭摘要恢复。
- 本地门禁管理本产品的转换资格；宿主 hook 只约束已验证事件；受保护 CI 约束合入，不覆盖所有写入、外部动作或发布。
- 无强制挂载时明确显示“建议模式”；检查器报错不产生通过。退出产品不等于检查通过，原工程流程仍可独立使用。

## 2. 首版范围与设计决策

### 2.1 范围

V1：本地 Git 单仓、单主机、一个活动写入变更、任务顺序执行。可以保存多个草案和历史变更；第二个活动写入变更拒绝启动。同机 CLI/hook 并发读写仍必须保护。Windows + PowerShell 为首个目标环境；Linux 是第二验证环境，未过平台实验不标“支持”。

首个真实案例是**开发本项目本身**：记录从规格、编码、失败、修复到实际CLI交付的全过程。正常场景为可批准并推进的有效任务，边界场景为阻塞/空任务/失效证据，禁止副作用为不得覆盖原有数据、不得越界写入或用旧绿放行。产品尚不存在时用人工受控记录和Node测试引导；达到可用版本后用上一已验证版本治理下一切片，当前待验版本不能自签当前版本PASS。合成fixture证明规则反例；真实子进程CLI+临时Git仓证明本工具用户行为，二者分别登记。外部存量项目及跨团队对照作为后续通用性/推广验证，不阻塞首个纯内核编码。

本轮实施范围修订（2026-12-07）：只完成本项目自身本地CLI闭环；宿主/插件/其他Agent适配、外部真实项目和受保护CI暂不实施。人工本地执行任务包属于显式授权导出，不自动调用宿主。后续宿主能力仍按准入实测，不能提前声明支持。

首版本地交付包括：项目画像、变更计划、任务包、候选登记、确定性检查、场景覆盖、同候选验证、人审、交接与归档。主动模型草案、hook/CI是后续扩展。

不做：模型 SDK/自有 Agent loop、数据库/守护进程、MCP 安装器、分布式锁、多仓原子协作、自动提交/推送/合入/部署、生产写操作、任意插件动态执行、产品内多Agent调度。开发实现可由多个Agent按互斥文件范围并行，产品使用仍单活动写入变更和顺序任务；统一集成与独立审查不由开发者自签PASS。

### 2.2 决策台账

| ID | 定稿选择 | 原因与取舍 |
|---|---|---|
| ADR-01 | 薄 CLI + 普通文件 + 宿主/项目 runner | 不重复建设运行时；集成必须实测，不能只生成适配壳 |
| ADR-02 | TypeScript ESM、Node >=22、Git、node:test；支持版本通过探针确认 | 沿用原 Node 方向；类型与测试统一。依赖最小化而非零依赖口号；新依赖锁版本并做许可证/安全审查 |
| ADR-03 | JSON 为机器协议、Markdown 为人读规格，不解析任务 YAML | 避免私有 DSL 与自制 YAML 解析；已有 OpenSpec 只引用，不复制权威语义 |
| ADR-04 | change 是治理实例；项目画像与运行进度分离 | 防止一个项目 stage 覆盖所有工作 |
| ADR-05 | 一个原子 control.json 发布点 + 不可变修订记录 | 不同时维护 state 和 ledger 两个权威；历史可追溯，读路径不自动修复 |
| ADR-06 | 默认单执行者、默认同机短锁 + seq/CAS | 单人也有并发；不靠可过期 TTL 证明旧进程停止 |
| ADR-07 | 冻结验收义务与执行政策；允许批准范围内补测试实现 | 防迎合实现改验法，同时不禁止正常 TDD/补测 |
| ADR-08 | 先登记可取候选，最终在同一候选上综合重验 | 不拼接不同卡/不同构建的绿灯；代码身份不依报告提交后的当前 HEAD |
| ADR-09 | 风险决定必要检查，宿主能力决定执行位置/保障等级 | 不能以工具缺能力降低验收义务 |
| ADR-10 | 例外不改原检查结果；核心完整性条件不可豁免 | 保持结果诚实，避免通用 force 后门 |
| ADR-11 | 不强制固定五次批准、不以文件数决定风险 | 审批绑定真正变化的对象；未知风险取标准强度 |
| ADR-12 | V1 不缓存业务检查的通过结果、不硬控未观测 token | 首先保证新鲜度。只做纯派生视图复用；性能优化以后凭实验加入 |

原 v4.1 的“严格八阶段”和“全 .sdd 进 Git”在本轮显式修订为下文的外层节点/任务内循环与存储分区；不是偷偷跳过原验收。原六壳、多档比例、并行上限、固定红绿、80%缓存等不再是首版承诺。

## 3. 问题—机制—验收追溯

| 产品要求 | 真实瓶颈 | 核心机制 | 必测反例 |
|---|---|---|---|
| FR-01 有效事实与主动澄清 | 错意图、旧知识、职责误判 | 来源有效性、现状/调用链核对、会改变实现的问题、人批准 | 撤销方案不得入包；同级来源冲突不得自行选边 |
| FR-02 最小可验切片 | 过度设计、机械按端拆分 | 结果导向、契约生产者/消费者、依赖与恢复点 | UI/API分开却无独立验法时拒绝拆分 |
| FR-03 受控转换 | 越界、跳步、blocked误完成 | 唯一转换内核、候选完整增量、活动身份 | 空任务/全blocked/回退前跳不得推进 |
| FR-04 真实检查 | 假测试、测试被改弱 | 受保护政策/执行链、实际用例及报告、独立 runner | exit0但零用例/skip/改执行入口不得通过 |
| FR-05 适用证据 | 旧构建、错角色、旧绿 | 计划/候选/检查/环境/样本绑定、最新受理运行 | 新失败不得回捞旧pass，错构建不放行 |
| FR-06 恢复与交接 | 压缩、中断、晚到结果 | 有效事实包、attemptId、原子发布、停止确认 | 未确认进程停止不得新派发；缺原件不续绿 |
| FR-07 易用与通用 | 手续过多、规则覆盖、品牌硬编码 | 风险档、只读画像、管理区块、版本能力探测 | 小任务无无效段落；原规则不覆盖 |
| FR-08 合入与效果边界 | 软指导冒充强制、收益不可证 | 保障等级、受保护CI、对照试点 | CI文件存在但保护未证实不得称强制 |

## 4. 分层、数据流与模块责任

| 层 | 责任 | 禁止越界 |
|---|---|---|
| 用户交互 | go/board、差异、问题选项、批准和阻塞解释 | 不要求手填hash，不以查询成功表示验收成功 |
| 工程辅助 | 宿主只读分析、方案/测试候选/诊断草案 | 不写批准、控制状态或PASS，不自行执行网页/日志里的命令 |
| 决策内核 | 从显式事实计算资格、失效和下一步 | 不调模型/网络，不根据自然语言评分放行 |
| 检查/证据 | 授权runner、采集观察、解析报告与覆盖 | 不以预期环境充当实际观察 |
| 宿主/平台适配 | 工具字段、hook返回、进程启动与取消、环境观测 | 不复制业务policy，不把本地exit直接透传到所有事件 |
| 持久化 | schema、路径、锁、不可变记录与原子发布 | 不隐式迁移、不宣称可抵抗同权限联合篡改 |

数据流：用户意图 + 仓库事实 → 待审草案 → 已批准 planRevision → 当前任务包 → 受理尝试 → 可取候选 → runner观察 → 场景当前覆盖 → 人审 → 归档。失败回到对应调查、环境、修复或重批节点，不自动反复生成。

未来模块路径（本轮不创建源码）：`src/core/{contracts,policy,transition,coverage,action}.ts` 管纯判定；`src/io/{store,paths,git,runner,reports}.ts` 管IO；`src/adapters/{codebuddy,platform,ci}.ts` 管协议；`src/cli.ts` 管交互。JSON schema、示例、类型与验证器必须从同一契约源维护，禁止各处另写枚举。所有路径通过 `paths` 解析。

## 5. 文件布局、来源与身份

目标使用项目内：

- `.sdd/project.json`：已确认组件、检查入口、环境与宿主引用。
- `.sdd/policies/`：批准的验收/执行政策；不得由候选随意更改。
- `.sdd/changes/<changeId>/spec.md`：本地语义；OpenSpec模式只在plan中引用原文件。
- `.sdd/changes/<changeId>/plan.json`：场景、任务、检查、来源及批准对象。
- `.sdd/changes/<changeId>/control.json`：唯一当前发布点。
- `.sdd/changes/<changeId>/records/<recordId>.json`：不可变、可分享的修订/尝试/检查摘要/批准/归档记录。
- `.sdd/local/`：忽略入Git，存drafts、任务包、locks、attempts、worktree位置、raw runs及原始响应。

提交规则：规格/政策/可分享控制与摘要可入Git；秘密、业务原始数据、锁/PID、机器路径和大型日志不入Git。原始证据可位于获准内部制品存储；引用需可取且验摘要。缺原件显示历史/缺件和复验入口，不生成新PASS。留存与清理由项目确认，不能删除仍被当前批准或归档要求保留的唯一依据。

### 5.1 通用表示规则

机器schemaVersion统一为字符串 `"4.2.0"`，协议为 `"AAEP/2.1"`，不沿用未落地的4.0.0；ID为 `[a-z0-9][a-z0-9-]{0,63}`，业务场景也使用独立ID。未知schema/字段拒绝；明确缺失使用schema允许的null，不以空字符串伪装有效值。完整Git OID按仓库对象格式校验。

路径是仓库相对规范路径：不允许绝对路径、盘符、`..`、NUL；核对大小写、Unicode、symlink/junction实际解析不越根。范围用文件或目录前缀，不自制glob语义；重命名核对两端，新增/删除/未跟踪均不能遗漏。Git路径用NUL分隔；任一必要Git命令失败不得当空diff。

结构摘要：键按UTF-16序、数组原序、紧凑UTF-8 JSON、安全整数、无BOM；禁止依赖mtime/本地时区/随机输出排序。原文件按原始字节SHA-256。显示时间用UTC ISO8601秒级，时间和运行进度不加入语义修订摘要。

### 5.2 最小实体契约（字段为必需；nullable明确注明）

| 实体 | 字段及约束 |
|---|---|
| SourceRef | path、anchor（唯一显式场景/标题ID或null）、sourceCommit、digest、status（draft/effective/historical/revoked/unknown）、scope；只有effective且可取来源可用于批准 |
| Scenario | id、sourceRefs、given、when、expected、forbidden、required、environmentId；非空结果必须可区分对错，required不能由实现者降级 |
| Task | id、order、kind（feature/bugfix/refactor/docs/config/migration）、outcome、scenarioIds、readScope、writeScope、dependsOn、checkIds、inputRefs、recoveryPoint；至少一项可验结果，依赖只向前，无空任务放行 |
| CheckSpec | id、layer（structure/build/lint/unit/contract/flow/special）、executable、argv[]、cwd、checkerRefs、environmentId、timeoutMs、mode（exit/junit）、expectedCases[]、required、freshnessSec、exceptionEligible；exceptionEligible默认false，关联必需业务场景时必须false；argv不经反向字符串解析；行为检查须junit且expectedCases非空 |
| Environment | id、policyDigest、runnerRefs、components、dataPolicy、rolePolicy、observationMethod、freshnessSec；无秘密，实际观测另外取得 |
| Plan | changeId、origin（native/openspec）、baseCommit、tier（L0/L1/L2）、sourceRefs、scenarios、tasks、checks、environmentRefs、decisionRefs、protectedPaths、hostRef；批准前来源可取且无必要待决 |
| Approval | id、objectKind、objectDigest、actor、reason、at；actor是本地声明不是鉴权，CI的可信批准来自项目保护规则 |
| Attempt | id、changeId、taskId、planRevision、sliceBase、startCommit、packetDigest、hostId、hostVersion、state（prepared/running/ended/unresolved/recorded/abandoned）、startedAt、endedAt（nullable）、outcome（nullable）；PID仅诊断，不当身份 |
| Candidate | id、attemptId、planRevision、sliceBase、startCommit、targetCommit、changedPaths；target包含start且为干净候选worktree实际HEAD，完整增量受控 |
| RunRequest | runId、checkId、checkSeq、planRevision、candidateId、targetCommit、checkDigest、expectedEnvironmentDigest；启动前预登记，唯一空输出目录 |
| RunState | requestRef、state（accepted/running/ended/unresolved）、receiptRef（nullable）；按planRevision/candidateId/checkId登记，受理请求与Control.latestRunRefs同次发布，未受理请求不覆盖旧记录 |
| RunObservation | runId、checkId、targetCommit、runnerDigest、environmentDigest、roots[]、sampleDigest、roleClass、startedAt、endedAt（nullable）、exitCode（nullable）、reportRef（nullable）；roots每项componentId/observedBuild/sourceCommit/observationRef，缺失不得回填预期 |
| CheckReceipt | id、runId、checkId、checkSeq、planRevision、candidateId、checkDigest、environmentDigest、result（pass/fail/skipped）、reasonCode、cases[]、reportRef、endedAt；只能核runner原件后生成 |
| Finding | id、scenarioId（nullable）、severity（blocking/advisory）、refs、observation、impact、disposition（open/fixed/accepted/dismissed）、resolutionRefs；fixed须实际修复复验，accepted仅建议 |
| Exception | id、changeId、gateId、checkIds、planRevision、candidateId、policyDigest、reason、actor、expiresAt、compensation；不改receipt，不豁免核心完整性 |
| Archive | id、planRevision、candidateId、targetCommit、evidenceDigest、reviewDigest、scenarioSummary、exceptions、deliveryClass（verified/accepted_with_exception）、handoffRefs、at；deliveryClass由是否使用有效例外派生，冻结，后续变更不得继承PASS |
| Control | changeId、seq、previousRecordRef（nullable）、approvedPlanRef（nullable）、activeAttemptRef（nullable）、candidateRefs、latestRunRefs、reviewRef（nullable）、exceptionRefs、archiveRef（nullable）、statusView；statusView仅派生，不另做可手填passed字段 |

records引用统一为 `{path,digest}`。planRevision摘要覆盖全部有效语义、范围、基线、场景/任务/检查、环境政策、来源内容及选定宿主/Skill摘要，排除批准时间、运行结果和承载文件的提交ID。审批引用所见摘要，不要求文件包含自身提交OID。`checkDigest`还覆盖实际runner/命令入口/测试发现配置/依赖锁等受保护执行链；新增业务测试进入candidate而非冻结全部测试正文。

## 6. 主动规划、批准与范围

画像扫描只读清单、锁文件、CI和已有说明，不执行仓库脚本、装依赖或递归转储全仓。输出观察/推断/未知分栏。分析需核生产者、消费者、入口、权限与数据归属；两跳仅是探索提示，不是完成判据。

工程辅助请求固定包含目标、输入引用、允许读范围、返回结构和停止条件。草案字段为 `schemaVersion/changeId/node/inputDigest/observations/questions/proposed/unknowns`，proposed只允许规格、设计、任务或发现之一，不能夹带任意执行命令或批准。引文要核存在/版本；模型声称observed仍需核证。

只提出答案会改变实现/验法的问题，最多同屏3个阻塞问题；其他可逆技术选择附理由记录，不固定五次确认。批准前展示最小方案、必要备选、反例、兼容性、放弃项。新增层/服务/依赖必须关联真实场景必要性。

候选writeScope来自**当前批准plan与活动attempt实时派生**，不相信磁盘任务包的allow字段。protectedPaths优先拒绝；候选不得修改政策、runner、控制记录与输出原件。计划变更入口更新控制侧材料，不通过候选“顺手改”。既有OpenSpec语义由其负责人修订后重新绑定。

基线链固定：首卡sliceBase=plan.baseCommit；后卡sliceBase=前一有效卡targetCommit，前卡证据和计划修订必须仍有效。首次startCommit=sliceBase；同卡重做可取该卡已登记候选，仍必须是sliceBase后代。targetCommit必须是startCommit后代，任务范围始终核对sliceBase→targetCommit的完整增量，不仅核startCommit→targetCommit；最终再核plan.baseCommit→末片targetCommit的全部增量与批准任务范围并集及protectedPaths。无关控制提交不替代任何源码基线，不允许借控制提交移除未经检查的源码增量。

## 7. 状态转换、门禁和轻量模式

### 7.1 唯一公共判定

纯接口：`decideTransition(facts, command, now): TransitionDecision`；`deriveAction(facts, now): ActionPacket`；`assessCoverage(facts, now): CoverageView`。facts是schema核验后的Plan/Control/候选/运行/批准/环境/差异，不读聊天。IO层 `applyTransition(root, expectedSeq, command, actor): Promise<TransitionDecision>` 负责短锁内重核并发布；所有CLI/驱动/hook调用同一入口。TransitionDecision字段为 `allowed/from/to/blockers/invalidations/next`；blocker有 `code/gateId/message/refs`，next为 `kind/command（nullable）/expectedObservation`。

不存在通用force推进。查询允许成功返回BLOCKED，但不能输出“验收通过”。

### 7.2 外层与任务内循环

| 当前节点 | 动作与必要条件 | 结果 |
|---|---|---|
| DRAFT | 来源/验法/风险明确，必要问题已裁决；approve绑定planRevision | READY |
| READY | 依赖有效、写入租约可取得、无其他活动写入；run预登记 | ACTIVE |
| ACTIVE | 已核安全结束，record同attempt候选与完整增量 | TASK_CHECK；未知停止维持ACTIVE且unresolved |
| TASK_CHECK | 当前卡必要业务检查有效通过；必要辅助检查通过或具备有效例外 | 有下一卡回READY；全部必要卡done才进VERIFY |
| VERIFY | 最终同候选工程检查通过或合格辅助例外、必要真实行为通过、业务场景覆盖完整 | REVIEW；失败定位repair/investigate/replan，不换旧绿 |
| REVIEW | 人审当前candidate/evidence/findings摘要；阻塞均已解决 | ARCHIVE_READY |
| ARCHIVE_READY | archive短锁内重核所有必要门禁及例外有效性 | ARCHIVED，派生status=done |
| 任意未归档 | plan修订或redo指定卡，先确认无活跃/未知执行 | 修订回DRAFT；redo回READY，作废该卡及下游结果 |
| ARCHIVED | 查询/导出历史 | 保持历史；新工作必须新changeId |

无任务、全blocked、未满足依赖不得解释成done。任务done必须有当前检查，不由Markdown勾选产生。`rollback`仅允许到已存在祖先修订/节点且没有活跃执行，先展示invalidations；不回滚源码或外部资源、不删除历史，不允许前跳。重新核验可复用旧候选，但走新的attempt和run身份。

失效规则：语义/范围/基线/政策改变使plan批准失效；候选改变使该候选综合验证与评审失效；上游卡候选改变使下游基线和证据失效；运行新失败或环境阻塞使相应资格失效；例外、报告缺件和时效到期使放行失效。失效按引用依赖计算，不清除原始历史结果。

### 7.3 门禁唯一集合与适用性

GateId固定为 `context/dor/design/tasks/scope/build/test/review/verify/rtm`（10个，不再保留9个与scope游离矛盾）。GateAssessment字段：gateId、applicability（required/not_applicable）、verdict（pass/fail/skipped/n/a）、freshness（current/stale/missing）、reason、refs。n/a仅由policy产生，required时不得n/a；stale/missing不改历史verdict但不能放行。

| 门禁 | 适用节点 | 必要判据 |
|---|---|---|
| context | prepare、record、handoff、archive | 当前包必需事实完整，来源/计划匹配；没有历史死路时显式none，不为填满四段造内容 |
| dor | approve | 目标/非目标、正反场景、来源和阻塞问题已核，不靠八勾/关键词证明正确 |
| design | approve | L1可同spec简述现状与最小改法；L2补契约、风险、备选与失败方式 |
| tasks | approve、stage completion | 非空有效任务、覆盖映射、依赖无环、可验切片；计划检查可以待实现 |
| scope | record、verify、CI | 全部candidate增量与批准scope匹配；protectedPaths未违规 |
| build | task/local验证 | 批准画像要求的构建/类型/lint真实执行；无对象按policy注明n/a |
| test | task/final验证 | 必需用例存在且实际通过；红态策略按变更类型，不接受环境故障红态 |
| verify | 最终验证 | 产品类型对应真实入口与权威读回；不能固定/health；服务未就绪为skipped不是n/a |
| review | 审查、archive | 人审绑定当前版本及证据；AI只建议，关键未知不靠“无blocker”洗白 |
| rtm | approve、archive | 场景↔任务↔检查↔当前证据闭合，必要决定引用有效；多对多，不强绑未触发D1–D5 |

CI运行同一policy并重验最终资格，不要求把所有阶段历史检查都重新虚构执行。确实不适用项有批准理由，无需每次重复点选。

### 7.4 L0/L1/L2

| 档 | 进入条件 | 手续与检查 |
|---|---|---|
| L0观察 | 只读调查/建议，零候选编辑；不产生软件交付PASS | 只读包与来源检查，其他无对象门禁n/a；不进入开发归档链，可保存调查摘要 |
| L1轻量 | 单可验切片，不改变公开契约、权限、持久数据、依赖/部署；风险明确 | 一份spec内写目标/边界/最小设计/验法；与L2共用scope、当前检查、最终行为、人审和归档完整性 |
| L2标准 | 其他或未知；权限/迁移/状态/共享数据/跨组件影响自动进入 | 增强现状/契约/风险与专项检查；检查因风险增加，不因文件数减少 |

新增实际diff触发高风险或违反L1条件时阻断并重批L2；降档需理由与新批准，不允许本地环境变量降低CI政策。L0若要编辑必须新批准L1/L2。纯文档用文档真实产物核对，业务flow无对象可n/a；配置写入不能因“文案小改”免验。

## 8. 检查、覆盖与证据

### 8.1 测试策略与执行链

冻结的是Scenario、验法/必要用例、检查发现配置、runner、命令入口、环境和覆盖义务，不冻结全部测试实现。在已批准范围内新增同场景测试允许；删除/跳过/放宽必要断言、更换mock为真环境等义务变化必须重批，不能以amend命令直接绿灯。

缺陷修复：在批准base上证明目标行为按预期失败，修后绿及回归。新功能：先计划正反验法，测试可与代码迭代，适用时保留目标红态。重构：行为保持与回归，不强制制造红态。文档、配置、迁移分别按对应产物/入口/演练。red关联base/check/scenario/目标失败原因，由runner采集；语法错、零用例、缺服务不能算目标red。

execution采用 `executable + argv[]`、shell=false，参数/环境按批准policy核对，不提供任意shell字符串逃生口。Windows `.cmd` 入口须由已验证平台策略启动；若无法不经隐式shell安全启动，返回PLATFORM_UNSUPPORTED并要求获准替代入口，不自动shell=true。timeout默认60秒，可按批准check配置，首版上限300秒；输出UI最多4KiB，单日志上限256KiB，超限标明截断并保留有界诊断，缺必要完整报告不得通过。

凭证只由获准宿主/runner按秘密引用读取，禁止正文进入包、日志或摘要；日志在存储/展示前脱敏。allowExecutable只是能力清单，node/python/npm依然可执行不可信代码。未知仓默认no-exec；执行需明确授权。worktree不是沙箱；不可信候选在无生产秘密的获准隔离runner运行，不挂home、Docker socket或特权能力，不偷偷回主机运行。

### 8.2 运行与判定

启动前写RunRequest与唯一runId，正常结束才核Observation。exit模式只适用于结构/build/lint；业务unit/contract/flow用JUnit，精确 `classname + name` 对应expectedCases，必须解析真实报告：零/缺失/重复歧义/跳过必要用例、报告越界、摘要不符均拒绝。XML解析器禁外部实体与DTD、限制报告大小（首版10MiB）；具体库/锁版本在准入P01选择，不能自制正则解析XML。

环境观察包括实际checkout或构建来源、参与组件、合成样本和角色；预期JSON、镜像标签、HTTP200不能替代。CLI接收包装入口原件后生成receipt；worker最后一句“通过”无效。选定runner必须输出独立元信息；同权限联合篡改不在本地防护承诺内。

同 `planRevision/candidateId/checkId` 只看最大已受理checkSeq；新运行中、fail、skipped、stale阻止回捞旧pass。语法无效/未授权、尚未受理请求不替换已有执行。纯工程证据在全部输入不变且原件可取时有效；外部行为freshnessSec由批准环境设置，首版默认3600秒，到期复验，不宣称小时内外部状态不变。最终归档前复核环境/构建指纹，flow的权威状态读回纳入该次run；有外部状态变更线索立即失效。

coverage每场景显示PLANNED/PRESENT/PASSED_CURRENT/MISSING/FAILED；与前次同修订比较新增覆盖和回归，修订新增/删除单列。行覆盖率沿用项目报告，不能代替场景覆盖；依赖闭合仅证明关联，测试是否真正检查业务仍由实测和评审核对。

## 9. 一致性、中断与权限拒绝

### 9.1 发布协议

只有IO store发布control；所有调用默认同机短锁（排他创建，记录随机持有token和seq），外部执行/人工等待不持短锁。不可变记录先写同目录临时文件、同步内容、rename、验摘要；随后短锁内重核seq/活动ID/输入摘要并原子替换control，成功seq+1。previousRecordRef指向前版control快照，形成可核历史，**没有另一个必须同步提交的ledger**。

崩溃前未发布的记录为孤儿，不自动采纳；control已指向的必要记录不可取或损坏时BLOCKED，禁止猜测修复。读动作无写入/迁移副作用。故障注入覆盖写记录、发布control前后、尾部损坏、重复请求；电源级持久性与Windows文件占用由平台探针限定，不将rename等同断电绝不丢失。

锁无TTL自动强夺。异常短锁需确认原持有者不再执行发布后，经人工核准并记录恢复；短锁清理不解除执行租约。activeAttempt只有实际进程树停止的可核证据才能显式结束，人工同意不能替代停止证明；无法确认时保持ACTIVE/unresolved、禁止新派发。恢复记录经同一control发布协议生效，不采纳孤儿记录。旧持有token或旧seq提交拒绝，防迟到写；取消父进程不证明子进程结束。

### 9.2 恢复与失败

分类为intent/implementation/environment/authz/protocol/resource/unknown；归因是待验诊断，失败签名不是同根因证明。每次重试记录hypothesis/newEvidence/changedApproach，默认最多3次总尝试；同条件无新证据直接NO_NEW_EVIDENCE，不重试。改变失败分类不重置预算，扩预算须明确批准。

权限拒绝不属于可自动换工具重试；按目标效果记录拒绝，禁止换工具/别名实现同一被拒效果。协议/未知停止状态不自动重跑；资源超时输出原件路径、已尝试与下一步。只硬控CLI拥有的进程timeout与派发数；宿主token/cache用量没有真实回执时为unknown，不承诺通用硬熔断或真实前缀缓存率。

首版验证仅使用隔离合成数据；非幂等第三方写操作/生产动作拒绝。后续如扩展，须先批准操作级幂等契约、requestKey、查询状态与补偿，不能用host白名单代替服务端幂等。

## 10. 保障等级、hook与CI

Capability记录 `hostId/version/form/event/toolNames/inputFields/decisionProtocol/timeoutBehavior/testEvidence/status`；status为verified/unknown/unsupported。探测文件存在只证明可配置；自测拒绝/异常/超时/取消后才能标已验证，失配不静默沿用旧协议。

| 位置 | 处理方式 | 保障边界 |
|---|---|---|
| 本产品CLI/Git hook | 核心allowed=false返回非0 | 本产品转换或本地提交可阻；Git hook可被绕过 |
| CodeBuddy PreToolUse | adapter按实测版本输出JSON deny或exit2；普通exit1不能当拒绝 | 只阻已覆盖事件，shell/MCP等绕路也需测，不宣称任意文件写入都拦 |
| Stop | 已验证协议反馈未完成，设置有界继续次数 | 是阻止停止而非安全边界；不得无界催促 |
| PreCompact/SessionStart | 保存/读取已确认材料的提示与索引 | 不承诺阻止压缩、不依赖一定写出交接 |
| CI strict | 受保护检查身份、可信policy/checker、精确candidate重验 | 保护合入；管理员修改规则属于另外的信任权限 |

IDE/CLI的stdout/stderr、工具字段、事件合并与错误处理可能不同，版本契约测试固定实际行为；启动失败/超时的宿主放行方式未证实时标unknown，核心门禁仍拒绝认证成功。多个hooks可能并行，只调用相同IO发布协议，不依赖执行顺序。

CI不得只检查项目里有workflow文件。strict声明需要平台负责人确认required status、保护分支、可信控制版本与运行权限。可信policy/checker由受保护base或审核后的策略修订取得；新增场景验法需要可信审核，不能只跑旧base测试而漏新要求。候选运行隔离于控制器、无敏感凭证；锁住命令字符串不够，还需核入口/测试发现配置/依赖链。PR head、merge-result或merge-queue tree选择由项目policy明确，合入保障默认验证平台将合入的组合候选；无法取得则不宣称合并结果通过。

strict重跑必要工程/真实行为检查、核对scope与审核摘要，不能信任候选提交的本地pass JSON。CI产物不要求commit回Git避免HEAD循环。代码身份是已登记targetCommit及其实际内容，记录证据后仓库控制提交改变不影响原被测身份；源码变更形成新candidate，重验。

## 11. 人审、例外与交付

审查包绑定planRevision/candidateId/evidenceDigest/findingsDigest。人审业务意图、禁用副作用、兼容、测试语义与非功能风险；独立AI发现有引用，但不替人签结果。同一人可承担单人项目角色，明确不是技术上独立审批；受保护CI按组织权限加强。

不可豁免：未授权范围/政策变化、候选/运行身份不明、证据缺失或伪造、必需业务场景未覆盖、未知活动进程、状态损坏、权限拒绝。上述只能修复、重批真实新范围或补证，不能通用override。

可例外：CheckSpec.exceptionEligible=true且不关联必需业务场景的辅助检查，已真实运行且原件完整、当前结果为fail时，可用有效Exception满足转换资格；历史verdict仍fail。skipped/stale/missing、未结束运行和核心完整性条件不能例外放行。限时非阻塞风险由Finding的accepted记录，不伪造成检查例外。批准绑定Exception全部字段；交付字段Archive.deliveryClass由使用例外派生为verified或accepted_with_exception，status持续展示失败与例外。expiresAt或任何绑定输入变化后失效。AI评审服务不可用不阻塞首版，因为它只是辅助；如果人审缺失则不可豁免。

归档在同一短锁内重判必要门禁、当前证据、人审与例外，冻结Archive；历史归档不因后来外部环境变化重写，但不能拿历史PASS认证新交付。交接包含目标/版本、有效决定、排除路线、候选、验证及缺件、风险、下一步；无旧聊天可取得并复跑才算接续，不强制每任务产生七份文件。

## 12. 命令、上下文与非侵入接入

一级入口：`init/go/board/plan/run/verify/review/archive`；高级 `rollback/recover/adapt/hook/ci` 在扩展帮助可见。三主入口用于日常导航，不隐藏必须能发现的批准和验证动作。所有写入或运行动作显示对象、范围和预期；一次显式动作只派发一次宿主/runner，不在CLI另建loop。

`--json`统一输出 `{ok,command,changeId,code,node,next,details}`，缺值用null，stdout一个JSON，诊断stderr。exit0表示该命令完成（查询到blocked仍0）；1为检查失败/资格阻塞，2为输入/schema不合法，3为环境/授权/过期/冲突条件不满足，4为IO/协议/不能安全结束。宿主adapter另译，不复用这套退出码。

ActionPacket：schemaVersion/protocol/changeId/taskId（nullable）/attemptId（nullable）/planRevision/goal/scopes/sourceRefs/requiredFacts/checkRefs/lastOutcome/budget/exitConditions/next。正式派发必须匹配attempt与packetDigest，未准备的go仅建议不授权。必需内容上限48KiB UTF-8，超限PACK_TOO_LARGE并收窄，禁止截断硬条件；长日志只引用。同有效输入同字节，来源变化正确失效，不追求永不变化稳定头。budget明确wallClockSec/attempts/usage（nullable且含unit/source），不估算字符为token。

接入默认仅 `.sdd/`，宿主文件修改opt-in：managed block保留既有内容、冲突不覆盖、重复幂等、卸载只移本工具区块。AGENTS/CodeBuddy rules引用同一规范，不产生另一语义源；sdd-devkit或marketplace组件未核存在/安装/启用/实测时登记unknown，不能当必要依赖。

## 13. 迁移、实施边界与评价

Python `scripts/`、`templates/`、`sdd.config.json` 冻结为历史baseline，本轮不修源码，不承诺其全链或安全性。新实现另起包；旧用户数据通过显式import映射，旧passed全部历史证据，不自动升级当前PASS；备份原数据并生成缺件/修订报告，不破坏旧入口。仅支持明确版本迁移链，未来未知schema拒绝，不在load中自动写回。

已确定实现顺序：准入探针 → 最小纵向闭环 → 受保护CI → 第二宿主接续 → 真实价值试点。并行、多档模型、业务结果缓存、更多语言/provider是后续范围，不以默认开关混入V1。详细切片与准入见配套计划。

设计完成标准：P0问题有处置，字段/转换/适用性唯一，正常与失败反例可定位，未验证项有明确实验和停止条件。运行发布标准另判，不以文档自检替代。

价值指标：人工净负担（澄清/填报/审批/接手/返工/维护）、首次有效动作时间、首次送验完整率、必要场景漏项、误放/误阻、失败与退出。对照为同等规格/模型/权限/测试的已有助手+Git流程；token仅同宿主同口径辅助。小样本不外推“100%拦截”或线上缺陷率。建议试点至少6个独立工作项/3名工程师，阈值与负责人在实验前冻结；无净收益则收窄或停止扩展。

## 14. 上阶段问题处置索引与资料边界

| 审查问题组 | 定稿处置 |
|---|---|
| 绝对承诺、状态可伪造、CI存在即强制 | §1、§9、§10条件式保障 |
| 双advance、RTM挂归档后、回退前跳、blocked误完成 | §7唯一转换/归档前RTM/引用失效 |
| 四态/三态冲突、scope游离、L0/L1不清 | §7统一10 GateId与适用性/三档 |
| cmd切空格、Windows入口、危险执行与日志 | §5、§8结构参数、隔离和输出边界 |
| check hash未覆盖执行链、禁止正常补测、假红态 | §8验收义务保护与变更类型策略 |
| 全.sdd入Git、gitHead自致过期、旧绿/错构建 | §5分区/候选身份、§8最新运行与实际观察 |
| state+ledger双写、中断/锁抢夺、外部盲重试 | §9单发布点/seq/停止证明；V1不做外部非幂等动作 |
| MANUAL占位符、缓存字段假可测、重复规则 | §6、§12有效事实/unknown指标/单源 |
| AI无blocker但证据不足、D5无限例外 | §11人审与不可豁免完整性 |
| 覆盖用户规则、多Agent不隔离、零依赖口号 | §2、§8、§12可退出/默认串行/依赖审查 |
| 基线fail-open被当黄金、未实测即开工 | §13、准入计划负fixture与分层授权 |

引用范围：本项目v4.1与Python基线是直接静态材料；`D:/new_workspace/agent-search/my-openspec/docs/ai-coding-assistant/{design,feasibility}.md`是待批准参考，借鉴版本/覆盖/试点而非已运行证明；本机Harness/Design Patterns/dev-god/superpowers等区分指导、源码、安装和实际运行四层。

官方能力依据（上阶段已获取；准入时仍需按目标版本核验）：[CodeBuddy概览](https://www.codebuddy.ai/docs/zh/ide/User-guide/Overview)、[IDE Hooks](https://www.codebuddy.ai/docs/ide/Features/hooks)、[CLI Hooks](http://www.codebuddy.cn/docs/cli/hooks)、[插件参考](http://www.codebuddy.cn/docs/cli/plugins-reference)、[工程实践](https://cloud.tencent.com/document/product/1831/137094)。文档存在版本/反馈细节差异时以实测协议约束adapter，不能猜测。

## 15. 本轮定稿复核记录

2026-12-07：完成独立静态反例评审，发现6项契约缺口并全部回修：辅助例外与交付分类、最新受理运行的覆盖输入、候选完整基线链、短锁恢复与执行停止区分、P04实施前基线、轻量模式/例外正反例归属。随后限定范围复核确认这6项关闭，无新增必须修正项；此结论仅为文档契约一致性，不是代码或业务验证。

初次定稿时README切换权威入口，产品开工HOLD且未创建源码。后续2026-12-07用户要求本项目自举，现按配套自举规格B01–B08和分层准入实施；不能将初次HOLD记录当当前全局禁令。新增纯内核首片不修改Python基线、不提交Git、不安装或部署；未验证平台/宿主/证据能力继续标未知。
