#!/usr/bin/env python3
"""G8 RTM 门禁：需求-任务四列闭合，无孤儿。"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from lib.common import EXIT_GATE_FAIL, EXIT_OK, emit, load_config, project_root
from lib.rtm import find_gaps, parse_requirements, parse_tasks
from lib.state import record_gate


def main():
    root = project_root()
    cfg = load_config(root)
    req_rel = cfg["paths"]["requirements"]
    task_rel = cfg["paths"]["tasks"]

    reqs = parse_requirements(root / req_rel)
    tasks = parse_tasks(root / task_rel)
    gaps = find_gaps(reqs, tasks)

    checks = [
        {"name": "需求清单非空", "ok": len(reqs) > 0, "detail": f"{len(reqs)} 条"},
        {"name": "任务清单非空", "ok": len(tasks) > 0, "detail": f"{len(tasks)} 张"},
        {"name": "四列闭合无孤儿", "ok": not gaps, "detail": "; ".join(gaps)},
    ]
    passed = all(c["ok"] for c in checks)
    emit({"gate": "rtm", "passed": passed, "checks": checks})
    record_gate(root, "rtm", passed, checks, [req_rel, task_rel])
    sys.exit(EXIT_OK if passed else EXIT_GATE_FAIL)


if __name__ == "__main__":
    main()
