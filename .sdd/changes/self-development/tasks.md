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
