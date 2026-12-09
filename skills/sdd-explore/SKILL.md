---
name: sdd-explore
description: SDD Stage 1A（存量代码探索与影响面测绘）专家技能。在 explore_clarify 阶段前半段加载。负责维护项目画像（project-context.md）、扫描两跳调用链（Upstream Consumers / Downstream Providers）、探查存量可测性与历史包袱，并给出轨道建议（fast/standard/epic）。
---

# `sdd-explore` — 存量探索、可测性侦察与影响面测绘规程

## 一、 最小输入切片
1. 用户原始需求描述。
2. `.sdd/project-context.md` 与 `.sdd/changes/<changeId>/context-digest.md`。
3. 工程描述文件（仅在画像未初始化时按需读取：`package.json`、`pom.xml`、`build.gradle(.kts)`、`pyproject.toml`、`go.mod`、`Cargo.toml`、`Makefile` 及静态规范配置如 ESLint / Checkstyle / CodeCheck / Ruff / Mypy）。

---

## 二、 执行步骤与存量工程（Brownfield）四必查

### Step 1：校准 `.sdd/project-context.md`（杜绝假命令与冷启动盲扫）
- 若仍是默认占位符：快速核实语言/框架版本、模块边界、**真实存在的构建与单文件快速测试命令**（如 `node --test path`、`mvn test -Dtest=X`、`pytest path -k expr`、`go test ./pkg/...`）及是否已初始化 Git，如实写入 `.sdd/project-context.md`（严禁凭猜测写入不存在的 `npm run lint`）。
- 若为空白新建工程（Greenfield）：如实标注“当前为空工程，技术栈与验证命令待澄清与设计阶段锁定”。

### Step 2：定位切入点与两跳调用链（2-Hop Call Graph）
1. 用 `lsp` / `grep` / `glob` 定位 **1~5 个核心切入点（文件 + 精确类/函数符号）**。
2. **上游调用方（Upstream Consumers）**：谁在调用它？改动签名或返回结构会影响哪些 Controller / 页面 / RPC 调用方？
3. **下游依赖方（Downstream Providers）**：它依赖哪些 Service / DAO / 表结构 / 缓存键 / 外部配置？

### Step 3：盘点存量工程四项基线（Brownfield Readiness Check）
| 核查维度 | 必须查明的客观事实 |
| :--- | :--- |
| **1. 可复用资产** | 现有鉴权注解/中间件、统一异常与错误码、分页/请求封装、公共 UI 组件（严禁重复造轮子）。 |
| **2. 目标模块可测性** | 目标代码已有单测，还是强耦合 DB/全局单例的零单测遗留代码？单文件测试能否在数秒内独立跑通？ |
| **3. 历史双轨包袱** | 仓库内若新旧两套写法并存（如旧回调 vs 新 async、旧 XML vs 新注解），明确本次应跟随的新规范。 |
| **4. 复杂度与轨道** | `fast`（≤3 个存量文件小改且无歧义） \| `standard`（2~6 张卡单期闭环） \| `epic`（>6 张卡、新建全栈工程或跨子系统改造）。 |

---

## 三、 标准输出契约（写入 `01-explore-and-req.md` 第 1 部分）

严格按工作区 `artifactLanguage` 统一语言（`zh-CN` 用纯中文标题，`en` 用 `## Part 1: Codebase Exploration & Impact Analysis` / `Upstream Consumers` / `Downstream Providers`，严禁中英混排）：

```markdown
## 第 1 部分：存量探索与影响面
### 1.1 入口与上下游调用链
- **切入点**：`path/to/file#symbol` — 职责说明（空工程写明无存量入口）
- **上游调用方**：`path/to/caller#fn` — 调用方式与影响点
- **下游依赖方**：`path/to/dep#fn` — 依赖的表、服务或配置

### 1.2 可复用资产
- `path/to/helper` — 复用点及目标模块现有单测基线说明

### 1.3 复杂度与推荐轨道
- **推荐轨道**：`fast` | `standard` | `epic`
- **评估理由**：涉及模块范围、可测性现状与卡片规模预估
```

完成后无缝衔接执行 `sdd-clarify` 补全第 2 部分。

---

## 四、 停机红线
- ❌ 探索阶段严禁修改任何业务源码文件。
- ❌ 严禁编造未通过工具亲眼核实的文件路径、类名或脚本命令。
