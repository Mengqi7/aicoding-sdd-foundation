# 接入后产物形态（模拟，非运行证据）

此目录不是外部真实项目测试，也不是插件适配。只是用户要求的最终接入产物示意；所有控制数据为合成展示，不能作为自举门禁PASS。

```text
.sdd/
  project.json                   项目画像
  policies/checks.json           执行/验收政策
  changes/sample-change/
    spec.md                      需求、正反场景
    design.md                    当前事实、最小设计、风险
    tasks.md                     任务拆分与阶段概貌（人读）
    plan.json                    机器任务/检查/来源
    control.json                 当前节点（示意DRAFT）
    records/                     实际工具将生成不可变历史
    deliverables/                五份固定交付（全部 NOT_RUN）
  local/                         原始结果/锁/执行包（实际使用不入Git）
```

从 [需求](.sdd/changes/sample-change/spec.md) → [设计](.sdd/changes/sample-change/design.md) → [任务](.sdd/changes/sample-change/tasks.md) → [交付进度](.sdd/changes/sample-change/deliverables/overview.md) 阅读。示例 JSON 是结构示意，不是可导入的批准计划，也不制造历史测试报告或通过记录。

真实使用：工具 `init` 建立目录，`plan` 引入任务，`approve` 批准；`run` 生成包、`record` 核对真实候选；`verify` 收集证据；`review` 核对并批准当前摘要；`archive` 重新判定资格。
