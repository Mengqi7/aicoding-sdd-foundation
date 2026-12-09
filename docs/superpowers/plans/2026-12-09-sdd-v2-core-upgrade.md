# SDD Foundation v2.0 Core Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 `aicoding-sdd-foundation` 从概念偏重、校验偏薄的 v1.1 升级为具备确定性边界快照护栏、多语言防假测试扫描、安全章节级上下文切片、无状态跨会话接力（`sdd handoff`）、存量工程（Brownfield）专家规程及全量中文代码注释的 **v2.0.0**。

**Architecture:** 坚守零运行依赖与非劫持式 CLI 架构，在不膨胀 `state.json` 顶层结构的前提下新增两个轻量纯算法模块（`src/core/snapshots.ts` 单卡哈希快照沙箱、`src/core/slicer.ts` 四层防御型 Markdown 章节切片器），加固状态推进门禁与可移植启动器，并外科手术式重构 11 份 `skills/*/SKILL.md`。所有核心 TypeScript 源码补充清晰的中文模块说明、接口/函数注释及关键分支行内注释。

**Tech Stack:** TypeScript（Node.js `>=22.16.0` 原生 `--experimental-strip-types`）、`node:crypto`、`node:fs`、`node:child_process`、`node:test`；零运行时第三方依赖。

**Spec:** [`designs/03-roadmap-and-taskbook.md`](../../../designs/03-roadmap-and-taskbook.md) §四（Phase 5）；[`designs/04-engineering-contracts.md`](../../../designs/04-engineering-contracts.md)。

## Global Constraints

- 保持零运行时 npm 依赖，保留既有 `.sdd/` 文件布局、阶段名、Frontmatter 必填键及退出码语义（`0` 正常、`1` 错误、`2` 关注/门禁拦截）。
- 严禁引入 `<2s` 时间锁或确认令牌（已由专家评审否决）；所有门禁拦截必须提供强制带理由留痕的 `--force --reason "..."` 逃生阀，绝不在非 Git 或受限沙箱死锁。
- 单元测试运行期间禁止向开发者真实 `homedir()`（`~/.agents` 等）写入文件；`.sdd/bin/sdd.mjs` 禁止硬编码本机绝对路径或使用危险的 `shell: true`。
- 全部 `src/**/*.ts` 源码必须包含面向人类开发者的清晰中文注释（说明模块职责、数据结构含义、为什么这样设计及边界处理原因）。

## Review Focus

- `sdd start --json "标题"` 与 `sdd note --dead-end "--flag 报错"` 不得因布尔/短横线参数解析缺陷吞参或崩溃。
- `--id "../../outside"` 等非法 `changeId` 必须在路径拼接前被拦截，防止目录穿越。
- 测试文件字符串或注释中出现 `'.skip'`（如本仓库自身的 `skills-phase3.test.ts`）或业务分页 `.skip(10)` 不得误报假测试；真正的 `it.only` / 空测试体 / `it.skip` 必须精准命中。
- 前序任务卡 `T01` 完成后锁定的文件，若在 `T02` 未声明该文件于 `writeScope` 的情况下被篡改内容（`sha256` 变化），必须报 `OUT_OF_SCOPE_EDIT`；未改动内容（仅保留未提交状态或 `mtime` 抖动但 `sha256` 一致）必须放行。
- `02-design.md` 切片在 >8KB 时必须置顶保留 `## 1.` 全局红线并附带省略章节行号路标；引用无法匹配时必须 Fail-Open 回退全文而非返回空串。

---

### Task 1: 安全契约底座、引号感知 Frontmatter 与工作区原子存储（P5-T01）

**Files:**
- Modify: `src/core/schema.ts`
- Modify: `src/core/frontmatter.ts`
- Modify: `src/core/workspace.ts`
- Test: `tests/schema.test.ts`

- [x] 在 `schema.ts` 扩展 `CheckIssueCode`、`TaskStateItem`（`designSections?`、`verifiedAt?`）、`ActionPacket`（`contextSelectors?`、`designSlice?`），新增 `assertValidChangeId(id)` 拦截路径穿越，并为全文件补齐中文注释。
- [x] 在 `frontmatter.ts` 实现引号感知的 `stripYamlInlineComment(line)`，支持可选 `designSections: [...]`，仅扫描 `T*.md`（忽略说明文档），按 `(phase, numericId)` 排序并校验 DAG，补齐中文注释。
- [x] 在 `workspace.ts` 接入 `assertValidChangeId`、实现临时文件 + `renameSync` 原子写入（透传 `nowIso`）、对齐 `05-summary.md` 三节模板并生成 `.sdd/.gitignore`（忽略 `.snapshots.json`），补齐中文注释。

### Task 2: 单卡文件哈希快照沙箱与安全章节切片引擎（P5-T02 & P5-T04A）

**Files:**
- Create: `src/core/snapshots.ts`
- Create: `src/core/slicer.ts`
- Modify: `src/core/digest.ts`
- Test: `tests/digest.test.ts`

- [x] 创建 `src/core/snapshots.ts`（全中文详注）：实现 `.sdd/changes/<id>/.snapshots.json` 读写、卡片完成时锁定文件 `sha256` 快照、检查前序已锁卡片文件是否被未授权篡改，以及非 Git 目录下的有界（≤5,000 文件、≤5MB/文件、`size+mtimeMs` 缓存加速）工作区快照差分。
- [x] 创建 `src/core/slicer.ts`（全中文详注）：实现代码块感知标题树索引、`<=8KB` 免切直通、Frontmatter `designSections` + 模糊中文/英文引用解析（兼容 `§3.1–3.3`、`第 1、2、3.2 节`）、强制置顶 `## 1.` 全局红线、省略章节行号索引及零命中 Fail-Open 回退。
- [x] 升级 `src/core/digest.ts`（全中文详注）：将 `Handoff` 改为保留最近 5 条的滚动窗口，增加双指标（`>80 行` 或 `>3,000 字符`）软水位计算与无状态 `renderHandoffCapsule()`。

### Task 3: 多语言防假测试扫描、拆卡粒度检核与守卫式导航 CLI（P5-T03 & P5-T05）

**Files:**
- Modify: `src/core/checker.ts`
- Modify: `src/core/navigator.ts`
- Modify: `src/adapters/hostAdapter.ts`
- Modify: `src/cli.ts`
- Test: `tests/checker.test.ts`
- Test: `tests/cli.test.ts`
- Test: `tests/navigator.test.ts`

- [x] 升级 `src/core/checker.ts`（全中文详注）：修复 Git `-c core.quotePath=false`、重命名双路径与子目录前缀；接入 `snapshots.ts` 检测篡改前序已锁卡片文件及非 Git 改动；新增 `BROAD_TASK_SCOPE` 粒度/跨端耦合检核、`stripCommentsAndStrings` 多语言测试真实性扫描（`FAKE_OR_SKIPPED_TEST`）、`UNFILLED_PLACEHOLDER`、`DIGEST_WATERLINE_WARN`，以及带 `120s` 超时、`16MB` 缓冲、尾部报错日志与 `verifiedAt` 凭证的 `verifyCmd` 执行器。
- [x] 升级 `src/core/navigator.ts`（全中文详注）：接入 `slicer.ts` 与 `snapshots.ts`；在 `decompose` 推进时校验 RTM 覆盖并返回 `attention`；在 `implement (test)` 支持 `--run-verify` 且补齐契约上下文；在 `implement (review -> done)` 硬拦截越界/篡改已锁文件/假测试错误（支持 `--force --reason "..."` 留痕放行），通过后锁定卡片快照；按需加载 `sdd-design-ui` 并消除重复读取 `SKILL.md` 的提示语；校验 `--back-to` 方向合法性。
- [x] 升级 `src/adapters/hostAdapter.ts` 与 `src/cli.ts`（全中文详注）：修复 `BOOLEAN_FLAGS` 参数解析；新增 `sdd handoff`、`sdd next --slice`、`sdd advance --force --run-verify`；生成四级跨机器可移植 `.sdd/bin/sdd.mjs`（零本机盘符硬编码、防递归、禁用 `shell: true`）；测试环境自动跳过写宿主真实 `homedir()`。

### Task 4: 11 大内置专家 Skill 精细化重塑、v2.0.0 版本升级与全量实证（P5-T06）

**Files:**
- Modify: `skills/*/SKILL.md`（全部 11 个技能文件）
- Modify: `package.json`、`package-lock.json`、`distribution/xlink-sdd/SKILL.md`、`README.md`
- Test: `tests/skills-phase2.test.ts`、`tests/skills-phase3.test.ts`、`tests/xlink-package.test.ts`

- [x] 按专家审计清单升级全部 11 个 `SKILL.md`：去除口号废话与本仓库自举细节泄漏（如 `normalizeRelPath`、裸 `npx sdd`），统一 `05-summary` 3 节结构，植入 `standard vs epic` 反过度设计分级标尺与存量复杂项目（Brownfield）四大安全规程（外科手术最小 Diff、可测接缝抽取、向后兼容、沙箱数据源安全隔离）。
- [x] 统一版本号为 `2.0.0`，运行全量单元/CLI/xLink 测试套件与临时目录 `npm pack` 端到端冒烟验证。
