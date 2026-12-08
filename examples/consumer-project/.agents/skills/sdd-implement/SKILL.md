---
name: sdd-implement
description: SDD Stage 4A（单卡受控编码与防越界执行）专家技能。当 SDD 处于 implement 阶段且当前任务卡微循环位于 code 步时加载。负责基于极简上下文切片（仅当前任务卡 T_i、context-digest.md 及对应设计契约章节），在允许的 writeScope 范围内高质编码，并在遇到走不通的方案时立即通过 sdd note --dead-end 记录死路记忆。
---

# `sdd-implement` — 单卡受控编码与防越界执行专家技能

> **核心使命**：彻底根治大模型在写代码阶段的三大失控行为：**“上下文塞太多导致忘记契约”、“顺手牵羊乱改无关文件导致连锁崩坏”、“在同一个报错死胡同里反复打转”**。每次只专注做好当前这一张原子任务卡（`activeTask`）！

---

## 一、 极简上下文读取纪律（Minimal Context Slicing —— 严防上下文污染）

进入 `implement (code)` 步时，**严格遵守“三读三不读”原则**：
- ✅ **必读 1**：`.sdd/changes/<changeId>/context-digest.md`（重点看 `1. Key Decisions` 和 **`2. Dead-ends（已排除死路）`**，绝对不要重走死路！）。
- ✅ **必读 2**：`.sdd/changes/<changeId>/tasks/<activeTask.file>`（当前激活的唯一任务卡，明确本卡的 `writeScope`、`Read Scope`、实现要点与 `verifyCmd`）。
- ✅ **必读 3**：任务卡 `Read Scope` 中指定的存量源码文件及 `02-design.md` 中与本卡直接相关的契约小节（若为 Fast Track 则读 `01-explore-and-req.md`）。
- ❌ **三不读**：不读其他未开始的任务卡文件、不读与本卡无关的业务模块源码、不把整个仓库目录全量塞进上下文。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：锁死读写边界与契约（Scope & Contract Lock）
在动手编辑任何文件前，先核对当前任务卡 `T_i` 的两项硬约束：
1. **允许修改的文件范围（`writeScope`）**：
   你本次编辑或新建的文件，必须 100% 落在 `activeTask.writeScope` 声明的路径或目录前缀内。
2. **锁定的接口与数据契约（Locked Contract）**：
   函数名、路由路径、入参类型、返回值字段、错误码必须与 `02-design.md`（或任务卡契约说明）**逐字符对齐**，严禁临场自创或偷换字段名。

### Step 2：受控编码实现（Controlled Implementation）
- **最小侵入原则**：复用 `01-explore-and-req.md` 中盘点出的存量公共组件、工具函数与错误处理机制，保持与现有代码库一致的命名风格与注释规范（公共类/函数需写明清晰的职责与参数注释）。
- **禁止半成品占位符**：严禁在业务代码中留下 `// TODO: implement later`、空函数体、硬编码假返回值或静默吞掉异常的 `catch (e) {}`。

### Step 3：需要越界修改时的正规处置流程（Scope Expansion Protocol）
如果在编码过程中，你发现**确实必须修改一个不在当前任务卡 `writeScope` 内的存量文件**（例如补充一个公共类型导出）：
- **严禁偷偷修改而不声明！**
- 先评估能否在不改动外部文件的前提下完成本卡；
- 若确属必要：
  1. 在当前任务卡 `tasks/T_i.md` 顶部的 YAML Frontmatter `writeScope` 列表中正式追加该文件路径；
  2. 运行 `npx sdd note --decision "在 T_i 中将 xxx 文件纳入 writeScope，原因：..."` 记录备案。

### Step 4：踩坑即刻记录死路（Immediate Dead-end Recording ⭐ 抗失忆核心）
如果在编码或初步自测时，你尝试了某个实现方案、某个 API 调用方式或某个正则/配置，结果发现报错或行不通并回滚了该方案：
- **必须在第一时间运行以下命令将其写入死路记忆**：
  ```bash
  npx sdd note --dead-end "[T_i] 不要使用 xxx 方案处理 yyy，因为会导致 zzz 错误，应改用..."
  ```
- 这样即使当前会话随后发生上下文自动压缩（Compaction）或切换了 Agent，后续也绝不会再掉进同一个坑！

### Step 5：推进至单卡微循环下一步（Enter `test` Sub-step）
当当前任务卡 `T_i` 的业务代码编写完毕后，运行：
```bash
npx sdd advance
```
CLI 会将当前任务卡 `T_i` 的微循环状态从 `code` 推进至 `test`，并返回下一步指令（引导加载 `sdd-test` Skill）。

---

## 三、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **红线 1（严禁顺手重构无关代码）**：看到 `writeScope` 之外的文件格式不顺眼或想顺手优化？**绝对禁止！** 保持 Diff 极度干净。
- ❌ **红线 2（严禁跨卡抢跑）**：当前激活的是 `T01`，绝不允许顺便把 `T02`、`T03` 的代码也一起写了。一张卡一张卡扎实推进。
- ❌ **红线 3（严禁私自篡改上游契约）**：如果发现 `02-design.md` 的契约确实有严重缺陷无法实现，应运行 `npx sdd advance --back-to design --reason "..."` 正规回退修正设计，而不是在代码里悄悄写成另一套接口。
