# 任务清单（04-tasks）

> 每张卡必须能被单独执行、单独验证。缺「运行入口 / 断言 / 证据」任一，`gate_tasks` 会拦。
> `改动范围` 是白名单：`sdd.py guard` 用 git 实际改动比对，越界即失败。

## FR-01-T1 用户表迁移

- 来源：FR-01
- 优先级：P0
- 批次：W1
- 状态：todo
- 运行入口：`npm run migrate`
- 前置数据：测试库可用
- 断言：users 表存在，含 email 唯一索引
- 证据：迁移输出日志
- 证据产出：.sdd/evidence/FR-01-T1/
- 改动范围：migrations/**, src/db/schema.ts
- 依赖：无

## FR-01-T2 登录接口

- 来源：FR-01
- 优先级：P0
- 批次：W1
- 状态：todo
- 运行入口：`curl -X POST localhost:3000/api/login`
- 前置数据：一条有效用户记录
- 断言：正确凭证 200 且返回 access_token；错误凭证 401 且错误体不含堆栈
- 证据：两次响应体 JSON
- 证据产出：.sdd/evidence/FR-01-T2/
- 改动范围：src/modules/auth/**, tests/auth/**
- 依赖：FR-01-T1
