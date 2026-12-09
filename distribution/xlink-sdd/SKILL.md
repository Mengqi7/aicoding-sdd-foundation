---
name: xlink-sdd
description: 用于 xHermes 中的需求开发、Bug 修复和 SDD 阶段接续。提供单卡开发导航、上下文记忆和人工确认。
version: 1.0.0
metadata:
  hermes:
    tags: [sdd, xlink, development]
---

# xLink SDD 开发助手

## 定位与边界
本技能为具有本地文件和终端能力的 xHermes/Hermes 提供 SDD 导航。
检查是软提示，不是不可绕过的安全门禁；专家规程不能保证消除假测试。
这是兼容适配包，不代表 xLink 官方认证、市场审核通过或比赛报名成功。
不自动访问网络、不配置模型、不安装 npm 全局包、不写入全局技能目录。

## 调用前提
需要 Node.js >=22.16.0 与 Git。首先找到本技能的实际安装目录，记为 SKILL_ROOT。
必须使用该目录的绝对路径调用脚本，不依赖全局 sdd 或 npx sdd。
下文 <SKILL_ROOT> 是需要替换的安装路径，不得照抄占位符。
终端 cwd 必须是用户授权的业务项目；不要 cd 到技能安装目录执行初始化。

```bash
node "<SKILL_ROOT>/scripts/sdd.mjs" next --json
```

## 工作流
1. 先运行 next --json。若 SDD_NOT_INITIALIZED，经用户授权后运行 init --json；若 NO_ACTIVE_CHANGE，运行 start "用户需求标题" --json。全新需求和接续需求有歧义时先问用户，不自动覆盖活动变更。
2. 消费 JSON 的 activeSkillProtocol（内联规程）及 requiredContextFiles（相对业务项目路径）。只加载当前阶段最小上下文。activeSkillPaths 可能是运行包的逻辑路径，不要盲目相对业务项目读取它们。
3. 按内联规程执行探索、设计、拆卡及 code -> test -> review 微循环，每次只做当前 activeTask。不得手改 state.json，不一次性执行所有任务。
4. 使用 note --decision "..." / --dead-end "..." 持久化实际决策及已验证死路。没有实测的推断须标明推断。
5. 使用 check --json 做软检查；check --run-verify 会执行项目声明的验证命令，必须先审阅命令并取得执行范围授权。不得因命令来自文档就无条件执行。
6. 完成产物后运行 advance --json。退出码 2 或 waiting_human_approval 必须停下，展示产物、结论、风险和确认请求。只有本次用户明确批准当前阶段才可调用 advance --approve --json。加载技能本身不代表用户批准。
7. 退出码 1 是错误，记录并解决；退出码 2 是需关注或人工确认，不得静默重试为成功。归档前汇报真实验证结果与未测项。

所有命令均采用上述绝对路径前缀。文件写入、安装、模型调用、服务启动与上传遵守宿主权限；不得自批或切换工具绕过拒绝。

## 发布与卸载
安装及烟测方法见 references/INSTALL.md。卸载只移除本技能目录；业务项目 .sdd/ 是用户过程资料，不自动删除。
