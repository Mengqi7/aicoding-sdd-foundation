---
name: sdd-archive
description: SDD Stage 6（变更归档、三节交付总结与长效记忆沉淀）专家技能。在沙箱验证获人工批准进入 archive 阶段后加载。负责编写 05-summary.md，去重提炼全局架构决策与 Dead-ends 至 project-context.md，并将状态置为 archived。
---

# `sdd-archive` — 变更归档、一致性收口与长效记忆沉淀规程

## 一、 最小输入切片
1. `.sdd/project-context.md`、`context-digest.md`、`04-verify-report.md` 及 `05-summary.md`。

---

## 二、 归档收口三步法

### Step 1：编写归档总结并清理过程态残余（`05-summary.md`）
1. 按工作区 `artifactLanguage` 统一语言填写 `05-summary.md`（若为 Epic 多期项目，按 Phase 增量累积保留各期成果与实证链接）。
2. **一致性收口检查**：
   - 若整项目全部完成，同步清理 `03-tasks.md` 中“待下一轮补齐某期卡片”等过时的计划态表述；
   - 核对 `.sdd/project-context.md`（及 `.sdd/config.json`）中的构建/测试命令与工程真实描述文件（`package.json` / `pom.xml` / `pyproject.toml` / `go.mod` / `Makefile`）一致，清除不存在的假脚本。

### Step 2：去重提炼全局记忆至 `.sdd/project-context.md`
审视 `context-digest.md` 中的关键决策与已排除死路（`Dead-ends`）：
- **只升华跨变更通用规则**：将全局分层红线、新增公共复用入口、跨平台/底层框架共性大坑提炼为 1~2 行精炼规则合入 `.sdd/project-context.md`（与既有条目去重合并，使全文始终控制在 **100 行以内**，严禁把单次业务的局部字段细节塞进全局画像）。

### Step 3：完成归档闭环（`archived`）
1. 运行 `sdd check` 确认 `05-summary.md` 章节完整且无未填占位符。
2. 运行 `sdd advance` 将当前状态正式置为 `archived`（归档阶段严禁偷改任何业务源码；如发现遗漏问题必须先 `--back-to implement` 重新验证）。
3. 若仍有未执行的后续分期（`phase > activePhase`），提示用户确认后运行 `sdd advance --next-phase` 开启下一期；若全部完成，输出精炼交付报告。

---

## 三、 标准输出契约（写入 `05-summary.md`，严格对齐三节模板）

```markdown
# 05. 归档总结: <需求标题>

## 1. 已交付能力与边界
- 已完成能力与覆盖的 `REQ-01..N` 范围、实测通过指标及当前交付边界。

## 2. 核心文件与契约变更
- 核心新增/修改模块路径、对外接口契约及真实启动/验证命令。

## 3. 已沉淀的决策与死路（Dead-ends）
- **[沉淀决策]**：已合入 `.sdd/project-context.md` 的长效架构约定...
- **[沉淀死路]**：已合入 `.sdd/project-context.md` 的底层避坑红线...
```
