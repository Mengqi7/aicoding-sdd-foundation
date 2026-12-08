---
name: sdd-sandbox-verify
description: SDD Stage 5（本地沙箱真实环境拉起与端到端实证）专家技能。当所有任务卡（或当前 Phase 任务卡）完成微循环、进入 verify 阶段时加载。负责运行全量回归测试与静态检查，并在本地真实沙箱环境（临时目录/真实子进程/本地服务进程/浏览器探测）中端到端验证每个 [REQ-x] 需求场景，将实测输出写入 04-verify-report.md。
---

# `sdd-sandbox-verify` — 本地沙箱环境验证与端到端实证专家技能

> **核心使命**：彻底消灭 AI Coding **“单测全绿、一跑就崩（最后一公里烂尾交付）”** 的顽疾。单元测试通过只代表局部函数没写错，本技能要求在交付给用户之前，必须在**本地真实运行环境或隔离沙箱中把软件真正跑起来**，用真实的命令行调用、真实的 HTTP 请求或真实的页面渲染证据说话！

---

## 一、 最小输入切片（Required Context Inputs）

1. `.sdd/project-context.md`（获取项目的全量构建、类型检查、Lint 与启动命令）。
2. `.sdd/changes/<changeId>/context-digest.md`。
3. `.sdd/changes/<changeId>/01-explore-and-req.md`（重点核对 `2.2 Acceptance Scenarios [REQ-01..N]` 与 `2.3 Non-Goals`）。
4. `.sdd/changes/<changeId>/04-verify-report.md`。

---

## 二、 标准执行步骤（Step-by-Step Methodology）

### Step 1：全量回归与静态门禁检查（Full-Suite Regression & Static Gates）
单卡测试只跑了局部文件，进入 Stage 5 的第一件事是确认**本次变更没有改坏存量系统的任何功能**：
1. 运行项目配置的类型检查 / 编译命令（如 `npm run typecheck` / `npm run build` / `mvn test-compile`）。
2. 运行全量测试套件（如 `npm test` / `pytest`）。
3. 若发现任何存量测试被改坏（Regression），立即定位修复并重新跑通全量测试。

### Step 2：按项目形态执行“本地沙箱实况探测”（Live Sandbox Probe）⭐
根据项目的实际交付物形态，选择对应的本地沙箱实证方式（**严禁只跑单测代替端到端实证**）：

| 项目交付形态 | 标准本地沙箱实证方法（Live Probe Protocol） |
| :--- | :--- |
| **1. CLI 工具 / 脚本 / SDK 库** | • 创建独立的系统临时沙箱目录（如 `mktemp` / `os.tmpdir()`），或使用真实子进程调用 CLI 入口（如 `node src/cli.ts ...`）。<br>• 依次执行正常参数命令与非法/边界参数命令，捕获并核对真实的 `stdout`、`stderr`、生成的文件内容及退出码（Exit Code）。<br>• 验证完毕后清理临时沙箱目录。 |
| **2. 后端 API / 微服务** | • 在本地测试端口或沙箱容器中拉起服务进程（注意设置超时或后台受控启动）。<br>• 使用 `curl` / 测试客户端发送真实的 HTTP/RPC 请求（覆盖 `01-explore-and-req.md` 中的正常请求与异常请求）。<br>• 核对返回的真实 HTTP 状态码、响应 JSON 体及落盘/测试库状态。<br>• **探测完毕后必须干净停止（Kill）本地拉起的测试服务进程，不留僵尸进程！** |
| **3. 前端 Web 页面 / 全栈应用** | • 运行生产构建（`npm run build`）确认无打包语法错误。<br>• 拉起本地预览服务（Dev/Preview Server），使用浏览器自动化工具或页面探测检查目标路由是否正常渲染、控制台有无运行时 `ReferenceError / TypeError` 报错、5 大界面交互状态是否符合设计。 |

### Step 3：逐条核对 `[REQ-01..N]` 验收场景闭合表
对照 `01-explore-and-req.md` 中的每一条 `[REQ-x]` 场景，确认每一条都有对应的**实测命令 + 真实观察输出**支撑。
- 若存在因本地缺乏外部生产环境（如第三方支付网关、特定硬件）而无法在本地沙箱实测的项，必须在报告中**诚实标注 `[VERIFICATION_LIMIT]` 及已采用的替代验证范围**，绝对禁止伪造已测过的假输出！

---

## 三、 标准输出契约（Output Contract）

将实测证据如实写入 `.sdd/changes/<changeId>/04-verify-report.md`：

```markdown
# 04. Sandbox Verification Report: <Change Title>

## 1. Full Suite & Static Checks
- **Typecheck / Build Command**: `...` ➔ **Result**: Exit 0 (PASS)
- **Full Unit & Integration Suite**: `npm test` ➔ **Result**: N suites, M tests passed, 0 failed (Exit 0)

## 2. Live Sandbox Probe (本地沙箱端到端实测)
- **Probe Environment**: 本地临时 Git 沙箱 / 本地服务端口 ...
- **Executed Commands & Observed Outputs**:
  1. **[REQ-01] 正常主链路探测**:
     - Command: `...`
     - Observed Output: `...` (Exit 0)
  2. **[REQ-02] 边界/异常探测**:
     - Command: `...`
     - Observed Output: `...` (Expected error code verified)

## 3. Requirement Traceability & Verification Conclusion
| Requirement ID | Scenario Summary | Verification Evidence | Verdict |
| :--- | :--- | :--- | :--- |
| `REQ-01` | ... | 单测 + 沙箱实测 #1 | ✅ PASS |
| `REQ-02` | ... | 单测 + 沙箱实测 #2 | ✅ PASS |

- **Known Verification Limits (如有)**: None
- **Overall Conclusion**: **PASS**
```

写入完成后：
1. 运行 `npx sdd check` 确认报告已生成。
2. 运行 `npx sdd advance`（不带 `--approve`），向用户展示 **《🛑 阶段决策确认卡 4：全量测试与本地沙箱实测验收报告》**，请用户做最终交付确认！

---

## 四、 防跑偏红线与自检清单（Anti-Patterns & Self-Check）

- ❌ **红线 1（严禁编造终端输出）**：报告中记录的每一条命令和输出，必须是你刚刚在当前会话中真实运行并看到的输出，严禁凭想象手写假日志！
- ❌ **红线 2（严禁遗留沙箱垃圾文件或僵尸进程）**：在项目根目录做沙箱探测时，临时生成的文件必须放在系统临时目录或测试完立即清理，保持 `git status` 干净。
