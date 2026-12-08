---
name: sdd-archive
description: SDD Stage 6（变更归档、交付总结与长效避坑经验沉淀）专家技能。当本地沙箱验证通过人工最终验收、进入 archive 阶段时加载。负责编写精炼的 05-summary.md 交付总结，将本次变更在 context-digest.md 中积累的高价值架构决策与“死路警示（Dead-ends）”提炼沉淀至项目级 .sdd/project-context.md，并调用 sdd advance 完成最终归档。
---

# `sdd-archive` — 变更归档、交付总结与长效记忆沉淀专家技能

> **核心使命**：好记性不如烂笔头。普通开发做完一个需求就把过程全忘了，下次换个会话或换个人又在同一个底层坑里摔跤。本技能在需求圆满交付的最后一步，将本次变更的**架构演进事实**与**血泪踩坑经验（Dead-ends）**提炼升华为项目的长效工程资产。

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/project-context.md`（项目级长效画像）。
2. `.sdd/changes/<changeId>/context-digest.md`（重点查看本次变更积累的所有 `Key Decisions` 与 `Dead-ends`）。
3. `.sdd/changes/<changeId>/04-verify-report.md`。
4. `.sdd/changes/<changeId>/05-summary.md`。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：编写精炼的变更交付总结（`05-summary.md`）
用最清晰的工程语言（方便日后 Code Review、写 Release Notes 或 PR 描述）填写 `.sdd/changes/<changeId>/05-summary.md`：
1. **交付能力概览（Delivered Capabilities）**：一句话说明解决了什么问题、交付了哪些核心功能（对应 `REQ-01..N`）。
2. **核心文件与契约变更清单（Key File & Contract Changes）**：列出新增/修改的核心模块路径、对外暴露的新接口/命令/配置项。
3. **验证结果摘要（Verification Summary）**：简述单测与沙箱实证结果。

### Step 2：提炼长效记忆至 `.sdd/project-context.md`（Promote Institutional Memory ⭐）
审视本次 `.sdd/changes/<changeId>/context-digest.md` 中的 `Key Decisions` 和 `Dead-ends`：
- **筛选标准**：如果某条决策或死路具有**跨变更的全局参考价值**（例如：“本项目在 Windows 下对比路径必须调 `normalizeRelPath`”、“某模块严禁在循环内同步刷盘”、“新增了某个公共工具函数供后续复用”），将其提炼为 1~2 行精炼条目，补充更新到 `.sdd/project-context.md` 的对应章节（`Directory Layout` 或 `Global Coding Redlines`）中！
- *(注：仅属本次临时局部尝试的无价值琐碎记录无需升华到全局，避免撑大 `project-context.md`。)*

### Step 3：完成归档闭环（Finalize Archive）
1. 运行 `npx sdd check` 确认 `05-summary.md` 已完整生成。
2. 运行：
   ```bash
   npx sdd advance
   ```
   CLI 会将当前变更状态正式置为 `archived`。
3. 向用户输出简明清晰的 **《🎉 SDD 变更交付完成报告》**，结束本次开发流程。

---

## 三、 标准输出契约（Output Contract — `05-summary.md`）

```markdown
# 05. Change Archive Summary: <Change Title>

## 1. Delivered Capabilities
- 完成了...（覆盖 `REQ-01` ~ `REQ-03`）。

## 2. Core File & Contract Changes
- `src/...`: 新增/修改了...
- `tests/...`: 新增了 N 项单元与端到端测试。

## 3. Key Decisions & Dead-ends Promoted to Project Context
- **[Promoted Decision]**: ...
- **[Promoted Dead-end]**: ...
```

---

## 四、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **禁止把 `project-context.md` 当成流水账垃圾桶**：只把真正影响全局架构、公共复用资产或跨平台/底层库共性大坑的规则写进 `.sdd/project-context.md`，保持 `.sdd/project-context.md` 始终精炼在 100 行以内。
- ❌ **禁止在归档阶段再去偷改业务代码**：归档阶段只整理文档与沉淀经验；若突然发现还需要改业务代码，必须先用 `npx sdd advance --back-to implement` 回退并重新经过验证。
