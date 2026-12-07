# 本轮任务与阶段交付

| 任务 | 负责人 | 范围 | 依赖 | 验收 |
|---|---|---|---|---|
| D1 产物模拟/需求设计 | 主代理 | examples、.sdd导航与本变更文档 | 无 | 模拟明确NOT_RUN，真实文档清楚 |
| D2 核心合同/流程 | core-builder | src/core合同/transition/action/coverage、core测试 | D1 | 严格输入、全转换/最新运行反例 |
| D3 IO与本地执行 | io-builder | src/io、io测试 | D1，接口约定 | 路径、锁/seq、Git、真实node、XML反例 |
| D4 CLI与组合流程 | 主代理 | src/cli、CLI测试、包配置 | D2/D3 | 真实init→plan→approve→run→record→verify→review→archive |
| D5 阶段交付/审查 | 主代理+独立审查 | deliverables、问题记录 | D4 | typecheck/build/tests/全链日志、可复跑交接 |

开发次序：核心与IO独立并行；CLI集成串行；最终审查独立上下文。不以agent完成消息代替全量回归。

## 固定交付文件

- deliverables/01-stage-delivery.md：实现阶段、文件、验收、剩余能力。
- deliverables/02-test-report.md：实际命令/退出码/case与原件路径。
- deliverables/03-integration-report.md：正常全链和失败反例。
- deliverables/04-review.md：发现、影响、修法、复验。
- deliverables/05-handoff.md：入口、版本、工作区、结果、缺件、下一步。

未完成前不提前生成假PASS报告。

## 续接实施：D4、D5 收口

依据 [SD-01–08](spec.md) 和 [v4.2](../../../designs/sdd-foundation-harness-design-v4.2.md)。Node >=22.16.0；沿用当前依赖；不动冻结基线，不提交或推送。既有工作区包含尚未提交的有效实现，原地续接，不从旧 HEAD 重写。

- [x] D1：模拟目录补齐五份 `NOT_RUN` 文件，与真实交付隔离。
- [x] D4a（SD-02/04/06）：在 `tests/io.test.ts`、`tests/hardening.test.ts`、`tests/e2e.test.ts` 复现错误通过：非零退出但 JUnit 全绿、无效报告、历史引用缺损、来源漂移、未确认停止再次执行。确认红态后修正 `toolkit.ts`、`workflow.ts`、`cli.ts`，再对同组测试取绿。
- [x] D4b（SD-05/07）：扩展 `tests/e2e.test.ts` 运行两个任务，第一卡只执行其必要检查，末卡完成后才执行全候选验证。正常失败允许显式 `redo --task <id>`；最终核验后 `review --evidence <摘要>` 才可绑定批准。观察旧摘要/证据缺件、未完成最终验证和错误候选阻断。
- [x] D5（SD-03/08）：类型检查通过；先构建，再执行编译入口集成回归。保留实际退出码和原始输出；组织 [五份真实交付](deliverables/01-stage-delivery.md) 与独立复核。真实工作区不伪造产品候选、机器状态或人工批准。

未结项：B07 需要已有可取、已复核版本和真实用户批准；这不是本地夹具的 `ARCHIVED` 能替代的证据。进程树级控制为未验证能力，详见[复核](deliverables/04-review.md)。
