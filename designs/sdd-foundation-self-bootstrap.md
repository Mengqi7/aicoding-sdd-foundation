# 本项目自举开发：需求、切片与证据闭环

> 2026-12-07；依据用户本轮指示，把本项目作为首个真实开发案例。产品架构唯一源仍为 [v4.2](sdd-foundation-harness-design-v4.2.md)，本文件只定义开发本项目的需求映射、任务及过程记录。首片在本地执行条件具备后开工；未通过的后续集成不标已支持。

## 1. 验证命题与边界

H1：明确的规格、反例与唯一判定内核能减少本项目开发中的错误放行。
H2：文件化有效事实、失败记录与版本交接能让开发Agent不依赖原聊天继续工作。
H3：逐片验收与使用上一已验证版本治理后续工作，可以把理论变成可用CLI。
H4：本项目净生产力收益和跨项目通用性尚待测量；自举做成不等于已证明推广，一次失败也不能直接归因为整个架构不可行。

“自进化”是受控工程闭环：问题→可复现事实→分类/假设→最小修订→实现→回归→独立复核→有效知识。不是让模型自动重写门禁、降低验收或把自身评分当改善。

## 2. 自举需求与验收映射

| ID | 开发本项目必须满足的结果 | 正例/反例与证据 | 切片 |
|---|---|---|---|
| SB-01 | 对当前任务计算资格，清楚给出阻塞与下一步 | 合法任务可推进；空/全blocked/未通过检查拒绝；纯函数测试和独立字面期望 | B01 |
| SB-02 | 严格合同、输入拒绝、版本与来源不漂移 | 未知schema、撤销来源、额外字段拒绝；合法输入稳定输出 | B02 |
| SB-03 | CLI可运行且不破坏用户现场 | 子进程init/go/board、重复init不覆盖、中文路径、错误退出码；真实临时目录 | B03 |
| SB-04 | 控制发布与恢复可信 | 两进程seq冲突、崩溃发布、孤儿记录不采纳、未知活动保持阻塞 | B04 |
| SB-05 | 实际候选完整增量受控 | 临时Git新增/删改/重命名、基线绕路、protected路径拒绝；不要求自动commit客户仓 | B05 |
| SB-06 | 真实检查和当前覆盖 | Node子进程/JUnit解析；零/skip/最新失败压旧绿，完整有效场景通过 | B06 |
| SB-07 | 本项目可以受自己的已验证版本治理 | 上一版产生下一片材料和记录，本片由独立测试/人审裁决；新会话复跑一项 | B07 |
| SB-08 | 暴露的问题进入可验证改进，而非口头复盘 | 一项实发问题完整复现→修复→回归，保留前后证据；无问题不造案例 | 所有片 |
| SB-09 | 宿主/插件/CI只按实测范围扩展 | adapter版本协议、取消与拒绝；CI保护、第二宿主另验 | B08 |

## 3. 逐步自举，不循环认证

阶段0：底座不存在。人工依规格/本文件管理任务，Node测试与Git diff提供证据。不得使用冻结Python的fail-open入口认证完成。
阶段1：基础CLI出现。已通过独立检查的版本可生成计划/动作包/记录；未实现的判定仍人工确认，标明治理强度。
阶段2：版本N可治理N+1。治理工具固定N的可取版本/包摘要，测试N+1在独立进程/临时目录执行；新版本无法修改旧版政策、已冻结用例和原件以获得通过。
阶段3：真实CLI端到端与中途交接后，再扩宿主adapter和CI；没有外部项目证据不宣称普遍适用。

测试夹具不是用户项目业务实测；本产品的真实用户场景是运行实际CLI、检查生成文件/退出状态/恢复结果。Node测试可以是本工具的原生验收，JUnit适配在B06开发，不强求B01之前已有JUnit runner。

## 4. 切片计划与首片执行合同

所有切片：只修改列出的产品文件/测试与必要包配置，保留scripts/templates/sdd.config.json和用户.codebuddy；不提交/推送，不安装全局工具，不做生产操作。每片写先失败的行为测试、最小实现、全量回归和独立审查。

| 切片 | 最小产物/未来文件 | 前置条件 | 完成条件 |
|---|---|---|---|
| B01 资格判定 | src/core/eligibility.ts、tests/eligibility.test.ts；采用Node内建TS剥离运行纯类型可擦除代码 | Node>=22，node:test可用，用户本轮本地编码授权 | 至少合法/空任务/全blocked/缺必要门禁/skipped/n-a不合法反例；真实red/green。仅有必要资格，不能冒充全转换 |
| B02 合同与转换 | src/core/contracts.ts、transition.ts、action.ts；测试；package.json/lock/tsconfig | B01完成；锁定TS和类型依赖且安装成功 | 完整schema/枚举、转换、输入/来源、L0/L1、最新运行/例外反例；typecheck和test通过 |
| B03 可用入口 | src/cli.ts、src/io/paths.ts、CLI测试 | B02 | 实际子进程init/go/board/plan；写范围、退出码、既有内容不覆盖 |
| B04 可靠记录 | src/io/store.ts、并发/崩溃测试 | B03、对应P01存储探针 | 单control发布、seq、原件、恢复规则实际通过 |
| B05 候选 | src/io/git.ts、candidate/scope测试 | B04、Git路径/基线探针 | 真实临时Git完整增量、晚到拒绝、redo下游失效 |
| B06 验证交付 | src/io/runner.ts、reports.ts、coverage/归档与测试 | B05、结构argv/报告/进程探针 | actual CLI+Node子进程+JUnit三类证据区分，最终同candidate验证/人审/归档 |
| B07 自举接续 | 本项目next slice计划/证据、handoff测试 | B06经独立复核的版本可取 | 上一版管理下一真实变更，fresh会话取得版本并复跑，不继承旧PASS |
| B08 扩展 | 已批准宿主/CI adapter及限定试点 | 对应P02/受保护CI/第二宿主实验 | 只发布实际验证能力，外部项目收益另测 |

### B01精确边界

不是完整Plan schema/状态机。定义最小、显式DTO：tasks（id/status）、gates（id/applicability/verdict/freshness/reason）；只用于本片测试。DTO最终收敛进contracts，禁止扩张成与v4.2并行的状态协议。Gate采用架构四态与freshness，门禁列表不得为空，必要门禁pass+current才允许；n/a仅对not_applicable、理由非空且政策判定current有效；所有stale/missing均拒绝；B01不实现辅助例外或完整必要GateId清单。

资格输出 `{allowed:boolean, blockers:Array<{code:string,subject:string}>}`；code在本片固定为EMPTY_TASKS/MISSING_GATES/TASKS_INCOMPLETE/GATE_FAILED/GATE_SKIPPED/EVIDENCE_NOT_CURRENT/INVALID_APPLICABILITY。函数 `assessEligibility(input: EligibilityInput): EligibilityDecision` 不读文件、不调模型、不获取隐式时间、不写状态。不把函数allowed=true当用户需求已完成。

开发步骤（B01已执行，限定纯资格判定）：
- [x] 创建行为测试：合法完成允许；空任务/空门禁、todo/doing/blocked、fail/skipped、stale/missing、无效n/a均拒绝；输入不变。
- [x] 最小可导入占位取得13项断言失败，显式捕获退出码1；历史原始红态文件未保存，消息证据不冒充原件。
- [x] 最小实现后取得13项通过；独立审查再发现空门禁/n-a新鲜度，新增3项真实失败后修复；最终16项通过、退出码0、无skip。
- [x] 独立限定复核关闭两项错误放行；完整schema/类型检查留B02，Node实验性TS剥离警告保留披露。原始绿色结果见 `.sdd/local/bootstrap-evidence/b01-green.log`。

## 5. 开发中问题与证据记录

开发过程记录位置：`designs/self-bootstrap/issues.jsonl`（可分享脱敏问题台账）、`designs/self-bootstrap/progress.json`（人工过程快照，**不是产品Control schema**）；原始命令输出放`.sdd/local/bootstrap-evidence/`且忽略Git。B01之前不存在产品记录器，人工工具直接写台账；后续导入只作历史，不制造新PASS。

Issue字段：id、sliceId、requirementIds、observedAt、category(requirement/design/implementation/test/environment/adapter/usability)、observation、reproduction、expected、actual、versionRefs、evidenceRefs、hypotheses、decision、fixRefs、regressionRefs、status(open/reproduced/fixed/verified/deferred)、impact、verificationLimit。id按sb-issue-001递增；证据以文件/命令/版本定位，无凭证正文。不能用LLM自述根因填confirmed。

Process snapshot字段：schemaVersion="bootstrap/1"、activeSlice、governor(manual/verified-version)、sourceRefs、implementedCapabilities、unverifiedCapabilities、latestVerification、openIssueIds、nextAction。查询成功≠验证通过；台账未出现问题不等于无缺陷。

变更与闭环：先写观察和复现，区分假设→验证；最小修法绑定规格/测试；修后实际重跑；由独立评审核对结果，才verified。属于语义/架构变化时更新v4.2的对应小节和修订记录，保持验收不降低；仅实现缺陷不重写全部设计。暂缓问题有影响/理由/下一步，不能藏进已完成。

每片证据：输入规格摘要、开发前版本/工作区差异、实际命令与退出码、red/green目标失败、case列表、真实入口观察、审查发现及处置、仍未验证能力。禁止提交自己的源码只为了获取commit身份；工作树阶段记录文件hash和HEAD作开发证据，正式产品candidate/版本N治理N+1依可取版本规则，不混称二者。

## 6. 自进化的验收与推广

不是“开发有问题即证明理念正确”。先判断具体机制是否发现/阻断问题、修复是否产生反例回归、控制负担是否值得。每片记录返工、额外填报、环境等待和范围变化；无法精确计时填unknown，不估算token收益。

自举验收：真实CLI主路径完成、指定负例阻断、一次fresh接续、实发问题如有则闭环，代码/包/证据可复现。推广验收：第二宿主、至少一种不同项目类型、独立工程师、同等资料对照和净负担；自举通过只证明本项目实证路径，不自动批准全面推广。

## 7. 当前现场与下一步

2026-12-07实际只读检查：Node 22.16.0、npm 10.9.2、Git 2.45.1.windows.1，node:test可用；原仓库没有package.json，未发现PATH上的tsc。开发前HEAD为7e65c20eb290efd922c4f2deb88ce648e2d8400e，工作区已有本轮设计改动及.codebuddy未跟踪项，全部保留。

首片可以使用Node自带实验性TS剥离执行真实测试，不需要预装TS编译器；完整类型校验在B02锁依赖后执行。若Node TS剥离试验失败，则B01只阻塞该执行入口，不能改为假测试或全面重开架构。
