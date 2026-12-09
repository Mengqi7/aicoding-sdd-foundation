# 08. 对标 OpenSpec 源码深度剖析与产品级工程化升级详细设计（Rev.2 — 经三方专家架构评审修正版）

> **状态**：权威工程设计基线（Rev.2：已完成首席系统架构师 + AI Harness 可靠性专家 + VP 产品/DX 专家三视角盲审裁决，修正初版 7 处致命缺陷并砍除伪需求膨胀；本阶段仅落盘设计与待开发记录，暂不改 `src/` 源码）
> **对标源码基线**：`D:\new_workspace\OpenSpec`（`@fission-ai/openspec` v2.3.0） vs 本项目 `aicoding-sdd-foundation`（v3.0.0）
> **核心工程结论**：
> 1. 真正让当前插件显得像 Demo 的，不是“代码文件少”，而是**内部双引擎精神分裂（`artifactGraph.ts` 786 行死代码未接线、`navigator.ts` 瀑布流与 `propose/done` 流式模式互相打架）、宿主命令爆炸与同名覆盖 Bug、硬绑实验性 Node 参数、缺少无损基线沙箱与指纹安全升级**。
> 2. 对 OpenSpec 必须**“取其工程精髓、弃其平台重资产”**：吸收其编译分发、指纹防覆盖对账、向上寻根、极简 `core` 技能表面与纯净 `--json` 自愈契约；**坚决不照搬**其违反本仓 `AGENTS.md` 红线的 CAS 文件锁、3500 行全局 Store 注册表与重型多级命令树。
> 3. 对我们自身的独创壁垒，坚决砍掉高误报/假精度的玩具功能（如零 AST 多语言正则调用链扫描），集中火力把 **单卡无损基线沙箱、零误杀反假测守卫、零参数自动作用域死路召回、子 Agent 净室双盲验收与 CI 门禁** 做成真正的工业级确定性引擎。

---

## 一、 深度源码体检：初版漏诊的三大“现网内伤”与对标 OpenSpec 真实差距

### 1.1 本仓库现存三大“Demo 级内伤”（P0 级最高优先清债项）

经源码交叉审计，本仓库 `src/` 当前存在三处严重影响产品可靠性的结构性内伤，必须在叠新功能前率先根治：

1. **内伤一：双内核割裂与近千行“死代码”悬空（Dual-Engine Schizophrenia）**
   - `src/core/artifactGraph.ts`（786 行）在全仓 `src/` 与 `tests/` 中 **0 次导入**！`src/cli.ts:538` 的 `case 'status':` 只是 `case 'next':` 的简单穿透别名，`sdd instructions` 与 `specs.ts:16` 注释声称的 `sdd validate` 在 `src/cli.ts` 中根本不存在！
   - `navigator.ts`（v1/v2 瀑布流 7 阶段 + 单卡 `code->test->review` 三子步）与 `propose / done`（v3 流式快捷模式）互相拆台：`sdd propose` 生成骨架后 `state.stage` 仍停在 `explore_clarify`，一旦 Agent 按路由提示运行 `sdd next`，立刻被拽回老版逐阶段审批流；`propose --finish` 靠伪造 `approvedAt` 时间戳强行推进状态；而手动勾选 `03-tasks.md` 的 `- [x]`（`taskTracker.ts:207`）在归档同步时竟能直接将任务置为 `done`，完全绕过 `verifyCmd` 与 `sha256` 快照校验！
2. **内伤二：`hostAdapter.ts` 斜杠命令爆炸与同名技能静默覆盖 Bug**
   - 当前 `WORKFLOW_ACTIONS` 将 16 个新老动作全量平铺安装（Claude 单宿主生成 30+ 斜杠菜单项与 40+ 文件），`/sdd:propose` 与 `/sdd:start`、`/sdd:apply` 与 `/sdd:advance` 并存造成严重认知混乱。
   - **实锤覆盖 Bug**：内置阶段专家规程 `skills/sdd-explore`、`skills/sdd-archive` 与公开动作 `WORKFLOW_ACTIONS` 重名！自动探测安装时，公开动作的几十行简短壳子直接覆写了 `.agents/skills/sdd-explore/SKILL.md`，导致 `navigator.ts` 动态注入阶段规程时丢失了完整的存量两跳探索方法论！
3. **内伤三：运行时与跨团队工程脆弱性**
   - `bin/sdd.mjs` 与 `.sdd/bin/sdd.mjs` 硬编码 `node --experimental-strip-types src/cli.ts`，在企业主流 Node 18/20 LTS 环境下启动即崩；
   - `cli.ts` 仅认 `process.cwd()`，在子目录（如 `packages/web/src`）运行即找不到 `.sdd/`；
   - `activeChangeId` 存储在纳入 Git 追踪的 `.sdd/config.json` 中，多人或多 Git Worktree 并行开发不同需求时必然产生配置冲突。

---

## 二、 三方专家架构评审裁决总表（对初版 12 项能力的严苛甄别与修正）

从 **首席系统架构师**、**首席 AI Harness 可靠性专家**、**VP 产品与 DX 专家** 三个视角对初版方案逐项盲审后，做出如下工程裁决（**砍除 4 项伪需求/膨胀项、新增 1 项内核归一前置项、修正 7 项致命技术缺陷**）：

| 原编号 | 初版拟定能力 | 专家组终审裁决 | 初版方案暴露的致命缺陷 / 伪需求本质 | 修正后的工业级落地规格（Rev.2 定稿） |
| :--- | :--- | :--- | :--- | :--- |
| **新增 P0-0** | *(初版遗漏)*<br>**内核归一与表面瘦身** | **【最高优前置必做】** | 初版在未接线的 `artifactGraph.ts` 与割裂的 `navigator.ts` 之上继续堆砌 15+ 新命令（总计达 32 个顶层命令！），会导致宿主 Agent 严重工具幻觉。 | **双核合一**：规划期统一由 `artifactGraph` 磁盘事实驱动，执行期统一由 `state.json` 单卡守护驱动；隔离内部阶段规程目录（`protocols/`）修复 `sdd-explore` 覆盖 Bug；默认 `profile: 'core'` 仅暴露 **6+1 核心技能**；顶层 CLI 严格收敛在 **≤12 个核心动词**。 |
| **CAP-001** | 标准 ESM 构建 + SDK + `bun build --compile` 二进制 | **【修正后保留 (拆分为 P0 + P2)】** | 1. 现有源码全为 `.ts` 后缀导入，直接 `tsc` 不开扩展名重写在 Node 20 下必崩；<br>2. `bun build --compile` 虚拟盘（`/$bunfs/`、`B:\~BUN\`）下读取磁盘 `skills/` 与外置 `schemas/` 必抛 `ENOENT`；<br>3. 无企业付费 OV/EV 签名证书的自解压 `.exe` 会被企业杀软直接隔离。 | **P0**：构建期通过 `scripts/generate-embedded-assets.mjs` 将 `skills/`、`protocols/`、`templates/` 编译为内存常量 `src/generated/assets.ts`，用 `esbuild`/`tsc` 产出零依赖 `dist/`（兼容 Node >=18/20 LTS，同步升级 `.sdd/bin/sdd.mjs` 与 `package-xlink.mjs`）。<br>**P2**：预留 `build-binary.mjs` 独立二进制构建（具备企业代码签名环境时启用）。 |
| **CAP-002** | 模块化 CLI + 单 JSON 自愈 `Fix` + 4-Shell 补全 | **【修正后保留 (砍掉 Shell 补全)】** | 1. 变量拼接动态 `import(\`./${cmd}\`)` 会破坏打包器静态追踪；<br>2. 照搬 OpenSpec 单一退出码 `1` 会破坏本仓 `Exit 2`（确认门/软拦截）契约；<br>3. 95% 调用来自 AI Agent，写 800 行 4-Shell rc 安装器与 `__complete` 纯属低 ROI 膨胀。 | **保留 P0**：拆分为 `src/cli/` + 字面量 `import('./commands/...')`；保证 `--json` 任何报错在 stdout 仅输出唯一合法 JSON 且携带安全转义的 `diagnostic.fix`，严格保留 `0 / 1 / 2` 三态退出码。<br>**砍掉**：4-Shell 自动补全脚本安装器。 |
| **CAP-003** | `UpdatePlan --dry-run` + 历史指纹库 + `.agents` 软链 | **【修正后保留 (修复 Win32 软链陷阱)】** | **Windows 软链必炸**：OpenSpec 源码 `shared-skill-install.ts:133` 在 `win32` 下显式禁用了软链！因普通 Win10/11 无管理员/开发者模式时 `fs.symlinkSync` 必抛 `EPERM`，且软链入 Git 后队友默认 `core.symlinks=false` 检出会变成纯文本废文件！ | **保留 P0**：实现 `FileView` + `UpdatePlanRecorder`（`--dry-run` 零副作用预览）与 `sdd init --uninstall`；支持 `.agents/skills` 的宿主默认仅写一份（`delivery: 'skills'`），二级目录在 `win32` 一律安全拷贝；采用文件内嵌自校验哈希头（`sdd-content-sha256`）识别并保留用户手改文件（`keep_user_modified`），免维护历史指纹巨表。 |
| **CAP-004** | 向上自动寻根 + `.sdd/.local/session.json` | **【修正后保留 (修复切分支串号与越界)】** | 1. **切分支串号**：`.local/session.json` 被 Git 忽略，`git switch feat/b` 后文件不变，若其优先级高于分支名会误改 `feat/a`！<br>2. **嵌套 Worktree 越界**：无上限向上寻根在 `.worktrees/wt-1` 内会穿透 `.git` 绑到父工作树的 `.sdd/`！ | **保留 P0**：1) 向上寻根遇到 `.git`（目录或 worktree 文件）立即封顶停止，并用 `realpathSync.native` 归一化 Windows 盘符大小写；2) `session.json` 改为按分支键存储 `byBranch[currentBranch]`，自动清理已不存在的失效 `changeId`；3) 自动生成 `.sdd/.gitignore`（`/.local/`）。 |
| **CAP-005** | 全局 `Store` 注册表（CAS 文件锁）+ `References` + `Worksets` | **【砍掉重型 Store/锁，精简为无状态跨仓引用】** | 1. 引入 `acquireFileLock` CAS 自旋锁**直接违反 `AGENTS.md` 红线 1（“禁止引入 CAS 文件锁”）**，且进程异常退出会导致残留 `.lock` 每次卡顿 5 秒报错；<br>2. 全局 Store 注册表与 `.code-workspace` 生成器是 3000+ 行的重型平台蔓延。 | **砍掉**：全局 `sdd store` 注册表、CAS `.lock` 文件锁、`sdd workset`。<br>**精简保留（P2，~120 行代码）**：仅在 `.sdd/config.json`（及 `.local/config.json` 本地路径覆盖）支持无状态只读引用 `"references": [{ "id": "backend", "path": "../backend/.sdd/specs" }]`，按需注入 `<=4KB` 一句话领域规格目录索引与 `sdd show <domain> --ref <id>`。 |
| **CAP-006** | `sdd conflicts` + `archive --bulk` + 双模 Shell/Agent `lifecycle` 钩子 | **【修正后保留 (严禁配置级自动 Shell RCE)】** | **高危安全红线**：`.sdd/config.json` 入库 Git，若支持自动执行配置的 Shell 命令（如自动跑外部脚本），克隆不可信仓库或检出 PR 跑 `sdd next/done` 即触发 **远程代码执行（RCE）**！且单卡跑 5 分钟 CodeCheck/Trivy 会直接卡死开发微循环。 | 1. **折叠冲突检测**：不增顶层命令，在 `sdd status / check / doctor` 自动检测多活跃变更的 `writeScope` 与同领域需求名重叠；<br>2. **`sdd archive --bulk`**：内存预演全部合并与目录碰撞检查，同需求冲突立即中止拒绝半成品脏写；<br>3. **`lifecycle` 仅限纯声明式 Agent 指令钩子**（与 OpenSpec `lifecycle.ts:7` 对齐，零 RCE 风险）。 |
| **CAP-007** | 外置三级 `schemas/` + `docs-claims` 测试 + `view` + `onboard` | **【去芜存菁：保留治理测试与模板去重，砍掉 Fork/TUI】** | 三级 Schema Fork 引擎与内置专家规程定位冲突且增加二进制打包复杂度；`sdd view` ANSI TUI 与 `sdd list / status` 功能重叠。 | **保留 P0**：抽离 `workspace.ts` 硬编码模板统一编译进 `assets.ts`，新增 **`tests/docs-and-skills-claims.test.ts`**（自动核验所有 `SKILL.md`/文档中的命令与旗标真实存在，根绝未接线死命令！）。<br>**砍掉**：`sdd schema fork` CLI 与 `sdd view` TUI。 |
| **CAP-008** | 任务卡开工基线差分沙箱 + `sdd revert-card` | **【修正致命丢代码 Bug 后高优保留 (P0)】** | **致命数据丢失漏洞**：初版仅存 SHA-256 哈希，若某文件在 `T02` 前已有用户未提交改动（或 `T01` 未 commit 成果），`T02` 改坏后 `git checkout` 会直接打回 `HEAD`，**永久抹掉用户未提交心血**！且中途 `git commit` 会破坏对称差集 $\ominus$。 | 1. 合并入单一本地状态 `.sdd/.local/sandbox/<changeId>.json`（终结多 JSON 碎片化）；<br>2. 激活卡片时对已脏或 `writeScope` 内文件调 `git hash-object -w` 存入 Git 原生对象库拿到 `blobOid`（非 Git 存有界压缩备份）；回退时用 `git cat-file blob <blobOid>` **字节级无损恢复至卡前状态**，无备份则硬拒绝回退；<br>3. 增加 `win32` 原子 `renameSync` 短退避重试防杀软/IDE 锁句柄报错。 |
| **CAP-009** | 高阶反假测守卫 + `VerificationReceipt`（`treeHash`） | **【大幅收紧防误报后保留 (P0)】** | 1. 在把字符串替换为空格的 `clean` 文本上扫恒真断言会把 `expect("foo").toBe("bar")` 100% 误判为恒真！<br>2. 静态 `import` 覆盖检查会误杀 CLI 子进程测试、Spring DI 与 Go 同包测试；<br>3. 原始字节 `treeHash` 在 Win CRLF $\rightarrow$ Linux CI LF 时 100% 失配，且 `T02` 合法改共享文件会使 `T01` 回执假失效！ | 1. 恒真断言仅在保留字面量的去注释代码上匹配常量/纯标识符自比对（`error`），修复 `checker.ts` 正则字面量单引号词法 Bug；拦截 `echo/true` 假 `verifyCmd`（`error`）；空 `catch` 与全量模块自 Mock 降为 `warn`；**砍掉**静态 `import` 覆盖检查。<br>2. 回执直接存入 `state.json` 的 `tasks[i]`（LF 归一化哈希 + **后序已完成卡 `writeScope` 合法覆盖继承**），本地哈希漂移报 `warn` 提醒重跑，绝不死锁。 |
| **CAP-010** | 净室双盲验收包（`verify-packet`）+ `sdd gate --ci` | **【修正同会话污染与 CI 虚绿 Bug 后保留 (P1)】** | 1. 同会话调 `--json` 仍有 80K 上下文偏见且大 `git diff` 塞爆 stdout（违背红线 4）；<br>2. CI 检出的是已提交代码，复用 `git status --porcelain` 永远为空数组 `[]`，导致 **CI 门禁 100% 虚绿放行**！ | 1. 不增新顶层命令：通过 `sdd check --packet` 生成有界文件 `.sdd/.local/verify-packet-<id>.md`（`<=32KB`，大文件仅附 `--stat` 与行号范围），由 `/sdd-verify` 引导宿主派发独立净室只读子 Agent（`sdd-judge`）盲审；<br>2. CI 门禁收敛为 `sdd check --ci [--base <ref>]`，基于 **`git diff --name-status <merge-base>...HEAD`** 核验全量改动范围、规格严格校验、RTM 与真实测试执行。 |
| **CAP-011** | 路径标签化死路记忆（`--scope`）与自动淘汰晋升 | **【改为零参数自动打标 + 砍掉自动淘汰后保留 (P1)】** | 1. 指望排错中的 AI 手敲 `--scope "..." --tags "..."` 遵从率 `<15%`；<br>2. 引入 `picomatch` 破坏零运行时依赖；<br>3. 自动 FIFO 淘汰 `project-context.md` 会静默删掉项目核心红线！ | 1. **零参数自动打标**：运行 `sdd note --dead-end "..."`（或 `revert-card`）时，CLI 自动提取当前激活卡 `writeScope` 与实时脏文件交集写入 `- [T03][scope: src/...] ...`；<br>2. 零依赖双向路径前缀匹配，跨当前与最近 20 个归档变更自动置顶最多 5 条命中死路（`<=600` 字）；<br>3. **砍掉**自动改写/淘汰 `project-context.md`，仅在 `archive` 输出候选经验供受控审阅。 |
| **CAP-012** | 零 AST 五语言 `<200ms` 两跳调用链扫描器 `sdd impact` | **【坚决砍掉 (伪需求 / 负收益陷阱)】** | Java 同包调用零 `import` + 接口注入、Go 包级共享命名空间 + 隐式接口、TS `@/` 别名与 `index.ts` 桶文件爆炸、Windows 万级文件冷扫超时——零 AST 正则必然漏报，且会产生**“虚假权威效应”诱骗 AI 放弃宿主原生 `lsp references` 与 `rg`**，直接导致漏改事故！ | **彻底删除代码依赖图扫描器 `sdd impact`**，在 `sdd-explore` 中明确要求优先调用宿主原生 `lsp` 与 `grep`；仅在 `sdd status / show` 内保留 40 行极速 **`.sdd/specs/**` 与 `Dead-ends` 关键词/路径反向关联提示**。 |

---

## 三、 Rev.2 定稿目标工程架构（精炼、内聚、零膨胀）

### 3.1 架构收敛对比（初版 vs 专家评审修正版）

| 指标 | 初版 v4.0 草案（存在膨胀与隐患） | Rev.2 专家修正版（高内聚产品级） | 工程收益 |
| :--- | :--- | :--- | :--- |
| **顶层 CLI 命令数量** | 32 个顶层命令（严重语义重叠） | **12 个清晰核心命令**（兼容旧别名） | 消除大模型选命令幻觉与人类记忆负担 |
| **IDE 默认安装斜杠技能数** | 16 ~ 30 个（新老混杂 + 同名覆盖 Bug） | **7 个（`sdd` 路由 + `explore/propose/apply/verify/update/archive`）** | 对齐 OpenSpec `core` 黄金体验，零菜单污染 |
| **状态与旁路文件数量** | 7 种分散 JSON + 全局 CAS `.lock` 锁 | **共享仅 `config.json` + `state.json`；本地 `.local/` 仅 `session.json` + `sandbox/<id>.json`** | 100% 严守 `AGENTS.md` 红线 1，杜绝脑裂与死锁 |
| **运行时第三方 npm 依赖** | 隐含 `picomatch` / `yaml` 风险 | **严格 0 运行时依赖**（支持 Node >=18/20 LTS） | 安装极速、供应链零漏洞、xLink 打包干净 |
| **单卡回滚数据安全性** | 仅存哈希，回退必丢未提交代码 | **`git hash-object -w` / 本地快照字节级无损恢复** | 真正做到探索失败一键安全回退不伤手写代码 |

### 3.2 模块化源码目录树（Rev.2 精简高内聚版）

```text
aicoding-sdd-foundation/
├── bin/
│   └── sdd.js                        # 极薄 ESM 启动入口 -> dist/cli/index.js (兼容 Node >=18/20)
├── protocols/                        # 11 个内部阶段专家规程 (与公开用户技能物理隔离，根绝重名覆盖 Bug！)
│   ├── sdd-explore.md
│   ├── sdd-clarify.md
│   ├── sdd-design-arch.md
│   ├── sdd-design-ui.md
│   ├── sdd-task-decompose.md
│   ├── sdd-implement.md
│   ├── sdd-test.md
│   ├── sdd-code-review.md
│   ├── sdd-sandbox-verify.md
│   └── sdd-archive.md
├── templates/                        # 标准产物模板 (zh-CN / en)，构建期自动内嵌至 assets.ts
├── src/
│   ├── generated/
│   │   └── assets.ts                 # 构建脚本自动生成的内存态 protocols + skills + templates 常量
│   ├── cli/
│   │   ├── index.ts                  # 12 核心动词声明式路由、字面量按需加载、Exit 0/1/2 守卫
│   │   ├── args.ts                   # 类型安全参数解析器与子命令级 --help 生成
│   │   └── output.ts                 # 纯净单 JSON stdout 契约 + 平台安全转义 SddDiagnostic.fix
│   ├── commands/                     # 用例编排层
│   │   ├── setup.ts                  # init / update (--dry-run, --profile, --delivery, --uninstall) / doctor
│   │   ├── planning.ts               # propose / start (兼容别名) / update-plan-sync
│   │   ├── execution.ts              # status (原 next 合一) / instructions / done / revert-card / note / handoff
│   │   ├── verification.ts           # check (--run-verify, --packet, --ci --base) / validate
│   │   └── specs-and-Read.ts         # list / show (--ref) / sync / archive (--bulk)
│   ├── core/                         # 纯领域确定性引擎层（零 console.log，可注入 FileView）
│   │   ├── schema.ts                 # 核心契约、双向作用域重叠匹配、SddDiagnostic 错误码体系
│   │   ├── rootResolver.ts           # 遇 .git 封顶的向上寻根、realpath.native 归一化、分支级 .local/session.json
│   │   ├── fileView.ts               # 虚拟文件系统 + UpdatePlanRecorder + win32 EPERM 退避原子写
│   │   ├── reconcile.ts              # 内嵌 sdd-content-sha256 自校验指纹对账 (keep_user_modified)
│   │   ├── workflowEngine.ts         # 融合原 navigator + artifactGraph 的单一引擎 (磁盘规划图 + 单卡执行态)
│   │   ├── sandbox.ts                # 开工基线捕获 (git hash-object -w / 有界 blob) + 真增量归因 + 无损 revert
│   │   ├── testGuard.ts              # 修复正则词法器的反假测守卫 + LF 归一化最新持有者实测回执校验
│   │   ├── specs.ts                  # 活体规格四向合并、跨变更冲突检测、无状态跨仓 references 摘要索引
│   │   ├── memory.ts                 # 零参数自动作用域死路打标、跨归档精准召回 + 章节切片器 (slicer)
│   │   └── lifecycle.ts              # 严格校验的纯声明式 Agent 指令钩子 (零 Shell RCE)
│   └── adapters/
│       ├── toolRegistry.ts           # 21+ AI 工具能力矩阵 (.agents 原生支持标记、win32 安全拷贝策略)
│       └── hostAdapter.ts            # 基于 FileView 的 core(7)/full 技能与命令安装器 (含 sdd-judge 子代理定义)
├── scripts/
│   ├── generate-embedded-assets.mjs  # 将 protocols/templates 编译为 TS 字符串模块 (兼容 dist 与单文件二进制)
│   ├── build.mjs                     # 编译零依赖 dist/ 并校验包完整性
│   ├── build-binary.mjs              # [可选 P2] Bun 跨平台单文件可执行程序构建
│   └── package-xlink.mjs             # 适配 dist/ 的企业 xLink 独立分发打包器
└── tests/
    ├── unit/                         # 各确定性内核单测 (含 CRLF/LF、脏基线回滚、同名冲突用例)
    ├── integration/                  # 子进程端到端流转、多 Worktree 隔离、--json 纯净度与 --dry-run 测试
    └── governance/
        └── docs-and-skills-claims.test.ts  # 自动扫描全部文档与技能，严禁出现任何未接线命令或虚构参数！
```

### 3.3 收敛后的 12 个核心 CLI 命令全景表（兼顾向后兼容别名）

| 类别 | 标准命令 | 核心职责（合并精简说明） | 向后兼容别名 |
| :--- | :--- | :--- | :--- |
| **环境与安装** | `sdd init` | 初始化 `.sdd/`（含 `.gitignore`），默认按 `profile: core`（7 技能）+ `delivery: skills` 安全适配已探测工具；支持 `--dry-run`、`--uninstall` | `install`（全局） |
| | `sdd update` | 基于 `sdd-content-sha256` 指纹对账刷新工具技能与启动器，保留用户手改文件（`--dry-run` 预览） | — |
| | `sdd doctor` | 诊断工作区健康度、Node/Git 环境、跨变更冲突预警及跨仓 `references` 可达性 | — |
| **规划与流转** | `sdd propose` | 一键创建变更骨架并校验进入编码前唯一蓝图确认门（支持 `--finish`） | `start`（细粒度模式） |
| | `sdd status` | **统一原 `next` + `artifactGraph status`**：返回磁盘产物就绪图、当前激活卡片、置顶作用域死路警告与精准切片（支持 `--slice`、`--handoff`） | `next`, `handoff` |
| | `sdd instructions` | 按产物 ID（`proposal/specs/design/tasks/apply/verify`）输出单步精准编译指令包（正式接线！） | — |
| **受控执行** | `sdd done` | 单卡一键实测（`--run-verify`）、反假测扫描、基线差分越界检查、记录 LF 归一化回执、勾选 `[x]` 并切入下一张卡 | `advance`（细粒度兼容） |
| | `sdd revert-card` | 基于 `git hash-object` / 本地备份将当前卡净增量 $\Delta(T_i)$ **字节级无损回滚**至开工前基线，并强制记录一条自动带作用域的 `--dead-end` | — |
| | `sdd note` | 记录架构决策（`--decision`）或踩坑死路（`--dead-end`，**零参数自动绑定当前卡 `writeScope` 与脏文件**） | — |
| **质量与验收** | `sdd check` | 统一质量雷达：日常自检、`--packet`（生成 `<=32KB` 净室双盲评审文件供 `sdd-judge` 盲审）、`--ci [--base <ref>]`（基于 `git diff <base>...HEAD` 的流水线零信任门禁） | `validate`（规格专检） |
| **规格与查询** | `sdd list` / `sdd show` | 列出变更与活体规格（附跨变更冲突提示）；查看详情或跨仓引用规格（`sdd show <domain> --ref <id>`） | — |
| | `sdd sync` / `sdd archive` | 四向合并活体规格至 `.sdd/specs/`；归档迁入 `changes/archive/`（支持 `--bulk` 预检原子批量归档与经验提炼候选提示） | — |

---

## 四、 四大关键技术难点的精确工程算法（防踩坑实施契约）

### 4.1 无损单卡回滚算法（`sandbox.ts` — 根除丢代码风险）
1. **卡前快照（`captureCardBaseline(projectRoot, changeId, taskId)`）**：
   - 在激活任务卡 $T_i$ 时触发。记录当前 Git `headSha`（若在 Git 仓）。
   - 扫描当前工作区所有未提交改动文件 $F_{\text{dirty}}$ 及 $T_i.\text{writeScope}$ 匹配文件：
     - Git 仓：执行 `git hash-object -w --stdin`（或批量路径模式）将当前磁盘工作树文件内容写入 Git 对象库，返回 40 位 `blobOid` 存入 `.sdd/.local/sandbox/<changeId>.json`；
     - 非 Git 仓：对 $\le 2\text{ MiB}$（单变更总上限 $20\text{ MiB}$）的文件存入 `.sdd/.local/sandbox/blobs/<sha256>`。
2. **真增量归因（`computeCardDelta`）**：
   - 当前改动集 $F_{\text{now}} = \text{gitStatusDirty} \cup \text{gitDiffSince}(headSha)$（解决中途 `git commit` 漏检）。
   - 文件 $f \in \Delta(T_i)$ 当且仅当：$f$ 在基线时不存在且现已存在，或 $\text{sha256}_{\text{now}}(f) \neq \text{Baseline}(T_i)[f].\text{sha256}$。
   - **彻底豁免**：基线前已脏且哈希未变的无关文件 $\notin \Delta(T_i)$，从此 `sdd check / done` 在存量脏工作区实现 **0 误报**！
3. **无损手术回滚（`revertCardDelta`）**：
   - 遍历 $f \in \Delta(T_i)$：
     - 若基线时 $f$ 不存在 $\rightarrow$ 删除 $f$；
     - 若基线时 $f$ 干净等于 `headSha` $\rightarrow$ `git checkout <headSha> -- <f>`；
     - 若基线时 $f$ 已脏且存有 `blobOid` / 本地备份 $\rightarrow$ 读取 `git cat-file blob <blobOid>` 原子写回 $f$（完美保住用户卡前未提交代码与前序未提交卡片成果！）；
     - 若基线时 $f$ 超大无备份 $\rightarrow$ **硬中止报错 `REVERT_UNSAFE_NO_BASELINE_BLOB`**，绝不盲目执行 `git checkout`！

### 4.2 跨操作系统稳定回执与后序卡片合法继承算法（`testGuard.ts`）
1. **LF 归一化哈希**：对非二进制文件（前 8KB 不含 `\0`），剥离 UTF-8 BOM 并将 `\r\n` 统一替换为 `\n` 后计算 SHA-256，确保 Windows 本地开发与 Linux CI 计算结果 **100% 恒等**。
2. **最新合法持有者覆盖规则（Latest-Owner Superseding）**：
   - 设任务 $T_1$ 修改了 `src/cli.ts`（回执哈希 $H_1$），后续任务 $T_4$ 在其 `writeScope` 中也合法声明并修改了 `src/cli.ts`（回执哈希 $H_2$）。
   - 校验回执有效性时，文件 $f$ 的预期哈希取**最后一个将 $f$ 纳入 `writeScope` 且已 `done` 的任务 $T_{\max}$** 所记录的哈希（即 $H_2$），彻底消除多卡迭代共享文件时的假失效死锁！

### 4.3 跨宿主净室双盲验收机制（闭环 `ISS-006`）
1. 运行 `sdd check --packet` 在 `.sdd/.local/verify-packet-<changeId>.md` 生成 `<=32KB` 净室审计包（仅含：`01` 中的 `[REQ-*]`、增量 `specs/`、`02-design §1` 全局红线、`git diff --stat` + 核心改动摘录、各卡实测回执与反假测扫描事实，**完全不含编码会话中的主观辩解**）。
2. `hostAdapter.ts` 默认随 `core` 套件注册只读评审代理/技能 `sdd-judge`：
   - 在支持子代理的宿主（OMP `task`、Claude `.claude/agents/`、Codex、Cursor、Copilot `.github/agents/`、CodeBuddy、Roo、Cline）：`/sdd-verify` 明确要求主控 Agent **派发全新的只读 `sdd-judge` 子代理**读取该审计包并独立运行真实验证命令撰写 `04-verify-report.md`；
   - 在不支持子代理的单窗口宿主：提供一键新开会话 `/sdd-judge <changeId>` 指引，同时保留当前窗口降级执行弹性（符合 `AGENTS.md` 非死锁原则）。
