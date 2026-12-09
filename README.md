# AI Coding SDD Foundation (`aicoding-sdd-foundation`)

> **跨 AI Agent 宿主的可插拔、能力增强型 SDD（Spec-Driven Development）辅助开发插件**
> **核心架构**：轻量级导航 Harness（骨骼） + 全生命周期专家 Skill 矩阵（灵魂） + 关键节点人工审核（方向盘）

---

## 一、 为什么需要这个插件？（核心定位）

在使用 Claude Code、Codex、xLink生态、Copilot、DeepSeek Harness 等 AI 工具写代码时：
- **裸用 AI Agent（Vibe Coding）**：大模型是“单会话贪婪执行器”，拿到需求直接脑补假设开写、不看存量代码乱造轮子、长对话上下文压缩后严重失忆（重走死路）、顺手乱改无关文件、写空断言假测试糊弄交付。
- **仅装原生 OpenSpec**：只有静态的文件夹和空 Markdown 模板，没有教 AI 怎么做好设计、怎么拆解合理颗粒度的专家方法论；进入 `apply` 阶段后依然是一口气放羊式写代码，管不住越界，也管不到真测试与本地沙箱验证。

**`aicoding-sdd-foundation` 补齐了 AI Agent 最缺的“工程阶段感、专家方法论与抗失忆护栏”**：
1. **骨骼（Lightweight Harness CLI）**：非严格阻断的轻量级副驾驶导航仪。负责追踪阶段进度、按需渐进式切片加载上下文、持久化记录 **`Dead-ends（已试错排除的死路）`** 防止压缩失忆、实时比对 `git diff` 预警文件越界，并在关键咽喉节点请求人工确认。
2. **灵魂（Built-in Stage Skills）**：内置覆盖软件工程全生命周期的 **10 大阶段专家级 Skill**。主 Agent 在不同阶段按需挂载对应 Skill，让不懂架构的人员也能引导 AI 做出高质量的探索、澄清、架构/接口/UI 设计、原子任务卡拆解、受控编码、防假测试、契约级 Code Review 与本地沙箱实证。
3. **弹性轨道（Adaptive Tracks）**：绝不绑架开发者。根据需求规模自动适配 **Fast Track（小改快车道）**、**Standard Track（标准功能流）** 与 **Epic Track（长任务分期滚动流）**。

---

## 二、 核心工作流与内置 Skill 矩阵

```mermaid
flowchart LR
    S1["1. Explore & Clarify<br/>【sdd-explore / clarify】<br/>扫存量调用链 + 追问模糊点"] -->|"🛑 确认点 1"| S2["2. Deep Design<br/>【sdd-design-arch / ui】<br/>接口/数据契约 + UI状态矩阵"]
    S2 -->|"🛑 确认点 2"| S3["3. Smart Decompose<br/>【sdd-task-decompose】<br/>长任务分期 + 1~4文件原子任务卡"]
    S3 -->|"🛑 确认点 3"| S4["4. 单卡微循环 (Task Loop)<br/>【implement ⇄ test ⇄ review】<br/>领单卡 → 编码 → 真单测 → 越界与契约审查"]
    S4 -->|"全卡完成"| S5["5. Sandbox Verify & Archive<br/>【sdd-sandbox-verify / archive】<br/>本地真环境实证 + 经验归档"]
```

| 阶段 | 内置核心 Skill | 阶段产物 (`.sdd/changes/<id>/`) | 核心防跑偏能力 |
| :--- | :--- | :--- | :--- |
| **路由总控** | `sdd-orchestrator` | `state.json` / `context-digest.md` | 感知当前阶段、渐进式加载子 Skill、管理人工确认门 |
| **Stage 1** | `sdd-explore` + `sdd-clarify` | `01-explore-and-req.md` | 测绘两跳调用链与可复用组件；最多 3~5 个架构级追问消除脑补 |
| **Stage 2** | `sdd-design-arch` + `sdd-design-ui` | `02-design.md` | 锁定 API/Schema 契约；前端对齐存量组件库并显式定义 5 大界面状态 |
| **Stage 3** | `sdd-task-decompose` | `03-tasks.md` + `tasks/T*.md` | 超长任务拆 Phase；单卡锁定 1~4 个修改文件半径与独立验证命令 |
| **Stage 4** | `sdd-implement` + `sdd-test` + `sdd-code-review` | 业务代码 + 测试代码 + `context-digest.md` | **单卡受控微循环**：防越界雷达、死路记忆（Dead-ends）、四大假测试反作弊红线、契约一致性审查 |
| **Stage 5 & 6** | `sdd-sandbox-verify` + `sdd-archive` | `04-verify-report.md` + `05-summary.md` | 本地真实环境/进程拉起探测（拒绝烂尾交付）；提炼避坑经验归档 |

---

## 三、 权威设计文档导航（唯一事实源）

本项目采用“架构与设计先行，分阶段渐进实现”的工程模式。任何开发者或 AI Agent 参与本项目前，请按顺序阅读：

| 文档路径 | 核心内容 | 状态 |
| :--- | :--- | :--- |
| **[`AGENTS.md`](AGENTS.md)** | **项目最高行为准则**：产品愿景、解决九大痛点的核心机制、“五做五不做”防跑偏铁律 | **权威生效** |
| **[`designs/01-architecture-and-positioning.md`](designs/01-architecture-and-positioning.md)** | **总体架构与产品设计大纲**：为什么优于裸 Claude Code 与 OpenSpec、双引擎架构、三档弹性轨道、多宿主适配形态 | **权威生效** |
| **[`designs/02-detailed-design-and-skills.md`](designs/02-detailed-design-and-skills.md)** | **详细设计规格**：`.sdd/` 极简目录、`state.json` 与 `context-digest.md` 协议、`sdd` CLI 6 条核心命令、10 大阶段 Skill 详细规格 | **权威生效** |
| **[`designs/03-roadmap-and-taskbook.md`](designs/03-roadmap-and-taskbook.md)** | **分阶段研发路线图与任务书**：Phase 1（骨骼 CLI）→ Phase 2（前半程规划与拆解 Skill）→ Phase 3（后半程微循环与验证 Skill）→ Phase 4（多宿主插件打包） | **权威生效** |
| **[`designs/04-engineering-contracts.md`](designs/04-engineering-contracts.md)** | **工程实施契约与模板规范**：TypeScript 核心接口定义、CLI 精确 I/O 与退出码、任务卡 Frontmatter 自动同步、中途回退协议与标准模板 | **权威生效** |
| **[`designs/08-productization-and-openspec-fusion-design.md`](designs/08-productization-and-openspec-fusion-design.md)** | **产品级工程化升级详细设计（Rev.2）**：对标 OpenSpec 源码工程拆解、三方专家评审修正、无损基线沙箱与净室验收架构 | **权威生效** |

---

## 四、 一键安装、项目零侵入接入与热更新（Quick Start）

> **架构原则（对标并超越 OpenSpec）**：真正的插件运行代码统一常驻在系统用户目录 **`~/.sdd/`**（Windows 为 **`C:\Users\<用户名>\.sdd\bin`**，可通过 `SDD_HOME=C:\sdd` 自定义），**业务项目仓库内 100% 不落任何 `.mjs` / JS 运行代码**，只生成纯净的 `.sdd/` 规格目录与对应 IDE 的 `prompts` + `skills`！

### 1. 一行命令安装到本机（`C:\Users\<用户>\.sdd\bin`）

- **Windows (PowerShell)**：
  ```powershell
  irm https://raw.githubusercontent.com/Mengqi7/aicoding-sdd-foundation/main/scripts/install.ps1 | iex
  ```
  *(本地已克隆源码也可直接执行：`npm run install:home`；无 Node 环境且已发版 Release 二进制时设置 `$env:SDD_PREFER_BINARY="1"` 自动拉取零依赖 `sdd.exe`。)*

- **macOS / Linux / WSL**：
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Mengqi7/aicoding-sdd-foundation/main/scripts/install.sh | sh
  ```

- **想让你的 AI 编程助手自动帮你装？** 运行 `sdd setup-prompt` 获取开箱即用的安装提示词，直接粘贴给 Copilot / Claude / Cursor / OMP，AI 会自动完成安装、`sdd init` 与环境核验。
### 2. 在任意业务项目（Python / Java / Go / 前端）中初始化
```bash
cd your-project
sdd init --tools copilot    # GitHub Copilot: 自动生成 .sdd/ + .github/prompts/ + .github/skills/
# 其他工具按需传: claude, cursor, omp, codex, codebuddy, trae, gemini, continue（支持逗号分隔）
```

### 3. 当你推送了最新插件代码后，如何一键更新？
无需手动挨个目录覆盖文件，在任意终端直接敲**一条命令**：
```bash
sdd upgrade
```
`sdd upgrade` 会自动执行两步闭环：
1. 从绑定的 Git 仓库 / 发布源拉取最新代码至 `C:\Users\<用户>\.sdd\runtime` 并 0.3s 极速自编译（或原子替换运行中的 `sdd.exe`）；
2. 自动遍历 `~/.sdd/projects.json` 中已登记的所有本机业务项目，通过 `sdd-content-sha256` 指纹安全刷新全部项目的 `prompts` 与 `skills`（用户自己手改过的提示词文件 100% 原样保留！）。


### 4. 纯净源码推送与正式发行包构建（对齐 OpenSpec 规范）
Git 代码分支始终保持 **100% 纯净源码**（`dist/`、`dist-bin/`、`*.tgz` 均在 `.gitignore` 中忽略，绝不污染提交历史）：
- **日常更新推送源码（`npm run ship` 或直接 IDE 提交推送）**：
  ```bash
  # 自动同步内嵌技能资产 -> 跑全量测试门禁 -> 提交纯净源码并 git push -> 同步本机 ~/.sdd
  npm run ship -- "feat: 你的修改说明"
  ```
  *(注：`.githooks/pre-commit` 会在每次提交时自动同步 `src/generated/assets.ts`；其他人敲 `sdd upgrade` 时会在各自 C 盘 `~/.sdd/runtime` 内 0.3s 自动编译生成 `dist/`。)*
- **构建正式 Release 发行包（输出到 `dist-bin/`，上传到 GitHub 右侧 Releases 专区）**：
  ```bash
  npm run release                     # 生成 sdd.bundle.mjs (单文件JS包) + .tgz + sdd-windows-x64.exe + SHA256SUMS
  npm run release -- --all --publish  # 交叉编译全平台包并通过 gh release 一键发布到 GitHub Releases
  ```
---

## 五、 丝滑对话动作 + 工业级确定性护栏 CLI（v4.0）

### 1. 在任意 AI 编程助手中（默认 `core` 极简档位，原生适配 OMP、Claude、Codex、Cursor、Copilot、CodeBuddy、Trae、Cline、Gemini 等 21+ 工具）：
```text
/sdd-explore                # 1. 自由探索：阅读存量调用链与活体规格、权衡方案，不建空目录
/sdd-propose add-audit-log  # 2. 一键立项：一步生成需求+增量规格+精炼设计+原子任务卡（编码前仅审 1 次！）
/sdd-apply                  # 3. 受控实现：逐卡编码 + 实测回执锁卡；探索失败支持 sdd revert-card 字节级无损回滚
/sdd-verify                 # 4. 净室双盲验收：导出有界审计包并调度只读 sdd-judge 子代理执行独立沙箱实证
/sdd-archive                # 5. 合并归档：自动将四向增量规格合入 .sdd/specs/ 活体规格库并迁入 changes/archive/
```
*(注：Claude / CodeBuddy / Gemini / Lingma 亦支持 `/sdd:propose` 命名空间语法；OpenAI Codex 使用 `$sdd-propose`。)*

### 2. 终端核心 CLI 命令一览（任意子目录自动向上寻根）：
```bash
sdd install [--from <git-url|dir>] [--prefer-binary]                           # 独立安装引擎至 ~/.sdd/bin（业务项目零运行代码）
sdd upgrade [--from <git-url|dir>]                                             # 拉取最新插件代码并一键同步本机所有已接入业务项目
sdd init [--tools <list|all>] [--profile core|full] [--dry-run] [--uninstall]  # 安全初始化与指纹对账（保留用户手改文件）
sdd update [--all] [--tools <list>] [--dry-run] [--force]                      # 刷新当前项目（或 --all 全部已知项目）技能与命令
sdd setup-prompt [--git-url <url>]                                             # 生成粘贴即用的 AI 助手自动安装与初始化提示词
sdd propose "<标题>" [--id <slug>] [--spec <domain>] [--finish]                # 一键创建提案骨架，--finish 进入蓝图审核门
sdd status [--slice] [--graph]                                                 # 查看产物依赖图、激活卡片、作用域死路预警与设计切片
sdd instructions [proposal|specs|design|tasks|apply]                           # 编译输出单步精准执行指令契约
sdd done [T01] [--run-verify]                                                  # 单卡一键实测、LF 归一化回执签发、快照锁卡并勾选 [x]
sdd revert-card [--note "<踩坑原因>"]                                          # 字节级无损回滚本卡净增量（严保卡前未提交代码）并自动打标死路
sdd check [--run-verify] [--packet] [--ci --base <ref>]                        # 运行基线越界与反假测扫描、导出净室审计包或执行 CI 零信任门禁
sdd list [--specs] [--archived] / sdd show [id] [--ref <repoId>]               # 查看变更进度、本仓活体规格或跨仓只读引用规格
sdd sync / sdd archive [--bulk]                                                # 四向合并增量规格，或执行预检式原子归档
sdd note [--dead-end "..."] / sdd handoff / sdd doctor                         # 自动绑定作用域记录死路、导出跨会话恢复胶囊、健康诊断
```
