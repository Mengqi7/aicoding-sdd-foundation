<!-- SDD-FOUNDATION-START -->
## SDD (Spec-Driven Development) Lightweight Harness
遇到开发需求、功能迭代或代码修改时，请遵循轻量 SDD 导航流转（总控说明见 `.agents/skills/sdd-orchestrator/SKILL.md`）：
1. **感知阶段与切片**：运行 `npx sdd next` 查看当前所处阶段、应加载的单一阶段 `SKILL.md`（位于 `.agents/skills/sdd-*/SKILL.md`）及最小上下文文件切片。
2. **渐进式加载**：仅按需读取 `sdd next` 指定的 Skill 与上下文文件，避免上下文爆炸。
3. **死路记忆（防压缩失忆）**：踩坑发现走不通的方案或拍板关键架构决策时，立即运行 `npx sdd note --dead-end "..."` 或 `--decision "..."` 固化至 `context-digest.md`。
4. **软检核与流转**：阶段产物完成或单卡编码完成后，运行 `npx sdd check` 自检并运行 `npx sdd advance` 流转（在 `waiting_human_approval` 节点请先向用户展示《阶段决策确认卡》待用户确认后再带 `--approve` 放行）。
<!-- SDD-FOUNDATION-END -->
