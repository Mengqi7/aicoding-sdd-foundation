# Context Digest: feat-order-export
<!-- GENERATED START: 由 sdd CLI 自动刷新，请勿手改此区块 -->
- **Change**: `feat-order-export` (User Order CSV Export)
- **Track**: standard | **Phase**: 1 | **Current Stage**: implement (Task T01/1: 订单导出参数校验与 DTO 定义 [code])
- **Approved Specs**: `01-explore-and-req.md`, `02-design.md`, `03-tasks.md`
- **Completed Tasks (0/1)**: (none yet)
- **Active Task Index**: 1/1 | **Active Write Scope**: `src/models/orderExportDto.ts`, `tests/orderExportDto.test.ts`
<!-- GENERATED END -->

## 1. Key Decisions（已拍板的核心决策，后续任务必须遵守）
- [D1] Reuse csvFormatter.ts and cap sync export at 5000 rows

## 2. Dead-ends（已排除的死路 —— 严禁重走！）
- [X1] Do not buffer full ORM entities in memory

## 3. Open Notes / Next Handoff（当前交接备注）
- (暂无记录)
