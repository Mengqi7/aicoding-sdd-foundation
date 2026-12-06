"""跨工具适配：把纪律写进各家工具的约定文件，内容只维护一份。

原则：AGENTS.md 是单一事实源，其余全是 3~6 行的引用壳。
这样换工具不用重写纪律，也不会出现「6 份副本各自漂移」。
"""
from pathlib import Path

CMD = "py -3 scripts/sdd.py context && py -3 scripts/sdd.py next --prompt"

FALLBACK_AGENTS = """# AGENTS.md — 本仓库的 AI 开发纪律

不论你从 Codex、Claude Code、Cursor、Copilot、WorkBuddy 还是自研 Harness 进来，都先读完本文件。

## 进场三步
```bash
py -3 scripts/sdd.py context        # 重建现场
py -3 scripts/sdd.py next --prompt  # 拿下一步动作包（目标/边界/出口条件/证据）
```

## 五条硬规则
1. 不许改状态文件：`.sdd/state.json`、`.sdd/next-action.json`、`.sdd/gates/**` 由脚本唯一写入，手改视为伪造。
2. 不许跳过门禁：阶段结束必须 `sdd.py gate run <gate>`，`exit 1` 即不许推进。
3. 不许假测试：每组测试要有「红态（改前失败）+ 绿态（改后通过）」，只有绿态不算测过。
4. 不许越界：只改动作包 `write_allow` 内路径，`sdd.py guard` 用 git 实际改动比对。
5. 交接必须留痕：`sdd.py note --decision --dead-end --question --next` 后 `sdd.py handoff --to <角色>`。

## 阶段与门禁
clarify→dor / design→design / decompose→tasks / build→build / test→test / review→review / verify→verify / archived→rtm
"""


def _shell(title: str, note: str = "") -> str:
    body = f"""本仓库受 SDD 底座约束。**完整纪律见根目录 `AGENTS.md`，请先完整阅读，不要在此重复维护。**

进场先跑：

```bash
{CMD}
```

超出这份纪律的个人偏好，一律以 `AGENTS.md` 为准。
"""
    if note:
        body += f"\n{note}\n"
    return f"# {title}\n\n{body}"


CURSOR_RULE = f"""---
description: SDD 流程纪律（进场必读）
alwaysApply: true
---

本仓库受 SDD 底座约束，完整纪律见根目录 `AGENTS.md`。

进场先跑：`{CMD}`

不可违反：不改 `.sdd/state.json`；不跳过门禁；不写假测试；不越出任务卡声明的改动范围；交接必须 `sdd.py note` 留痕。
"""


def write_adapters(root: Path, tools: list[str]) -> list[str]:
    """生成各工具适配文件，返回已写入的相对路径。"""
    written: list[str] = []

    def put(rel: str, content: str) -> None:
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding="utf-8")
        written.append(rel)

    if "agents" in tools or not tools:
        src = root / "templates" / "AGENTS.md"
        content = src.read_text(encoding="utf-8") if src.exists() else FALLBACK_AGENTS
        put("AGENTS.md", content)

    if "claude" in tools:
        put("CLAUDE.md", _shell("CLAUDE.md"))
    if "copilot" in tools:
        put(".github/copilot-instructions.md", _shell("GitHub Copilot Instructions"))
    if "cursor" in tools:
        put(".cursor/rules/sdd.mdc", CURSOR_RULE)
    if "gemini" in tools:
        put("GEMINI.md", _shell("GEMINI.md"))
    if "windsurf" in tools:
        put(".windsurfrules", "本仓库受 SDD 底座约束，完整纪律见 AGENTS.md。\n进场先跑：" + CMD + "\n")

    return written


TOOL_ALIASES = {
    "all": ["agents", "claude", "copilot", "cursor", "gemini", "windsurf"],
    "codex": ["agents"],
}
