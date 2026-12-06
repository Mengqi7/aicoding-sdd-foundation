"""状态机核心：state.json 读写、阶段推进、门禁 hash 校验。"""
import json
import os
import tempfile
from datetime import datetime, timezone, timedelta
from pathlib import Path

from .common import sha256_file

STAGES = ["clarify", "design", "decompose", "build", "test", "review", "verify", "archived"]

STAGE_GATES = {
    "clarify": "dor",
    "design": "design",
    "decompose": "tasks",
    "build": "build",
    "test": "test",
    "review": "review",
    "verify": "verify",
    "archived": "rtm",
}

GATE_FILES = {
    "dor": "00-requirements.md",
    "design": "01-design.md",
    "tasks": "04-tasks.md",
    "review": "07-review/review.md",
}

TZ = timezone(timedelta(hours=8))


def now() -> str:
    return datetime.now(TZ).isoformat(timespec="seconds")


def state_path(root: Path) -> Path:
    return root / ".sdd" / "state.json"


def init_state(root: Path, project: str) -> dict:
    sdd = root / ".sdd"
    for sub in ["gates", "evidence", "05-build", "06-test", "07-review"]:
        (sdd / sub).mkdir(parents=True, exist_ok=True)
    state = {
        "schema_version": "2.0.0",
        "project": project,
        "stage": "clarify",
        "status": "in_progress",
        "lock": None,
        "gates": {g: {"passed": False, "at": None, "files": {}, "checks": []} for g in STAGE_GATES.values()},
        "waves": [],
        "rtm": {"closed": False, "gaps": []},
        "overrides": [],
        "updated_at": now(),
    }
    save_state(root, state)
    return state


def load_state(root: Path) -> dict:
    p = state_path(root)
    if not p.exists():
        raise FileNotFoundError("state.json 不存在，先执行 sdd.py init")
    return json.loads(p.read_text(encoding="utf-8"))


def save_state(root: Path, state: dict) -> None:
    state["updated_at"] = now()
    p = state_path(root)
    p.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(p.parent), suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)
    os.replace(tmp, p)


def record_gate(root: Path, gate: str, passed: bool, checks: list, files: list[str]) -> dict:
    state = load_state(root)
    rec = {
        "passed": passed,
        "at": now(),
        "checks": checks,
        "files": {str(f): sha256_file(root / f) for f in files if (root / f).exists()},
    }
    state["gates"][gate] = rec
    save_state(root, state)
    (root / ".sdd" / "gates" / f"{gate}.json").write_text(
        json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return rec


def verify_hashes(root: Path, state: dict) -> list[str]:
    """门禁通过后产物被改动 -> 返回失效清单。"""
    stale = []
    for gate, rec in state.get("gates", {}).items():
        for rel, digest in (rec.get("files") or {}).items():
            p = root / rel
            if not p.exists():
                stale.append(f"{gate}:{rel} 已被删除")
            elif sha256_file(p) != digest:
                stale.append(f"{gate}:{rel} 已被修改")
    return stale


def advance(root: Path, state: dict) -> dict:
    stage = state["stage"]
    if stage == "archived":
        return {"ok": False, "reason": "已归档，无下一阶段"}

    gate = STAGE_GATES[stage]
    rec = state["gates"].get(gate, {})
    if not rec.get("passed"):
        return {"ok": False, "reason": f"当前阶段 {stage} 的门禁 {gate} 未通过", "gate": gate}

    stale = verify_hashes(root, state)
    if stale:
        return {"ok": False, "reason": "产物在门禁通过后被改动，门禁失效，需重跑", "stale": stale}

    idx = STAGES.index(stage)
    nxt = STAGES[min(idx + 1, len(STAGES) - 1)]
    state["stage"] = nxt
    state["updated_at"] = now()
    save_state(root, state)
    return {"ok": True, "from": stage, "to": nxt}
