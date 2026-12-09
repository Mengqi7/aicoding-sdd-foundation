---
name: sdd-implement
description: SDD Stage 4A（单卡受控编码、存量外科手术式修改与防越界执行）专家技能。在 implement 阶段 code 子步加载。负责按极简切片在 writeScope 内精准实现契约，保持最小 Diff 并即时将死路写入 context-digest.md。
---

# `sdd-implement` — 单卡受控编码与存量最小侵入执行规程

## 一、 极简上下文读取纪律（三读三不读）
- ✅ **必读**：① `.sdd/changes/<changeId>/context-digest.md`（严守关键决策与已排除死路）；② 当前唯一任务卡 `tasks/<activeTask.file>`；③ `02-design.md` 关联契约切片（若有 `contextSelectors` 行号选择器则按行号精确读取，Fast 轨道读 `01-explore-and-req.md`）及任务卡点名的存量源码。
- ❌ **不读**：不读未开始的其他任务卡、不扫无关业务目录、不把全仓文件塞进上下文。

---

## 二、 受控编码与存量工程“外科手术”铁律

### Step 1：锁死边界与契约（Scope & Contract Lock）
- 本次新增或修改的文件必须 100% 落在 `activeTask.writeScope` 内（注意：前序已完成卡片的文件已被 `.snapshots.json` 锁定 `sha256` 快照，未经本卡 `writeScope` 声明擅自篡改将在审查步被硬拦截！）。
- 导出的函数名、路由、字段名、可空性与错误码必须与设计契约逐字符对齐，严禁留下 `TODO` 占位符、空实现或静默吞异常的 `catch {}`。

### Step 2：存量代码外科手术式三不改（Brownfield Surgical Rules）
1. **不重排无关代码**：严禁顺手格式化未触碰段落、重排全文件 import 或顺便重构隔壁函数，保持最小最干净的 `git diff`。
2. **不破坏既有调用签名**：修改被外部模块调用的存量公共方法时，优先采用**可选默认参数、函数重载或新增适配方法**保持原签名向后兼容。
3. **不私自升级依赖**：未经设计与用户批准，严禁擅自升级锁文件既有包版本或引入重型第三方库。

### Step 3：合理扩界与即时死路记录（Dead-end Memory）
- **确需扩充 `writeScope` 时**：先将该文件路径补充进 `tasks/T_i.md` 顶部 YAML Frontmatter 的 `writeScope`（局部范围微调如需备注请用 `--handoff`，**仅当发生跨卡架构或契约变更时才调用 `--decision`**，避免污染决策区）。
- **踩坑即刻记死路**：只要尝试了某个写法/库/参数发现报错走不通并回滚，第一时间运行：
  `sdd note --dead-end "[T_i] 不要使用 xxx 处理 yyy，实测会导致 zzz，应改用..."`

### Step 4：进入测试子步
编码完成后运行 `sdd advance`（本地包亦可用 `npx sdd advance`），切换至当前卡的 `test` 子步。
