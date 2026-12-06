"""上下文工程：把"必须记住的东西"从上下文搬到文件，实现最小工作集重建。

设计要点：
- 快照分两区：GENERATED（脚本生成，AI 不许改）+ MANUAL（AI 必须维护）
- 刷新时保留 MANUAL 区，所以反复重建不会丢失人/AI 的判断
- 只存"不可重建的"：决策与死路；其余一律存路径引用
"""
import re
from pathlib import Path

GEN_START = "<!-- GENERATED:START 本区由 sdd.py context 生成，禁止手改 -->"
GEN_END = "<!-- GENERATED:END -->"
MAN_START = "<!-- MANUAL:START 本区由当前 Agent 维护，交接前必须更新 -->"
MAN_END = "<!-- MANUAL:END -->"

MANUAL_DEFAULT = """## 不可遗忘的决策

> 记「为什么这么做」。丢了理由，下一个 Agent 会做出错误判断。只写一条一句话，细节留在 ADR 原文。

- D1: （待填）

## 已排除的死路

> 记「试过但不行、别再试」。这是压缩时最容易丢、代价最高的一类信息——丢了就会重走一遍。

- X1: （待填）

## 开放问题 / 阻塞

- Q1: （待填）

## 下一步意图

- （待填：一句话说明接下来要干什么，命令级细节见 .sdd/next-action.json）
"""

TASK_HEAD_RE = re.compile(r"^##\s*(FR-\d{2,}-T\d+)\s*(.*)$", re.M)
REQ_HEAD_RE = re.compile(r"^###\s*(FR-\d{2,})\s*(.*)$", re.M)
ADR_RE = re.compile(r"(ADR-\d+|决定-\d+)")
FIELD_RE = re.compile(r"^-\s*([^：:]{1,12})[：:]\s*(.*)$")


def parse_task_cards(text: str) -> dict:
    """解析任务卡：{任务ID: {title, fields, raw}}。"""
    cards = {}
    parts = re.split(r"\n(?=##\s)", text)
    for p in parts:
        m = TASK_HEAD_RE.search(p)
        if not m:
            continue
        tid, title = m.group(1), m.group(2).strip()
        fields = {}
        for line in p.splitlines():
            fm = FIELD_RE.match(line.strip())
            if fm:
                fields[fm.group(1).strip()] = fm.group(2).strip()
        cards[tid] = {"title": title, "fields": fields, "raw": p.strip()}
    return cards


def parse_requirements_brief(text: str) -> list[tuple[str, str]]:
    """解析需求：[(ID, 标题)]，验收细节不进来（留在原文）。"""
    return [(m.group(1), m.group(2).strip()) for m in REQ_HEAD_RE.finditer(text)]


def parse_adrs(text: str) -> list[str]:
    """抽取 ADR 标题行，只留一句话。"""
    out = []
    for line in text.splitlines():
        if ADR_RE.search(line) and len(line.strip()) < 200:
            out.append(line.strip().lstrip("-*# ").strip())
    return out[:20]


def task_status(fields: dict) -> str:
    s = (fields.get("状态") or "todo").strip().lower()
    return s if s in {"todo", "doing", "done", "blocked"} else "todo"


def extract_manual(path: Path) -> str:
    if not path.exists():
        return MANUAL_DEFAULT
    t = path.read_text(encoding="utf-8")
    m = re.search(re.escape(MAN_START) + r"(.*?)" + re.escape(MAN_END), t, re.S)
    return m.group(1) if m else MANUAL_DEFAULT


def manual_is_empty(mtext: str) -> list[str]:
    """返回仍为「待填」的段名清单。"""
    empty = []
    for sec in re.split(r"\n(?=##\s)", mtext):
        head = re.match(r"##\s*(.+)", sec)
        if not head:
            continue
        if "（待填" in sec:
            empty.append(head.group(1).strip())
    return empty


def build_digest(root: Path, state: dict, cfg: dict, next_hint: dict | None = None) -> str:
    paths = cfg["paths"]
    req_p = root / paths["requirements"]
    design_p = root / paths["design"]
    tasks_p = root / paths["tasks"]
    ev_p = root / paths.get("evidence", ".sdd/evidence")

    reqs = parse_requirements_brief(req_p.read_text(encoding="utf-8")) if req_p.exists() else []
    adrs = parse_adrs(design_p.read_text(encoding="utf-8")) if design_p.exists() else []
    cards = parse_task_cards(tasks_p.read_text(encoding="utf-8")) if tasks_p.exists() else {}

    doing = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "doing"]
    blocked = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "blocked"]
    todo = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "todo"]
    done = [(k, v) for k, v in cards.items() if task_status(v["fields"]) == "done"]

    L = []
    L.append("# 上下文快照（Context Digest）")
    L.append("")
    L.append("> 这是「最小工作集」。任何 Agent / 任何会话进场，先读本文件即可恢复现场；")
    L.append("> 细节一律按路径回原文取，不要凭记忆补。")
    L.append("")
    L.append(GEN_START)
    L.append("")
    L.append("## 现场")
    L.append(f"- 项目：{state.get('project')}　技术栈：{cfg.get('project', {}).get('stack', 'unknown')}")
    L.append(f"- 阶段：**{state.get('stage')}**　状态：{state.get('status')}")
    lock = state.get("lock")
    L.append(f"- 锁：{lock['owner'] + ' @ ' + lock['at'] if lock else '无'}")
    L.append(f"- 更新：{state.get('updated_at', '')}")
    L.append("")

    L.append("## 门禁")
    L.append("| 门禁 | 结果 | 时间 |")
    L.append("|---|---|---|")
    for g, rec in state.get("gates", {}).items():
        L.append(f"| {g} | {'PASS' if rec.get('passed') else 'FAIL'} | {rec.get('at') or '-'} |")
    L.append("")

    if next_hint:
        L.append("## 下一步（机器计算，以此为准）")
        L.append(f"- 动作：{next_hint.get('action_id') or '无'}　类型：{next_hint.get('action_type')}")
        L.append(f"- 目标：{next_hint.get('goal')}")
        L.append("- 取执行包：`py -3 scripts/sdd.py next --prompt`")
        L.append("")

    L.append("## 需求（只列编号与标题，验收标准见 00-requirements.md）")
    if reqs:
        for fid, title in reqs:
            L.append(f"- {fid} {title}")
    else:
        L.append("- （尚未产出需求）")
    L.append("")

    L.append("## 设计决策（ADR 摘要，理由见 01-design.md）")
    if adrs:
        for a in adrs:
            L.append(f"- {a}")
    else:
        L.append("- （尚未产出设计）")
    L.append("")

    L.append("## 任务进度")
    L.append(f"总计 {len(cards)}：doing {len(doing)} / todo {len(todo)} / blocked {len(blocked)} / done {len(done)}")
    L.append("")
    if doing:
        L.append("### 进行中（完整卡，照此执行）")
        for tid, v in doing:
            L.append("")
            L.append(v["raw"])
    if blocked:
        L.append("")
        L.append("### 阻塞")
        for tid, v in blocked:
            why = v["fields"].get("阻塞原因", "未填写")
            L.append(f"- {tid} {v['title']} —— {why}")
    if todo:
        L.append("")
        L.append("### 待办（只列编号，需要时回 04-tasks.md 取全文）")
        batches = {}
        for tid, v in todo:
            batches.setdefault(v["fields"].get("批次", "W1"), []).append(f"{tid} {v['title']}")
        for b in sorted(batches):
            L.append(f"- {b}：" + "；".join(batches[b]))
    if done:
        L.append("")
        L.append("### 已完成（只留证据路径，内容按需再取）")
        for tid, v in done:
            L.append(f"- {tid} {v['title']}　证据：{v['fields'].get('证据产出', '-')}")
    L.append("")

    L.append("## 证据索引（不回读内容，只按路径取）")
    if ev_p.exists():
        files = sorted([p for p in ev_p.rglob("*") if p.is_file()],
                       key=lambda p: p.stat().st_mtime, reverse=True)[:25]
        if files:
            L.append("| 文件 | 大小 |")
            L.append("|---|---|")
            for f in files:
                L.append(f"| {f.relative_to(root).as_posix()} | {f.stat().st_size}B |")
        else:
            L.append("- （证据目录为空）")
    else:
        L.append("- （证据目录不存在）")
    L.append("")

    stale = state.get("_stale") or []
    if stale:
        L.append("## ⚠ 门禁失效")
        for s in stale:
            L.append(f"- {s}")
        L.append("")

    L.append(GEN_END)
    L.append("")
    L.append(MAN_START)
    L.append("")
    L.append(extract_manual(root / ".sdd" / "context-digest.md").strip())
    L.append("")
    L.append(MAN_END)
    L.append("")
    return "\n".join(L)


def budget_hint(text: str) -> str:
    chars = len(text)
    return f"约 {chars} 字符 / 估算 {chars // 2}~{chars // 3} tokens"


def write_digest(root: Path, state: dict, cfg: dict, next_hint: dict | None = None) -> Path:
    p = root / ".sdd" / "context-digest.md"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(build_digest(root, state, cfg, next_hint), encoding="utf-8")
    return p


def check_digest(root: Path) -> dict:
    """门禁 G0：上下文快照存在、两区完整、MANUAL 区已填。"""
    p = root / ".sdd" / "context-digest.md"
    checks = []
    if not p.exists():
        return {"ok": False, "checks": [{"name": "快照存在", "ok": False, "detail": "先执行 sdd.py context"}]}
    t = p.read_text(encoding="utf-8")
    checks.append({"name": "快照存在", "ok": True, "detail": str(p.relative_to(root))})
    checks.append({"name": "GENERATED 区完整", "ok": GEN_START in t and GEN_END in t, "detail": ""})
    checks.append({"name": "MANUAL 区完整", "ok": MAN_START in t and MAN_END in t, "detail": ""})
    mtext = extract_manual(p)
    empty = manual_is_empty(mtext)
    checks.append({
        "name": "MANUAL 区已填（决策/死路/开放问题/下一步）",
        "ok": not empty,
        "detail": ("未填: " + "、".join(empty)) if empty else "已填",
    })
    return {"ok": all(c["ok"] for c in checks), "checks": checks}
