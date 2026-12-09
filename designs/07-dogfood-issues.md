# SDD 实战复盘：后台管理脚手架

**证据范围**：`ai-coding-test` 中 `change-vxvkgh` 的 01–05、14 张任务卡、状态、摘要；12 月 8 日 Copilot 会话里的需求、阶段确认、原型和一期验收反馈。试用工作的 `.sdd/bin/sdd.mjs` 指向本仓库源码。更早的安装对话指向 `aicoding-sdd-harness`，不纳入本插件评分。部分会话轮次没有持久化助手回复，因此不能据此断言最后几轮的人工授权细节。

**结论：交付有效，过程护栏部分达标。** 空项目的探索没有虚构存量；需求有 8 个可测试场景；设计覆盖数据、接口、鉴权、组件和交互状态；从底座到 API 再到浏览器的切分合理，14 卡全部归档。终验写明隔离临时库、真实进程和浏览器、41 项通过及交付限制。这是历史实证，不等于本复盘重新执行了业务项目测试。流程层主要问题在于“通过”和“完成”容易被误读。

| ID | 等级 | 所属阶段 / 模块 | 试用证据与判断（`ai-coding-test / change-vxvkgh`） | v1.1.0 修复与处置状态 |
| --- | --- | --- | --- | --- |
| DF-01 | P1 | 全局 / 国际化（模板 + Skills + Checker） | `01`–`05`、`project-context.md`、`context-digest.md` 及 `tasks/T*.md` 英文标题、中文正文与双语标签混排；原 `SKILL.md` 输出模板硬编码英文标题，原 `checker.ts` 仅识别英文 `Part 1/2`。 | **已修复（v1.1.0）**：`sdd init --lang <zh-CN\|en>`（新项目默认 `zh-CN`，旧配置兼容 `en`）；`workspace.ts`、`digest.ts`、`templates/*` 与各阶段 `SKILL.md` 输出纯中文/纯英文契约；`checker.ts` 兼容双语编号章节。 |
| DF-02 | P1 | Stage 1（探索与需求澄清） | 空项目未主动征询技术栈（擅定 Vue 3 + NestJS + SQLite），且 `01 §2.1` 将未独立提问的注册、角色粒度、删除策略直接写成已完成 `Q -> Decision` 问答录。 | **已修复（v1.1.0）**：升级 `sdd-explore` 与 `sdd-clarify` 规程，区分 Greenfield 新建工程与存量改造，强制分列“用户已确认决定”与“待用户确认建议”，确认卡 1 严禁伪造未提问 Q&A。 |
| DF-03 | P1 | Stage 2（架构与 UI 设计） | 接口与五态设计扎实，但首次确认卡 2 仅给 ASCII 草图，用户追问两次才生成 `ui-prototype.svg`；Phase 2 新增“首次菜单授权”契约修订缺少滚动确认卡显式变更提示。 | **已修复（v1.1.0）**：升级 `sdd-design-ui`、`sdd-design-arch` 与 `navigator.ts` 确认门提示，新建/重构页面必须在确认卡 2 附可预览原型或注明豁免理由；跨期修改已批契约须标注修订项与影响卡。 |
| DF-04 | P1 | Stage 3（任务拆解与 RTM） | 初估 Standard 6 卡，实际拆为 3 期 14 卡，`state.json` 仍停留在 `standard`；轨道阈值在文档间存在 `>8` 与 `>6` 不一致；`T12` 页面卡中途扩入后端 `roles.service.ts`；原 RTM 检查存在子串误判（`REQ-010` 命中 `REQ-01`）、仅总表提及假覆盖与 `epic` 全量漏检。 | **已修复（v1.1.0）**：统一轨道阈值为 `standard: 2~6 卡 / epic: >6 卡或多期`；多期拆卡与 `--next-phase` 自动升轨 `epic`；`frontmatter.ts` 校验 `T<number>` 编号、自然序与跨期依赖；`checker.ts` 改为实际卡片精确匹配并支持 Epic 显式未来期延期 `DEFERRED: Phase N`。 |
| DF-05 | P1 | Stage 4–5（分期流转与沙箱验收） | Phase 1 底座 `PASS` 一度被误读为整项目交付完成；原 `--next-phase` 无前置状态校验，且跨期任务未严格按 `activePhase` 隔离未来期卡片。 | **已修复（v1.1.0）**：`navigator.ts` 严格按 `activePhase` 激活任务并拦截未验收归档前的 `--next-phase`；`ActionPacket` 与摘要区分“本期进度”与“全部已登记进度”；`sdd-sandbox-verify` 强制分列本期结论与整体未验证项。 |
| DF-06 | P1 | Stage 4（Git 越界雷达） | `ai-coding-test` 未初始化 Git 仓库，原 `checker.ts` 将 `git status` 报错静默吞掉当作 `0` 个改动文件并返回 `PASS`，导致对话中误报“越界检查通过”。 | **已修复（v1.1.0）**：`checker.ts` 新增 `inspectGitModifiedFiles`，非 Git 目录明确返回 `GIT_SCOPE_UNAVAILABLE`（Exit 2）；`sdd-code-review` 严禁在无 Git 时宣称自动越界检查通过。 |
| DF-07 | P2 | Harness（抗压缩摘要） | 14 张卡完成后，`context-digest.md` 自动区单行拼接全部卡片长标题，挤占摘要预算（手写决策与死路本身高价值予以保留）。 | **已修复（v1.1.0）**：`digest.ts` 自动头部精简为“本期 X/Y \| 全部已登记 M/N”计数，手写关键决策与死路完整保留。 |
| DF-08 | P2 | Stage 6（归档与配置同步） | 最终状态已 `archived`，但 `03-tasks.md` 仍保留“本轮补齐 Phase 3”过程语气；`.sdd/config.json` 仍保留不存在的 `npm run lint`。 | **已修复规程（v1.1.0）**：升级 `sdd-explore` 与 `sdd-archive` 收口检查要求，核对真实脚本与清理过程态措辞；保留 `ai-coding-test` 原始试用产物不事后篡改。 |
