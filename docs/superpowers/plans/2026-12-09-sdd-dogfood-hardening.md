# SDD Dogfood Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 改善新项目从需求起草、设计确认到分期验收的可读性与证据可信度，交付本地 1.1.0 包。

**Architecture:** 在现有工作区配置添加可选产物语言，沿用阶段、卡片和退出码协议。把可机械判定的问题做成软检核或流转前置条件，其余由阶段协议说明，不接管宿主。

**Tech Stack:** TypeScript、Node.js >=22.16.0、内置测试运行器；无新增运行依赖。

**Spec:** [实战问题清单](../../../designs/07-dogfood-issues.md)；[工程契约](../../../designs/04-engineering-contracts.md)。

## Global Constraints

- 保留已写 Markdown、稳定的文件名、`REQ-*`、`T*`、Frontmatter 键、JSON 字段值与退出码；不重写试用或既有工作区。
- 无 Git 时不伪造绿灯；告警仍为 Exit 2，保留人工决定和显式跳步。
- 不把分期 `PASS` 或有限覆盖等同于整项目交付。

## Review Focus

- 旧配置无语言字段仍可打开；重新初始化不翻译既有文件。
- 英文旧章节与中文新章节都可检查。
- `REQ-010` 不可覆盖 `REQ-01`，仅总表提及不算卡片可验证覆盖。
- 无 Git 时 Git 范围检查明确未验证，真正 Git 工作区仍检查越界。
- 含未来卡或正等待当前期验收时，不能静默快进到下一期。

### Task 1 — 产物语言与需求/UI 决策

**Files:** `src/core/schema.ts`、`src/core/workspace.ts`、`src/core/digest.ts`、`src/core/navigator.ts`、`src/cli.ts`、`skills/sdd-clarify/SKILL.md`、`skills/sdd-design-ui/SKILL.md`、`tests/cli.test.ts`。

- [ ] 用 CLI 回归断言 `init --lang zh-CN|en` 后生成相应语言的产物，且旧文件不被覆盖。
- [ ] 新配置默认 `zh-CN`；未设置语言的旧配置继续 `en`；`ActionPacket.artifactLanguage` 传给宿主，检查按稳定编号兼容中英文。
- [ ] 在要求澄清中区分假设与确认，在新 UI 的设计确认卡出示链接或明确不提供的原因。执行 CLI 与阶段协议测试。

### Task 2 — 拆解、验收与范围证据

**Files:** `src/core/checker.ts`、`src/core/schema.ts`、`src/core/navigator.ts`、`src/core/digest.ts`、`skills/sdd-task-decompose/SKILL.md`、`skills/sdd-sandbox-verify/SKILL.md`、`tests/checker.test.ts`、`tests/adapter-phase4.test.ts`。

- [ ] 回归断言未写完的设计、仅总表或相似编号的假覆盖和非 Git 范围检查返回 Exit 2。
- [ ] 保留 Epic 滚动的后期覆盖宽容度，但在无法延期的阶段提示缺卡；校验实际任务卡的编号边界。对非 Git 工作区报告 `GIT_SCOPE_UNAVAILABLE`。
- [ ] 回归断言跨期需要先归档，当前期核查时不自动激活后续卡；动作包区分已登记任务与当前期进度。执行 checker、navigator、adapter 测试。

### Task 3 — 本地发行

**Files:** `package.json`、`package-lock.json`、`README.md`、工程契约。

- [ ] 统一版本为 1.1.0；运行 `npm test`。
- [ ] `npm pack` 生成本地包，在临时目录从包内入口冒烟验证，不安装到共享全局环境，不发布远端。
