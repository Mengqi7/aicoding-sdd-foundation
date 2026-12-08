---
name: sdd-design-ui
description: SDD Stage 2B（前端界面、组件树、状态流与交互状态矩阵设计）专家技能。当 SDD 处于 design 阶段且变更涉及前端页面、Web组件、路由或用户交互时按需加载。负责对齐项目存量 UI 设计系统，规划组件拆分与 Props/Store 数据流，并强制显式设计 5 大界面状态（Initial/Loading/Empty/Success/Error）与 API 绑定映射，写入 02-design.md 第 5 节。
---

# `sdd-design-ui` — 前端组件、交互状态矩阵与视觉设计专家技能

> **核心使命**：解决 AI 写前端代码时常见的“不看项目现有组件库自己乱写原生标签、一个 `.vue/.tsx` 文件堆两千行不拆组件、只写正常态漏掉 Loading/空状态/报错态、前端字段与后端接口对不上”四大顽疾。

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/project-context.md`（确认前端框架 Vue3/React、状态管理 Pinia/Zustand/Redux、样式方案 Tailwind/SCSS/CSS Modules 及现有 UI 组件库）。
2. `.sdd/changes/<changeId>/01-explore-and-req.md`。
3. 刚刚由 `sdd-design-arch` 写入 `.sdd/changes/<changeId>/02-design.md` 的第 1~4 节（特别是第 3/4 节的 DTO 与 API 契约）。
4. 项目中 1~2 个现有的同类型页面/组件文件（用于对齐布局风格、主题变量与代码组织习惯）。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：对齐存量设计系统与审美基线（Design System Alignment）
- **存量项目**：严格复用项目现有的设计 Token（颜色变量 `--primary`、间距、圆角、字体）及基础组件（Button、Modal、Table、Form、Toast/Message），严禁混入风格迥异的内联硬编码色值。
- **新建页面/独立界面**：确立清晰的视觉层次（Visual Hierarchy）、留白节奏与响应式断点（Desktop / Mobile 适配策略），避免千篇一律的简陋堆砌。

### Step 2：组件层级树与职责拆分（Component Tree & Props/Events Contract）
遵循 **“容器组件（Page/Container）管状态与请求，展示组件（Presentational）管渲染与事件抛出”** 的原则：
- 严禁把所有弹窗、表格、复杂表单全塞进一个巨型单文件组件（SFC > 400 行必须拆分）。
- 画出清晰的组件树，并标明父子组件之间的 **`Props`（输入）** 与 **`Events / Callbacks`（输出）**。
- 明确哪些状态放在组件局部（Local `ref/useState`），哪些需要提升到全局 Store（如 Pinia / Redux）或 URL Route Query 中（确保刷新页面筛选条件不丢失）。

### Step 3：强制定义 5 大界面交互状态矩阵（The 5-State UI Matrix）⭐ 核心防漏机制
任何涉及异步数据或用户交互的界面，**必须显式设计全部 5 种状态**，严禁只设计 Happy Path：

| 状态维度 | 触发条件 | 界面视觉与交互表现（必须具体说明） |
| :--- | :--- | :--- |
| **1. Initial（初始态）** | 页面首次挂载或未执行搜索前 | 默认篩选值是什么？按钮是否可用？ |
| **2. Loading（加载/提交中）** | 发起接口请求或点击提交按钮期间 | 使用骨架屏（Skeleton）还是 Spinner？**提交按钮必须置为 `loading/disabled` 防止重复点击！** |
| **3. Empty（空数据态）** | 接口正常返回但列表为空 `[]` | 显示什么空状态插画/提示文案？是否提供“重置筛选”或“立即新建”引导按钮？ |
| **4. Success（成功态）** | 数据加载成功或操作提交成功 | 列表分页/虚拟滚动规则？操作成功后是弹 Toast、关闭弹窗还是刷新局部列表？ |
| **5. Error（异常报错态）** | 网络断开、接口 4xx/5xx 或表单校验失败 | 表单项内联红字提示还是全局错误提示？是否保留用户已填写的表单内容不丢失？是否提供“重试”按钮？ |

### Step 4：前端交互与后端 API 契约绑定映射（API Binding Map）
将组件中的每个用户动作（如挂载、翻页、点击导出、提交表单）与 `02-design.md` 第 4 节定义的后端 API 签名、字段名一一对应，消灭前后端联调偏差。

---

## 三、 标准输出契约（Output Contract）

将前端设计补充写入 `.sdd/changes/<changeId>/02-design.md` 的 **`## 5. Frontend UI & Interaction State Matrix`** 章节：

```markdown
## 5. Frontend UI & Interaction State Matrix
### 5.1 Design System & Layout Conventions
- **Reused UI Components**: ...
- **Route & Store Binding**: ...

### 5.2 Component Hierarchy & Props/Events
- `UserListPage` (Container)
  - `UserFilterBar` — Props: `initialFilters` | Emits: `search(filters)`, `reset()`
  - `UserExportButton` — Props: `currentFilters`, `disabled` | Emits: `exportSuccess()`

### 5.3 The 5-State Interaction Matrix
- **Initial**: ...
- **Loading**: 点击导出后按钮进入 loading 态并禁用，防止并发重复点击。
- **Empty**: 当表格总数为 0 时，禁用导出按钮并悬浮提示“当前无数据可导出”。
- **Success**: 文件流触发浏览器下载后，恢复按钮状态并弹出 `Message.success('导出成功')`。
- **Error**: 捕获 `EXPORT_LIMIT_EXCEEDED` (400) 时，弹出警告提示用户缩小时间范围。

### 5.4 UI-to-API Binding
- `UserExportButton@click` ➔ 调用 `exportUsersApi(filters)` (`POST /api/v1/users/export`)
```

完成后运行 `npx sdd check` 与 `npx sdd advance`，向用户展示 **《🛑 阶段决策确认卡 2：架构选型、接口契约与前端交互设计》**，等待人工审核确认！

---

## 四、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **禁止按钮无防抖/无 Loading 锁**：所有写操作/导出/提交按钮必须在设计中明确防重复点击机制。
- ❌ **禁止前端自创接口字段名**：所有绑定字段必须 100% 来自第 3、4 节定义的 DTO 与 API 契约。
- ❌ **禁止遗漏 Empty 与 Error 状态**：没有设计空状态和报错恢复路径的 UI 设计一律视为不合格。
