# 02 · 测试报告

验证环境：Windows、Node `22.16.0`、npm `10.9.2`、Git `2.45.1.windows.1`。本轮开发基线为 HEAD `c14535fadb5524d91cf480f20c76e5bfe24ce37b` 加接手时已有的工作区改动；不得把 HEAD 单独当受测代码。

| 检查 | 实际结果 | 原件（本地，Git 忽略） |
|---|---|---|
| 接手基线 `npm.cmd test` | 42 项通过 | 接手终端输出 |
| 定向红态 `node --experimental-strip-types --test --test-name-pattern=…` | 8 项按目标失败，退出 1 | [continue-red.log](../../../local/bootstrap-evidence/continue-red.log) |
| 定向回归 `node --experimental-strip-types --test`，IO、硬化、E2E、两份 workflow 测试 | 31 项通过，退出 0 | [continue-green.log](../../../local/bootstrap-evidence/continue-green.log) |
| 独立复核问题定向红态 | 7 项按目标失败，退出 1 | [continue-review-red.log](../../../local/bootstrap-evidence/continue-review-red.log) |
| 最终 `npm.cmd test` | **53 项通过，0 失败、0 跳过，退出 0** | [continue-suite.log](../../../local/bootstrap-evidence/continue-suite.log) |
| `npm.cmd run typecheck` | 退出 0 | [continue-typecheck.log](../../../local/bootstrap-evidence/continue-typecheck.log) |
| `npm.cmd run build` | 退出 0 | [continue-build.log](../../../local/bootstrap-evidence/continue-build.log) |
| 编译入口 E2E `SDD_TEST_ENTRY=dist\cli.js` | **11 项通过，退出 0** | [continue-built-integration.log](../../../local/bootstrap-evidence/continue-built-integration.log) |
| 本仓编译 CLI `init` | `INITIALIZED`，退出 0；不修改 Git ignore | [continue-self-init.log](../../../local/bootstrap-evidence/continue-self-init.log) |
| 编译模块本地探针 | 真实超时未认证结束；同 seq 两子进程仅一个发布，退出 0 | [continue-local-probes.log](../../../local/bootstrap-evidence/continue-local-probes.log) |

具体受测源码、锁文件、测试和编译入口的 SHA-256 见 [continue-versions-and-hashes.log](../../../local/bootstrap-evidence/continue-versions-and-hashes.log)。Node 22 源码测试仍可能输出实验性类型剥离提示。npm audit 在原交接中未完成（见 [问题台账](../development-issues.md)），未宣称依赖无已知漏洞。
