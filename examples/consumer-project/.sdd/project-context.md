# Project Context & Engineering Conventions (order-service)

## 1. Tech Stack & Runtime
- **Language / Runtime**: (e.g., TypeScript 5.x, Node.js >= 22)
- **Frameworks & Core Libraries**: (e.g., Express / Vue 3 / Pinia)
- **Test Runner**: `npm test`

## 2. Directory Layout & Module Boundaries
- `src/core/`: 核心领域与状态逻辑（纯函数优先）
- `src/cli.ts`: 命令行交互入口
- `tests/`: 单元与集成测试

## 3. Standard Verification Commands
- **Unit Test**: `npm test`
- **Typecheck / Lint**: `npm run typecheck`

## 4. Global Coding Redlines
- 遵循仓库既有命名、错误处理与模块化规范，严禁引入未经批准的外部重型依赖。
