# 05 · 交接与复跑

## 从文件继续，不依赖聊天导出

1. 从 [自举总览](../../../OVERVIEW.md) 进入 [需求](../spec.md)、[设计](../design.md)、[任务](../tasks.md) 与 [问题台账](../development-issues.md)。
2. 当前开发证据基于 `c14535fadb5524d91cf480f20c76e5bfe24ce37b` 上未提交的工作区。不要用 `checkout` 或覆盖 Git 索引来重现；保留交接时已有改动。
3. 已确定不做：冻结 Python 基线认证、自报 PASS、对真实仓自动提交、外部真实项目、插件/其他 Agent 和受保护 CI。候选来源与本地 actor 声明不等于远程身份认证。

## 重跑

在仓库根、项目依赖已安装的 Windows PowerShell 运行：

```powershell
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw 'TypeScript typecheck failed' }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw 'Source tests failed' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'TypeScript build failed' }
$env:SDD_TEST_ENTRY = 'dist\cli.js'
node --experimental-strip-types --test tests\e2e.test.ts
$testExit = $LASTEXITCODE
Remove-Item Env:\SDD_TEST_ENTRY
if ($testExit -ne 0) { throw "Compiled CLI integration failed: $testExit" }
```

若只需从磁盘复验一个关键场景，在 E2E 命令的测试文件前加 `--test-name-pattern='two sequential tasks'`。对已经正式归档的变更，可独立运行 `handoff --write` 补导交接，不覆盖现有文件。

前一版本未以可取、独立复核的制品固定，本轮不将当前构建自证为“版本 N 治理 N+1”。下一步是核对 [复核记录](04-review.md)，在用户授权后固定可取版本并进行正式人审，再以新真实变更验证版本接续。
