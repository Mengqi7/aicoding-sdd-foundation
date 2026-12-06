#!/usr/bin/env python3
"""G-SCOPE 越界检测：防"代码跑偏"的硬机制。

原理：把任务卡声明的「改动范围」变成白名单，用 git 实际改动去比对。
Agent 说"我只改了这个文件"没有意义，git 会说实话。

降级策略：非 git 仓库时跳过检查并显式警告（不因工具缺失而卡死流程，
但也不假装检查过）。
"""
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from lib.common import EXIT_GATE_FAIL, EXIT_OK, EXIT_USAGE, emit, project_root
from lib.state import load_state, record_gate

# 脚本自己维护的状态文件，不属于业务代码越界
STATE_FILES = {
    ".sdd/state.json",
    ".sdd/next-action.json",
    ".sdd/context-digest.md",
    ".sdd/handoff.md",
}
STATE_PREFIX = (".sdd/gates/",)


def glob_to_re(pat: str) -> re.Pattern:
    out, i = [], 0
    while i < len(pat):
        if pat[i:i + 2] == "**":
            out.append(".*")
            i += 2
        elif pat[i] == "*":
            out.append("[^/]*")
            i += 1
        elif pat[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(pat[i]))
            i += 1
    return re.compile("^" + "".join(out) + "$")


def git_changed(root: Path) -> list[str] | None:
    """返回改动文件（含未跟踪）。非 git 仓库返回 None。"""
    try:
        head = subprocess.run(["git", "rev-parse", "--is-inside-work-tree"],
                              cwd=root, capture_output=True, text=True)
        if head.returncode != 0 or "true" not in head.stdout:
            return None
        files: set[str] = set()
        d = subprocess.run(["git", "diff", "--name-only"], cwd=root, capture_output=True, text=True)
        if d.returncode == 0:
            files.update(x.strip() for x in d.stdout.splitlines() if x.strip())
        s = subprocess.run(["git", "diff", "--name-only", "--cached"], cwd=root, capture_output=True, text=True)
        if s.returncode == 0:
            files.update(x.strip() for x in s.stdout.splitlines() if x.strip())
        u = subprocess.run(["git", "ls-files", "-o", "--exclude-standard"], cwd=root, capture_output=True, text=True)
        if u.returncode == 0:
            files.update(x.strip() for x in u.stdout.splitlines() if x.strip())
        return sorted(f for f in files if (root / f).exists() or f)
    except FileNotFoundError:
        return None


def is_state_file(path: str) -> bool:
    return path in STATE_FILES or path.startswith(STATE_PREFIX)


def main() -> None:
    root = project_root()
    action_p = root / ".sdd" / "next-action.json"
    if not action_p.exists():
        print("ERROR: 缺少 .sdd/next-action.json，先执行 sdd.py next", file=sys.stderr)
        sys.exit(EXIT_USAGE)

    action = json.loads(action_p.read_text(encoding="utf-8"))
    allow = [a for a in (action.get("constraints", {}).get("write_allow") or []) if "/" in a or "." in a]
    declared = bool(allow)

    changed = git_changed(root)
    if changed is None:
        emit({"gate": "scope", "passed": True, "skipped": True,
              "reason": "非 git 仓库，无法比对实际改动，已跳过（不算通过，请人工确认）"})
        sys.exit(EXIT_OK)

    changed = [c for c in changed if not is_state_file(c)]

    if not declared:
        emit({"gate": "scope", "passed": True, "skipped": True,
              "reason": "本阶段未声明代码改动白名单（文档阶段），跳过越界判定",
              "changed": changed})
        sys.exit(EXIT_OK)

    pats = [glob_to_re(a) for a in allow]
    out_of_scope = [c for c in changed if not any(p.match(c) for p in pats)]

    checks = [{
        "name": "改动未越界",
        "ok": not out_of_scope,
        "detail": ("越界文件: " + ", ".join(out_of_scope)) if out_of_scope else f"{len(changed)} 个文件均在白名单内",
    }]

    try:
        state = load_state(root)
        record_gate(root, "scope", not out_of_scope, checks, [])
    except FileNotFoundError:
        pass

    emit({"gate": "scope", "passed": not out_of_scope, "allow": allow,
          "changed": changed, "out_of_scope": out_of_scope, "checks": checks})
    sys.exit(EXIT_OK if not out_of_scope else EXIT_GATE_FAIL)


if __name__ == "__main__":
    main()
