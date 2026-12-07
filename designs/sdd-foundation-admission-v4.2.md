# SDD v4.2 开工准入与首版实施计划

> 给后续执行者：按 [本项目自举执行规格](sdd-foundation-self-bootstrap.md) 的 B01–B08 小切片执行并独立复核。2026-12-07 用户已要求以开发本项目进行真实验证；原全局HOLD改为分层准入，未通过的集成实验仍保持未验证。

**目标：** 在架构定稿下，以开发本项目作为第一真实案例。纯内核先编码，平台/宿主/真实runner在相应能力接入前取证，不要求尚不存在的底座先完成全部门禁。

**架构：** 薄CLI控制平面、一个原子控制发布点、变更级计划与证据、宿主负责执行、获准runner提供观察。核心规则只按权威规格，不在计划中复制另一套状态机。

**技术栈：** TypeScript ESM、Node >=22、Git、node:test；JSON机器协议、Markdown语义；最小受审依赖。具体运行/依赖版本由P01锁定。

**权威规格：** [架构定稿 v4.2](sdd-foundation-harness-design-v4.2.md)。冲突以该规格及后续正式修订为准。

## 1. 当前结论与授权边界

- 架构：DESIGN_FINAL，本轮按用户指示补自举执行规则，不代表运行保障成立。
- 当前案例：本仓库自身；Node/node:test为首片验收入口，真实CLI/候选/报告在后续切片形成。
- 编码准入：首片本地纯资格判定可执行；各后续片按依赖验证，不提前发布全链能力。
- 本轮授权：本工作区内需求/任务修订、测试和产品内核编码；不提交、不推送、不部署、不改用户全局配置。
- 外部边界：安装/网络/根外写入/凭证/真实宿主配置/CI操作按实际必要范围另行确认，不以自举名义扩大权限。

定稿不保留“另选一套架构”的开放讨论；只有具体实验反例推翻ADR时做范围明确的修订。不按轮数无限打磨方案。

## 2. 开工前实验（按序，不搭通用框架）

每份实验记录必填：实验ID、获准范围、日期、执行人角色、源码/配置/宿主实际版本、完整命令或操作、退出码及结果、原始证据位置/摘要、正反例、未测项。模型文字不算执行证据；失败、取消和退出均记录。

| ID | 实验与负责人角色 | 正向通过条件 | 负向/停止条件 | 状态 |
|---|---|---|---|---|
| P00 | 真实工作项走查；项目维护者/需求负责人 | 固定一个获准非敏感存量单仓提交与原工单；批准正常/边界/禁止副作用场景；已有真实入口；独立走查者能解释首片及验法 | 无业务来源、仅mock、需先造完整环境时不启动产品；报告检查缺口不冒充业务偏离 | NOT_RUN |
| P01 | 运行时/路径/报告/存储探针；实现负责人 | 锁定Node/Git/开发依赖；Windows带空格/中文路径、argv JSON、NUL diff、junction拒绝、JUnit有效/skip/零/重复/DTD、原子发布与seq冲突均符合规格 | 无shell=false安全入口/无法证明取消停止/文件发布不可靠则停止该平台支持；选择最小XML解析依赖并锁版本，不造XML正则解析器 | NOT_RUN |
| P02 | CodeBuddy适配；宿主适配负责人 | 固定IDE或CLI实际版本，消费同字节只读包；获准试验仓完成一片；测试JSON deny/exit2、异常/超时、工具名/字段、拒绝、取消、进程树状态；原规则不覆盖 | exit1误作阻断、未知超时默认行为、拒绝后换手段绕过、必须全访问/修改全局规则才工作，均不认可原生支持 | NOT_RUN |
| P03 | 同候选真实runner；项目/环境维护者 | 在既有获准非生产环境跑一次真实入口和禁止副作用读回；绑定实际构建、角色、样本、runId、目标提交和必需用例 | 注入旧构建、错角色、skip/零用例、缺报告必须不放行；无环境不退化为主机裸跑或mock | NOT_RUN |
| P04 | 开工基线与范围批准；技术/产品负责人 | 固定实施前仓库HEAD、批准依赖版本、拟创建包与验法清单；不要求新产品源码/包已存在，实际安装与测试基线在获准T1形成；复核P00–P03原件；确认一个纵向切片、非目标、维护角色与恢复方式 | 仅文档齐全/入口存在不得通过；范围扩大须新批准；未来未知schema不迁移 | NOT_RUN |

P01按对应切片执行最小探针：B01只需Node测试；B04前验证存储，B05前验证Git，B06前验证参数/报告/进程；不能把全部探针重新聚合成纯内核的全局阻塞。每项实验状态依据真实执行更新，未运行仍NOT_RUN。

**分层准入规则（取代原P00–P04全部先通过）：** 本项目自举需求、首片合同、本地Node/node:test与用户授权满足即可B01；完整TS工具链在B02；P02通过才接入宿主原生能力；P03通过才声明真实runner证据能力；P04固定当前切片基线/范围，不要求后续能力已存在。P00以本仓库自举场景开始，外部存量项目留作推广验证。错误只阻塞依赖该能力的切片，不以未验证状态制造PASS。T1–T5下文作为原阶段范围映射，实际派发使用自举规格B01–B08，避免T1一次涵盖全部内核。

## 3. 复核重点

1. 可用来源但已撤销/锚点歧义：不得进入有效计划，归P00/T1。
2. 中文/空格/重命名/junction/Windows命令入口：不得少算范围或切碎参数，归P01/T2/T3。
3. 多CLI/hook并发、崩溃与晚到结果：不得丢更新、复活旧attempt，归P01/T1/T2。
4. exit0却零/跳过用例、旧build、最新失败后旧绿：不得通过，归P03/T3。
5. 同权限本地篡改、hook异常/未知停止与管理员绕过：不得宣称更强安全性，归P02/T4，保障等级明确展示。

## 4. 首版纵向任务（全未执行）

这些是未来路径，不是本轮已创建文件。每个切片先固定反例，再最小实现，再通过本片与组合回归；提交/推送须另获用户授权，不默认提交。所有功能必须遵守权威规格的版本、状态、期限和退出语义，不在任务里重新解释。

### T1：可批准计划与可靠下一步（M1的一部分）

**未来文件：** `package.json`、`tsconfig.json`；`src/core/{contracts,policy,transition,coverage,action}.ts`、`src/io/{store,paths}.ts`、`src/cli.ts`；`tests/{contracts,transition,store,action}.test.ts`。

**接口：** 消费规格§5/§7实体；产生 `decideTransition(facts, command, now)`、`deriveAction(facts, now)`、`applyTransition(root, expectedSeq, command, actor)`。返回类型按规格唯一契约，CLI不另补owner/context检查。

- [ ] 固定 `unknown-schema`、`revoked-source`、`empty-tasks`、`all-blocked`、`rollback-forward`、`late-seq`、`publish-crash`、`l0-edit-rejected`、`l1-risk-upgrade` 测试，断言拒绝或保持原control，不只断言未报错。
- [ ] 执行测试并记录目标反例失败，不接受因测试导入/环境缺失产生的“目标红态”。
- [ ] 最小实现画像草稿、计划批准、单发布点/短锁、查询与动作包；不实现模型循环或ledger双权威。
- [ ] 执行 `npm ci`、`npm run typecheck`、`npm test`（须随本片定义scripts），保留退出码/实际用例；两客户端冲突和发布前后崩溃核对一致性。
- [ ] 人审计划与下一步真实场景，无当前候选时不显示验证通过；独立复核规格引用和保护边界。

### T2：一个任务可执行、登记与安全重做

**未来文件：** `src/io/{git,runner}.ts`、`src/adapters/{platform,codebuddy}.ts`、`tests/{candidate,scope,attempt,platform}.test.ts`。

**接口：** 消费T1的Plan/Control/ActionPacket；产生规格§5的Attempt/Candidate与平台能力记录；所有记录经T1 `applyTransition` 发布，不单写state。

- [ ] 固定 `argv-json`、`unicode-rename`、`git-command-error`、`packet-allow-tamper`、`protected-path-change`、`wrong-attempt`、`unresolved-child`、`redo-invalidates-downstream`。
- [ ] 记录测试确实因对应行为未实现失败；最小实现一次显式派发、实际安全结束、干净候选登记及完整增量校验。
- [ ] 实际CodeBuddy在批准试验仓执行一片并登记；拒绝/中断路径保留原工作，不换工具规避。
- [ ] 执行 `npm run typecheck`、`npm test` 并重跑P01/P02目标契约；单卡成功不得提前解释全阶段完成。
- [ ] 独立核对候选、scope与重做作废清单，实际进程树未知时不解除租约。

### T3：真实验证、覆盖、人审与归档（完成M1）

**未来文件：** `src/io/reports.ts`、`src/core/{coverage,policy,transition}.ts`的最小联动；`tests/{receipts,coverage,archive,handoff}.test.ts`。

**接口：** 消费T2 Candidate和获准runner；产生RunRequest/RunState/RunObservation/CheckReceipt/CoverageView/Finding/Archive；最终统一 `assessCoverage(facts, now)` 和转换判定，facts包含当前候选及最新受理请求状态。

- [ ] 固定 `exit-zero-no-cases`、`skipped-required-case`、`duplicate-case`、`report-path-escape`、`wrong-build-role-sample`、`new-failure-old-pass`、`new-running-old-pass`、`evidence-commit-head`、`archive-without-rtm`、`exception-core-condition`、`auxiliary-exception-valid`、`exception-expired-or-rebound`；合法辅助例外允许资格并标accepted_with_exception，必需业务例外拒绝，过期或重新绑定使例外失效。
- [ ] 最小实现报告解析、最新受理run、新鲜度、单候选综合验证、人审摘要及不可变归档，禁止worker自报PASS。
- [ ] 在P00/P03真实工作项上完成正常/边界/禁止副作用；注入错版本与缺件，应在具体门禁拒绝，不修测试降低口径。
- [ ] 执行 `npm run typecheck`、`npm test` 和批准画像中的实际命令；记录同一末片targetCommit，不拼卡级绿灯。
- [ ] 新检出不读旧聊天，独立工程师取得来源/候选/原件并复跑一项；缺原件显示缺件而非新PASS。

M1结束条件：T1–T3组合回归与一个真实变更完整通过，已知反例全部符合预期，无未处置阻塞；仍只声明“指定环境单宿主本地验证版”。

### T4：受保护合入，而不是仅本地pass（M2）

**未来文件：** `src/adapters/ci.ts`、`src/cli.ts`的ci入口、`tests/ci.test.ts`；平台配置位置由获准试点仓选择，未获授权不写客户workflow。

**接口：** 消费可信Plan/Policy/Checker与精确candidate；输出必要门禁重验及检查身份，不能消费候选pass JSON直接放行。

- [ ] 固定 `workflow-present-unprotected`、`candidate-fake-pass`、`test-entry-weakened`、`unreviewed-new-acceptance`、`merge-result-differs`、`no-secret-in-candidate`。
- [ ] 项目平台负责人确认保护规则、required status、可信检查来源、隔离执行与实际合入候选类型。
- [ ] 在授权测试分支演练有效候选放行及篡改/缺环境阻断，执行主体与无敏感凭证边界核验。
- [ ] 通过后才发布“受保护CI合入保障”；无平台可验证则保留本地模式，不悄悄替代。

### T5：跨宿主接续与采用验证（M3）

**未来文件：** 第二宿主adapter（品牌在实验前选定）、`tests/adapter-contract.test.ts`；试点报告，不创建泛化插件平台。

- [ ] 两宿主消费同一有效任务协议；首片到后片切换，无旧聊天和手填hash；拒绝、取消和缺件仍明确保持阻塞。
- [ ] 测既有AGENTS/rules的管理区块安装/卸载与幂等，原用户内容逐字保留；安装不宣称hook已触发。
- [ ] 至少6独立真实工作项/3工程师，采用相同规格、模型/权限和测试条件的配对或交叉试点；失败/退出不剔除。
- [ ] 实验前冻结指标：接手时间、人工净负担、首次送验完整率、已知误放/误阻、额外维护和采用意愿。建议额外填报中位数<=5分钟、人工净时间下降；样本结果公开，不宣称统计普遍性。
- [ ] 无净收益或维护成本超出范围时停止扩展，保留原工程流程及可读制品；模型token/cache无真实回执不填估算收益。

## 5. 历史基线的使用规则

保留正确拒绝行为作为fixture参照；下列属于必须翻转的负fixture，不锁为黄金退出码：缺gate/guard返回0、非Git/无scope静默pass、两个空清单RTM成功、driver绕过CLI上下文/锁、rollback前跳、archive前不查RTM、全blocked误完成、删除MANUAL段落过关、直接覆盖用户规则。

Python源码保持冻结，不并行维护两套新政策。旧2.0.0状态/AAEP1.0只可显式import为历史，没有当前有效的运行原件就不导入新PASS。

## 6. 每阶段评审与停止条件

| 层 | 允许结论 | 不得替代 |
|---|---|---|
| 本轮设计复核 | 契约定稿、已知问题有处置 | 不能写“所有门禁已运行” |
| 分层准入 | 按B01–B08依赖执行；本项目为首案例 | 不授权所有provider/宿主/CI/生产 |
| M1真实闭环 | 指定单宿主本地版可试用 | 不代表跨工具或合入不可绕过 |
| M2保护CI | 指定平台合入保障 | 不代表部署/外部动作保障 |
| M3采用试点 | 是否值得推广 | 不以token短/一例成功替代净收益 |

必须停止：必需来源/授权/runner缺失；关键错误被错误放行；无法确认执行停止；适配需越过已拒权限；真实业务验证只能由mock代替；新增框架复杂度没有已批准场景支持。停止时给已完成/未完成/原件/下一项可执行调查，不能把部分完成写成全部完成。

## 7. 本轮设计自检与下一动作

静态自检范围：v4.2统一实体/转换/GateId、traceability、例外、证据与计划任务覆盖；README权威链接、历史稿边界；独立反例评审及回修。验证结果写在本轮交付说明，不提前填写实验PASS。

**下一动作：** 依据自举规格完成B01验收并进入B02完整合同与转换；平台/宿主/runner在对应片前验证，不等待所有外部条件。开发中出现的问题记录到自举台账，再通过复现和回归修正具体机制，不回到无限泛化设计。
