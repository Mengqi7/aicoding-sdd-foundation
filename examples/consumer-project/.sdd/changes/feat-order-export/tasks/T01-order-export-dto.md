---
id: T01
phase: 1
title: 订单导出参数校验与 DTO 定义
dependsOn: []
writeScope:
  - src/models/orderExportDto.ts
  - tests/orderExportDto.test.ts
verifyCmd: npm test -- tests/orderExportDto.test.ts
---

# Task T01: 订单导出参数校验与 DTO 定义

## 1. Goal & Requirement Mapping
- **Covers Requirements**: `REQ-01`, `REQ-02`
- **Target Outcome**: 实现 `validateOrderExportQuery` 并在 limit > 5000 时抛出 `EXPORT_LIMIT_EXCEEDED`。
