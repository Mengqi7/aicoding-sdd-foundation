---
name: sdd-explore
description: SDD Stage 1A（存量代码探索与影响面测绘）专家技能。在 SDD 流程处于 explore_clarify 阶段前半段时加载。负责读取或初始化项目长效画像（project-context.md）、精准扫描存量代码入口与两跳调用链（Consumers/Providers）、盘点可复用资产、评估变更复杂度并给出弹性轨道建议（fast/standard/epic）。
---

# `sdd-explore` — 存量代码探索与影响面测绘专家技能

> **核心使命**：彻底消灭 AI Coding 中“不看存量代码凭空瞎写、重复造轮子、改了一处崩了三处上下游”的顽疾。在写任何方案或代码之前，先把存量代码的真实地图画出来。

---

## 一、 最小输入切片（Required Context Inputs）

执行本技能时，优先且仅读取以下输入（不要全仓盲目 `cat` 所有文件）：
1. 用户的原始需求描述。
2. `.sdd/project-context.md`（项目级长效画像）。
3. `.sdd/changes/<changeId>/context-digest.md`。
4. 项目根目录配置文件（仅在 `.sdd/project-context.md` 尚未填写实质内容时读取，如 `package.json`、`pom.xml`、`pyproject.toml`、`tsconfig.json`）。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：检查并维护项目长效画像（`.sdd/project-context.md` —— 防冷启动盲扫）
- 读取 `.sdd/project-context.md`。
- **如果里面仍是默认占位符**：先花 1 分钟查看项目根目录结构与包管理文件，将真实的 **Tech Stack（语言/框架/版本）、Directory Layout（核心目录职责）、Standard Verification Commands（单测/类型检查/Lint命令）、Global Coding Redlines（既有命名与分层约定）** 写入 `.sdd/project-context.md`。
- **如果里面已有实质内容**：直接复用其结论，跳到 Step 2 做针对本次需求的增量探索！

### Step 2：精准定位变更入口（Entrypoints Identification）
- 使用 `grep` / `glob` / `lsp` 搜索与用户需求关键词（路由路径、实体名、组件名、错误码、函数名）直接相关的存量文件。
- 列出 **1~5 个最核心的切入点文件及精确符号名（函数/类/组件）**。

### Step 3：测绘两跳调用链（2-Hop Call Graph Mapping）
针对 Step 2 找到的核心目标模块，必须向上、向下各查清一跳：
1. **上游调用方（Upstream Consumers —— 谁在调它？）**：
   哪些 Controller、页面组件、定时任务或外部接口在调用该模块？如果修改它的入参或返回值，哪些上游文件会受影响？
2. **下游依赖方（Downstream Providers —— 它依赖谁？）**：
   它调用了哪些 Service、DAO/Repository、数据库表、缓存键、第三方 SDK 或全局配置？

### Step 4：盘点可复用资产（Reusable Assets Inventory —— 严禁重复造轮子）
在存量代码中寻找并列出本次需求**必须直接复用**的现有设施：
- 公共工具函数（如日期处理、路径归一化、加密、分页封装）
- 统一异常处理类、错误码枚举、日志记录器
- 现有鉴权装饰器 / 中间件
- 现有前端公共组件、Store 模块或 API 请求封装

### Step 5：复杂度评估与轨道推荐（Track Recommendation）
根据探索出的真实影响面，按以下客观标尺给出轨道建议：
- **`fast`（轻量快车道）**：改动范围明确且 **≤ 3 个存量文件**，不涉及跨模块重构、不改核心数据表结构、无复杂歧义。
- **`standard`（标准功能流）**：涉及 **2 ~ 8 张任务卡**体量（如新增完整前后端接口、新增业务模块、中等规模重构）。
- **`epic`（长任务分期流）**：涉及 **> 8 张任务卡**或跨多个子系统的大型改造，无法在一个阶段内稳妥交付，需分 Phase 里程碑推进。

---

## 三、 标准输出契约（Output Contract）

将探索结果写入 `.sdd/changes/<changeId>/01-explore-and-req.md` 的 **`## Part 1: Codebase Exploration & Impact Analysis`** 章节，严格包含以下结构：

```markdown
## Part 1: Codebase Exploration & Impact Analysis
### 1.1 Existing Entrypoints & Call Chain (2-Hop)
- **Entrypoints**:
  - `path/to/file.ts#symbolName` — 职责说明
- **Upstream Consumers (谁调用它)**:
  - `path/to/caller.ts#callerFn` — 调用方式与受影响点
- **Downstream Providers (它依赖谁)**:
  - `path/to/dep.ts#depFn` — 依赖的数据表/服务/工具

### 1.2 Reusable Assets (严禁重复造轮子)
- `path/to/util.ts#helper` — 在本次变更中用于...

### 1.3 Complexity Assessment & Recommended Track
- **Recommended Track**: `fast` | `standard` | `epic`
- **Reason**: 预计涉及 N 个文件變更，属于...
```

完成 Part 1 后，**无缝衔接加载或执行 `sdd-clarify` Skill**，继续完成同一份文档的 `Part 2`。

---

## 四、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **红线 1（严禁动代码）**：在 `explore_clarify` 阶段**绝对禁止修改任何业务源码文件**！此时只做只读侦察。
- ❌ **红线 2（严禁编造路径）**：报告中写出的每一个文件路径和函数名，都必须是你刚刚通过 `read` / `grep` / `glob` 亲眼确认存在于仓库中的真实路径，严禁凭幻觉臆造。
- ❌ **红线 3（严禁浅尝辄止）**：不能只搜到一个文件名就停下，必须打开核心文件确认其真实的入参、返回值和上下游引用。
