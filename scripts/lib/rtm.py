"""RTM：需求→任务→代码→测试 四列闭合校验。"""
import re
from pathlib import Path

FR_RE = re.compile(r"\bFR-(\d{2,})\b")
TASK_RE = re.compile(r"\b(FR-\d{2,}-T\d+)\b")
SRC_RE = re.compile(r"来源[：:]\s*(FR-\d{2,})")


def parse_requirements(path: Path) -> dict[str, bool]:
    """返回 {FR-ID: 是否具备验收标准}。"""
    if not path.exists():
        return {}
    text = path.read_text(encoding="utf-8")
    reqs: dict[str, bool] = {}
    blocks = re.split(r"\n(?=#{2,}\s*FR-)", text)
    for b in blocks:
        m = FR_RE.search(b)
        if not m:
            continue
        fid = f"FR-{m.group(1)}"
        has_accept = bool(re.search(r"(验收|Given|WHEN|THEN|场景)", b))
        reqs[fid] = has_accept
    return reqs


def parse_tasks(path: Path) -> dict[str, str]:
    """返回 {任务ID: 来源FR-ID}。"""
    if not path.exists():
        return {}
    text = path.read_text(encoding="utf-8")
    tasks: dict[str, str] = {}
    blocks = re.split(r"\n(?=#{2,}\s*)", text)
    for b in blocks:
        tm = TASK_RE.search(b)
        if not tm:
            continue
        sm = SRC_RE.search(b)
        tasks[tm.group(1)] = sm.group(1) if sm else ""
    return tasks


def find_gaps(reqs: dict[str, bool], tasks: dict[str, str]) -> list[str]:
    gaps: list[str] = []
    task_srcs = set(tasks.values())
    for fid, has_accept in reqs.items():
        if not has_accept:
            gaps.append(f"{fid} 缺少可验收标准（Given/When/Then）")
        if fid not in task_srcs:
            gaps.append(f"{fid} 无对应任务（孤儿需求）")
    for tid, src in tasks.items():
        if not src:
            gaps.append(f"{tid} 未标注来源需求（孤儿任务）")
        elif src not in reqs:
            gaps.append(f"{tid} 来源 {src} 不存在于需求清单")
    return gaps
