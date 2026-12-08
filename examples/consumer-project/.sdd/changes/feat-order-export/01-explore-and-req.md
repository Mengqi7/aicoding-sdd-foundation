# 01. Explore & Requirements: User Order CSV Export

## Part 1: Codebase Exploration & Impact Analysis (由 `sdd-explore` 生成)
### 1.1 Existing Entrypoints & Call Chain (2-Hop)
- **Entrypoints**: `src/controllers/orderController.ts#listOrders`
- **Upstream Consumers (谁调用它)**: `src/routes/orderRoutes.ts` (`GET /api/orders`)
- **Downstream Providers (它依赖谁)**: `src/services/orderService.ts#queryOrders`, `src/utils/csvFormatter.ts`

### 1.2 Reusable Assets (严禁重复造轮子)
- `src/utils/csvFormatter.ts#formatRow` — 直接复用存量 CSV 行转义工具函数

### 1.3 Complexity Assessment & Recommended Track
- **Recommended Track**: `standard`
- **Reason**: 涉及 DTO 校验与导出服务 2 个模块，适合拆分为 2 张原子任务卡。

---

## Part 2: Clarified Requirements & Acceptance Criteria (由 `sdd-clarify` 生成)
### 2.1 Clarified Decisions (Q&A)
- **Q1 (导出上限)**: 单次同步导出上限 5,000 条，超出返回 `400 EXPORT_LIMIT_EXCEEDED`。

### 2.2 Acceptance Scenarios (Given / When / Then)
- **[REQ-01] (Normal)**: Given 合法时间区间且记录数 ≤ 5,000, When 调用导出服务, Then 返回带表头的 CSV 字符串。
- **[REQ-02] (Boundary / Error)**: Given 请求 limit > 5,000, When 调用参数校验, Then 抛出 `EXPORT_LIMIT_EXCEEDED` 错误。

### 2.3 Non-Goals & Forbidden Side Effects
- 不修改现有 `/api/orders` 分页列表接口行为。
