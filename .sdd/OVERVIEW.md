# 自举交付总览

本目录采用产品固定布局：`.sdd/project.json`、`.sdd/policies/`、`.sdd/changes/<id>/`、`.sdd/local/`。当前案例为aicoding-sdd自身，源码不放这里，原始日志只在被Git忽略的local。

## 两种产物，禁止混用

- `examples/consumer-project/.sdd/`：接入后最终形态示意，全部模拟，不能作PASS证据。
- `.sdd/changes/self-development/`：本项目真实需求、设计、任务和各阶段交付；机器控制记录必须经本地CLI生成，不人工伪造。

## 流程概貌与范围

需求→设计→任务拆解→开发→分阶段交付→测试→本地集成→评审→归档→交接。

本轮完成本地CLI，不做外部真实项目、插件/宿主适配、CI部署。开发分工可多Agent，产品使用仍单活动变更顺序推进；主代理负责共享合同、集成和证据收口。

## 阶段导航

1. [需求](changes/self-development/spec.md)
2. [设计](changes/self-development/design.md)与[范围修订](changes/self-development/scope-revision.md)
3. [任务与交付清单](changes/self-development/tasks.md)
4. [当前进度](changes/self-development/progress.md)与[开发问题台账](changes/self-development/development-issues.md)
5. [阶段交付](changes/self-development/deliverables/01-stage-delivery.md) · [测试](changes/self-development/deliverables/02-test-report.md) · [集成](changes/self-development/deliverables/03-integration-report.md) · [评审](changes/self-development/deliverables/04-review.md) · [交接](changes/self-development/deliverables/05-handoff.md)
6. [历史自举问题](../designs/self-bootstrap/issues.jsonl)
7. `local/bootstrap-evidence/`：当前会话实跑原件使用 `continue-` 前缀；模拟示例不进入这里。

完成状态以实际测试与交付报告为准，不以模板存在或Agent自报完成为准。
