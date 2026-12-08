---
id: T01
phase: 1
title: <简明任务名称>
dependsOn: []
writeScope:
  - src/example.ts
  - tests/example.test.ts
verifyCmd: npm test -- tests/example.test.ts
---

# Task T01: <简明任务名称>

## 1. Goal & Requirement Mapping
- **Covers Requirements**: `REQ-01`
- **Target Outcome**: 一句话说明本卡完成后达成的可验证效果。

## 2. Context & Contract References
- **Read Scope**: `src/existing.ts`, `.sdd/changes/<id>/02-design.md#Section-3`
- **Key Contract**: 简述需要遵守的函数签名、接口字段或状态约束。

## 3. Implementation Steps
1. ...
2. ...

## 4. Verification & Test Cases
- **Command**: `npm test -- tests/example.test.ts`
- **Required Cases**:
  - [ ] Happy path: ...
  - [ ] Edge / Error case: ...
