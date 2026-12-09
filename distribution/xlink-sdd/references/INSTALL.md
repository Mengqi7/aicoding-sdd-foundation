# 安装与发布说明

本包自包含 Node CLI，不需要 npm install，也不需要全局 sdd。

1. 解压 ZIP，确认 xlink-sdd/SKILL.md 与 scripts/runtime/ 存在。
2. 按当前 xHermes 的技能安装/导入能力选择该技能目录；若手动安装，使用当前宿主实际技能目录，不假定用户名、盘符或 Hermes profile。不得覆盖已有同名技能。
3. 新会话确认技能被发现。当前会话的技能列表可能有缓存。
4. 在授权的业务项目 cwd 下运行：
   node "<实际技能目录>/scripts/sdd.mjs" init --json
   node "<实际技能目录>/scripts/sdd.mjs" start "需求标题" --json
   node "<实际技能目录>/scripts/sdd.mjs" next --json
5. 确認输出含 activeSkillProtocol；advance 的人工确认门必须由用户审批。

当前验证只覆盖本地 CLI 与包结构，不代表已经验证 xHermes 图形界面导入或真实模型端到端调用。
ZIP 使用单根 xlink-sdd/ 目录。市场是否要求去掉根目录、额外 metadata.json、图标或表单字段，需对照实际发布页面。未确认的字段不编造。
仅发布运行必需内容，不包含 .git、.codebuddy、项目业务资料或账户截图。
上架还需作者确认代码/第三方方法论的授权与许可证以及市场规则。
初筛报名使用本地作品路径，生成报告并按授权完成飞书登记；不上传整个项目 ZIP 代替初筛。
