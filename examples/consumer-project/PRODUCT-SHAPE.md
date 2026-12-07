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
    deliverables/                阶段交付、测试、集成、评审、交接
  local/                         原始结果/锁/执行包（实际使用不入Git）
```

真实使用：工具init建立目录，plan引入任务、批准；run生成包、record核候选；verify执行真实检查；review批准当前摘要；archive重判资格。示意中不制造历史测试报告或通过记录。
