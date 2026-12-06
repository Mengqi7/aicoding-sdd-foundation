"""交接协议：会话/Agent 切换时把「现场」压成一份可被任何人接手的文件。

与 context-digest 的分工：
- digest = 当前工作集（纵向：我现在要做什么）
- handoff = 交接点（横向：上一个人做到哪、哪些坑别再踩）
决策与死路只维护一份（在 digest 的 MANUAL 区），handoff 引用它，避免两处漂移。
"""
import re
from pathlib import Path

from .context import extract_manual, parse_task_cards, task_status
from .nextaction import compute_next


def _section(mtext: str, name: str) -> list[str]:
    """取 MANUAL 区某段的有效条目：剔除空行、引用说明行、未填占位。"""
    parts = re.split(r"\n(?=##\s)", mtext)
    for p in parts:
        head = re.match(r"##\s*(.+)", p)
        if head and name in head.group(1):
            body = p.split("\n", 1)[1].strip() if "\n" in p else ""
            keep = []
            for ln in body.splitlines():
                s = ln.strip()
                if not s or s.startswith(">") or "（待填" in s:
                    continue
                keep.append(s)
            return keep
    return []


def build_handoff(root: Path, state: dict, cfg: dict, to_role: str, next_step: str = "") -> str:
    tasks_p = root / cfg["paths"]["tasks"]
    cards = parse_task_cards(tasks_p.read_text(encoding="utf-8")) if tasks_p.exists() else {}
    doing = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "doing"]
    todo = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "todo"]
    done = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "done"]
    blocked = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "blocked"]

    manual = extract_manual(root / ".sdd" / "context-digest.md")
    decisions = _section(manual, "不可遗忘的决策")
    deadends = _section(manual, "已排除的死路")
    opens = _section(manual, "开放问题")
    intent = _section(manual, "下一步意图")

    L = ["# 交接检查点（Handoff）", ""]
    L.append(f"- **交给**：{to_role}")
    L.append(f"- **时间**：{state.get('updated_at', '')}")
    L.append(f"- **阶段**：{state.get('stage')} / {state.get('status')}")
    gates = state.get("gates", {})
    L.append(f"- **门禁**：" + "、".join(f"{g}:{'PASS' if r.get('passed') else 'FAIL'}" for g, r in gates.items()))
    L.append("- **接手先做**：`py -3 scripts/sdd.py context && py -3 scripts/sdd.py next`")
    L.append("")

    L += ["## 1. 已完成（只认证据，不认口头）", ""]
    if done:
        for tid, v in done:
            L.append(f"- {tid} {v['title']}　证据：{v['fields'].get('证据产出', '-')}")
    else:
        L.append("- 无")
    L.append("")

    L += ["## 2. 未完成", ""]
    for tid, v in doing:
        L.append(f"- **{tid} {v['title']}**（进行中）下一步：{v['fields'].get('下一步', '见任务卡')}")
    for tid, v in blocked:
        L.append(f"- **{tid} {v['title']}**（阻塞）原因：{v['fields'].get('阻塞原因', '未填写')}")
    if todo:
        L.append(f"- 待办 {len(todo)} 张：{', '.join(t for t, _ in todo[:12])}" + ("…" if len(todo) > 12 else ""))
    if not (doing or blocked or todo):
        L.append("- 无")
    L.append("")

    L += ["## 3. 不能重开的决策（理由已冻结）", ""]
    L += decisions or ["- 无（若确实无决策，请在 context-digest 的 MANUAL 区写明「本阶段无新增决策」）"]
    L.append("")

    L += ["## 4. 已排除的死路（别再试）", ""]
    L += deadends or ["- 无（这条最容易被压缩掉，代价最高：空了下一个 Agent 会重走一遍）"]
    L.append("")

    L += ["## 5. 开放问题 / 阻塞", ""]
    L += opens or ["- 无"]
    L.append("")

    L += ["## 6. 下一步（命令级，机器计算为准）", ""]
    action = compute_next(root, state, cfg)
    aid = action.get("action_id")
    L.append(f"- 当前动作：{aid or '无'} —— {action.get('goal', '')}")
    if intent:
        L.append(f"- 上一位的意图（可能已过期，仅作参考）：{' '.join(intent).lstrip('- ')}")
    if next_step:
        L.append(f"- 额外要求：{next_step}")
    L.append(f"- 取执行包：`py -3 scripts/sdd.py next --prompt`")
    L.append("")

    L += ["## 7. 环境状态", ""]
    L.append("- 依赖已装：待接手确认（`py -3 scripts/sdd.py guard` 会告诉你能不能推进）")
    ev = root / cfg["paths"].get("evidence", ".sdd/evidence")
    n = len([p for p in ev.rglob("*") if p.is_file()]) if ev.exists() else 0
    L.append(f"- 证据文件：{n} 个（索引见 .sdd/context-digest.md）")
    L.append("")
    return "\n".join(L)


def write_handoff(root: Path, state: dict, cfg: dict, to_role: str, next_step: str = "") -> Path:
    p = root / ".sdd" / "handoff.md"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(build_handoff(root, state, cfg, to_role, next_step), encoding="utf-8")
    return p
