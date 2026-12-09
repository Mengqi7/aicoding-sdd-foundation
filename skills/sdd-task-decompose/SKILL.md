---
name: sdd-task-decompose
description: SDD Stage 3（智能任务拆解、颗粒度控制与长任务分期）核心专家技能。在 decompose 阶段加载。负责将 02-design.md 拆解为带独立秒级验证命令、精确 writeScope 与 designSections 切片声明的原子任务卡（tasks/T*.md），并通过 sdd check 自动同步至 state.json。
---

# `sdd-task-decompose` — 原子任务拆解、分期与存量快速验证规程

## 一、 最小输入切片
1. `context-digest.md`、`01-explore-and-req.md`（核对 `[REQ-01..N]`）及 `02-design.md`（核对文件变更表与契约章节号）。

---

## 二、 分期评估与原子任务卡黄金四定律

### Step 1：对照设计文件清单重估规模与分期
- **常规单期（总卡数 ≤ 6 张）**：全部设为 `phase: 1` 一次性生成。
- **长任务 / Epic（总卡数 > 6 张或从 0 到 1 全栈工程）**：在 `03-tasks.md` 划分为可独立验收的里程碑（如 Phase 1 契约与存储底座 ➔ Phase 2 核心业务服务/API ➔ Phase 3 前端页面与集成验收），优先细化当前 `activePhase` 的任务卡。

### Step 2：原子任务卡四条硬标尺
1. **单卡高内聚与前后端解耦（Write Scope Budget）**：
   - 每张卡聚焦 **1~4 个核心逻辑文件**（在 Java Spring / NestJS 等强分层工程中允许连带配套 DTO/Mapper/模块装配与单测共 ≤8 个高内聚文件，净增逻辑控制在 ~300 行内）。
   - **禁止跨端混改**：非 `fast` 轨道严禁把后端核心业务服务改造与前端页面开发塞进同一张卡（`sdd check` 会对全仓通配符与跨前后端耦合发出 `BROAD_TASK_SCOPE` 预警）。
2. **秒级独立可验证命令（Fast Targeted `verifyCmd`）**：
   - 每张卡必须与单元测试同卡闭环，严禁拆成“纯写代码卡 + 纯补测试卡”。
   - **存量工程铁律**：`verifyCmd` 必须精确指向本卡相关的单测文件或测试类（如 `node --test tests/x.test.ts`、`mvn test -Dtest=UserServiceTest`、`pytest tests/test_user.py`），禁止每张卡跑耗时数十分钟的全仓套件；若修改零单测遗留核心类，首卡须先补齐锁定既有行为的特征测试（Characterization Test）。
3. **规范编号与单向无环依赖（DAG）**：
   - `id` 严格采用 `T01`, `T02`... 格式；`dependsOn` 只能依赖同阶段或更早阶段的前序卡。
4. **RTM 真实闭合与设计章节显式锚定**：
   - `03-tasks.md` 区分“直接业务验收卡”与“前置底座卡”；每张任务卡正文须写出覆盖的 `REQ-xx`；Epic 分期延后实现的需求必须在 `03-tasks.md` 显式标注 `DEFERRED: Phase N`（或 `延期：Phase N`，`N > 当前期`）。
   - 在 Frontmatter 填写 `designSections: ["3.2", "4.1"]` 声明本卡所需 `02-design.md` 章节号，供上下文切片器精准投喂（`§1` 全局红线会自动置顶保留）。

---

## 三、 任务卡标准模板（`tasks/T*.md`）与同步流程

Frontmatter 键名固定英文，`writeScope` 统一使用 `/` 正斜杠，正文语言与 `artifactLanguage` 保持一致：

```markdown
---
id: T01
phase: 1
title: 导出参数契约与上限校验
dependsOn: []
designSections: ["3.2", "4.1"]
writeScope:
  - src/export/exportValidator.ts
  - tests/export/exportValidator.test.ts
verifyCmd: npm test -- tests/export/exportValidator.test.ts
---

# 任务 T01: 导出参数契约与上限校验

## 1. 目标与需求映射
- **覆盖需求**：`REQ-01`, `REQ-03`
- **交付结果**：实现导出查询参数解析与 10,000 条上限校验纯函数并通过单测。

## 2. 读取范围与契约引用
- **文件及章节**：`02-design.md` 第 1、3.2、4.1 节，`src/common/errors.ts`
- **锁定契约**：超限返回错误码 `EXPORT_LIMIT_EXCEEDED`，不改动既有分页类型。

## 3. 实施步骤
1. 实现参数解析与边界校验函数。
2. 编写正常参数、0 条空边界与 >10,000 条超限三类单元测试。

## 4. 验收条件与用例
- **验证命令**：`npm test -- tests/export/exportValidator.test.ts`
- **必测场景**：
  - [ ] 正常路径：合法筛选返回规范结构
  - [ ] 边界与异常路径：空筛选默认兜底；超限抛出 `EXPORT_LIMIT_EXCEEDED`
```

生成 `tasks/T*.md` 与 `03-tasks.md` 后，在终端运行 `sdd check`（或 `npx sdd check`）自动同步入库并核验无 `INVALID_FRONTMATTER` / `UNCOVERED_REQUIREMENT`，随后运行 `sdd advance` 向用户展示《阶段决策确认卡 3》。
