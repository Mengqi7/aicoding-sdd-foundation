#!/usr/bin/env python3
"""SDD 底座状态机 CLI。唯一入口，AI 不得直接改 state.json。

命令分组：
  流程推进   init / status / advance / rollback
  门禁        gate run <name> / guard
  上下文工程  context [check] / next / note / handoff
  追溯        rtm
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib.adapters import TOOL_ALIASES, write_adapters
from lib.common import EXIT_GATE_FAIL, EXIT_OK, EXIT_USAGE, emit, fail, load_config, project_root
from lib.context import MAN_END, MAN_START, check_digest, budget_hint, write_digest
from lib.handoff import write_handoff
from lib.nextaction import compute_next, render_prompt, write_action
from lib.rtm import find_gaps, parse_requirements, parse_tasks
from lib.state import STAGES, advance, init_state, load_state, now, save_state, verify_hashes

GATES = ["dor", "design", "tasks", "build", "test", "review", "verify", "rtm", "scope", "context"]


def cmd_init(args):
    root = project_root()
    if (root / ".sdd" / "state.json").exists():
        fail(".sdd/state.json 已存在，不覆盖", EXIT_USAGE)
    state = init_state(root, args.project)
    emit({"ok": True, "stage": state["stage"], "state": str(root / ".sdd" / "state.json")})


def cmd_status(args):
    root = project_root()
    state = load_state(root)
    stale = verify_hashes(root, state)
    summary = {
        "project": state["project"],
        "stage": state["stage"],
        "status": state["status"],
        "lock": state.get("lock"),
        "stale_evidence": stale,
        "gates": {g: r.get("passed") for g, r in state["gates"].items()},
        "context_digest": check_digest(root)["ok"],
    }
    if args.json:
        emit(summary)
    else:
        print(f"项目: {summary['project']}")
        print(f"阶段: {summary['stage']}  状态: {summary['status']}")
        if summary["lock"]:
            print(f"锁: {summary['lock']['owner']} @ {summary['lock']['at']}")
        print("门禁:")
        for g, ok in summary["gates"].items():
            print(f"  {'PASS' if ok else 'FAIL'}  {g}")
        print(f"上下文快照: {'完整' if summary['context_digest'] else '缺失/未填'}")
        if stale:
            print("产物已变更，以下门禁失效:")
            for s in stale:
                print(f"  - {s}")


def cmd_gate(args):
    root = project_root()
    if not (root / ".sdd" / "state.json").exists():
        fail("未初始化，先执行 sdd.py init", EXIT_USAGE)
    if args.gate == "context":
        res = check_digest(root)
        emit({"gate": "context", **res})
        sys.exit(EXIT_OK if res["ok"] else EXIT_GATE_FAIL)
    script = root / "scripts" / "gates" / f"gate_{args.gate}.py"
    if not script.exists():
        fail(f"门禁脚本不存在: {script}", EXIT_USAGE)
    proc = subprocess.run([sys.executable, str(script)], cwd=str(root))
    sys.exit(proc.returncode)


def cmd_guard(args):
    root = project_root()
    script = root / "scripts" / "gates" / "gate_scope.py"
    if not script.exists():
        fail("缺少 gate_scope.py", EXIT_USAGE)
    proc = subprocess.run([sys.executable, str(script)], cwd=str(root))
    sys.exit(proc.returncode)


def cmd_advance(args):
    root = project_root()
    state = load_state(root)
    if state.get("lock") and state["lock"]["owner"] != args.owner:
        fail(f"当前被 {state['lock']['owner']} 锁定，无法推进", EXIT_GATE_FAIL)

    cfg = load_config(root)
    if cfg.get("enforce_context_digest", True):
        ck = check_digest(root)
        if not ck["ok"]:
            emit({"ok": False, "reason": "上下文快照未就绪，交接内容缺失即不允许推进", "context": ck})
            sys.exit(EXIT_GATE_FAIL)

    res = advance(root, state)
    if not res["ok"]:
        print(json.dumps(res, ensure_ascii=False, indent=2), file=sys.stderr)
        sys.exit(EXIT_GATE_FAIL)
    emit(res)


def cmd_rollback(args):
    root = project_root()
    if args.to not in STAGES:
        fail(f"未知阶段: {args.to}", EXIT_USAGE)
    state = load_state(root)
    state["stage"] = args.to
    state["status"] = "in_progress"
    state.setdefault("overrides", []).append(
        {"type": "rollback", "to": args.to, "reason": args.reason, "at": now()}
    )
    save_state(root, state)
    emit({"ok": True, "to": args.to, "reason": args.reason})


def cmd_lock(args):
    root = project_root()
    state = load_state(root)
    if args.action == "lock":
        if state.get("lock"):
            fail(f"已被 {state['lock']['owner']} 锁定", EXIT_GATE_FAIL)
        state["lock"] = {"owner": args.owner, "at": now()}
    else:
        if not state.get("lock"):
            fail("当前无锁", EXIT_GATE_FAIL)
        if state["lock"]["owner"] != args.owner:
            fail(f"锁属于 {state['lock']['owner']}，不能由 {args.owner} 解锁", EXIT_GATE_FAIL)
        state["lock"] = None
    save_state(root, state)
    emit({"ok": True, "lock": state.get("lock")})


def cmd_rtm(args):
    root = project_root()
    cfg = load_config(root)
    reqs = parse_requirements(root / cfg["paths"]["requirements"])
    tasks = parse_tasks(root / cfg["paths"]["tasks"])
    gaps = find_gaps(reqs, tasks)
    if args.action == "verify":
        if gaps:
            emit({"ok": False, "gaps": gaps})
            sys.exit(EXIT_GATE_FAIL)
        emit({"ok": True, "requirements": len(reqs), "tasks": len(tasks)})
    else:
        emit({"ok": True, "requirements": len(reqs), "tasks": len(tasks), "gaps": gaps})


def cmd_context(args):
    root = project_root()
    state = load_state(root)
    cfg = load_config(root)
    if args.action == "check":
        res = check_digest(root)
        emit({"gate": "context", **res})
        sys.exit(EXIT_OK if res["ok"] else EXIT_GATE_FAIL)
    state["_stale"] = verify_hashes(root, state)
    action = compute_next(root, state, cfg)
    p = write_digest(root, state, cfg, action)
    text = p.read_text(encoding="utf-8")
    emit({
        "ok": True,
        "path": str(p.relative_to(root)),
        "budget": budget_hint(text),
        "manual_empty": check_digest(root)["ok"] is False,
        "hint": "用 sdd.py note 补齐 MANUAL 区（决策/死路/开放问题/下一步），否则无法 advance",
    })


def cmd_note(args):
    """往 context-digest 的 MANUAL 区追加一条，避免手改格式出错。"""
    root = project_root()
    p = root / ".sdd" / "context-digest.md"
    if not p.exists():
        fail("先执行 sdd.py context", EXIT_USAGE)
    text = p.read_text(encoding="utf-8")
    m = re.search(re.escape(MAN_START) + r"(.*?)" + re.escape(MAN_END), text, re.S)
    if not m:
        fail("context-digest.md 缺少 MANUAL 区", EXIT_USAGE)
    body = m.group(1)

    pairs = [
        (args.decision, "不可遗忘的决策"),
        (args.dead_end, "已排除的死路"),
        (args.question, "开放问题"),
        (args.next, "下一步意图"),
    ]
    added = []
    for val, sec in pairs:
        if not val:
            continue
        parts = re.split(r"(\n##\s+[^\n]+\n)", body)
        rebuilt, hit = [], False
        for chunk in parts:
            if re.match(r"\n##\s+", chunk) and sec.split("/")[0][:4] in chunk:
                hit = True
                rebuilt.append(chunk)
                continue
            if hit and re.match(r"\n##\s+", chunk):
                hit = False
            if hit:
                chunk = "\n".join(ln for ln in chunk.splitlines() if "（待填" not in ln)
                if chunk and not chunk.endswith("\n"):
                    chunk += "\n"
                chunk += f"- {val}\n"
                hit = False
            rebuilt.append(chunk)
        body = "".join(rebuilt)
        added.append(sec)

    new = text[:m.start(1)] + body + text[m.end(1):]
    p.write_text(new, encoding="utf-8")
    emit({"ok": True, "added": added, "path": str(p.relative_to(root))})


def cmd_next(args):
    root = project_root()
    state = load_state(root)
    cfg = load_config(root)
    action = compute_next(root, state, cfg)
    write_action(root, action)
    if args.prompt:
        print(render_prompt(action))
    else:
        emit(action)


def cmd_handoff(args):
    root = project_root()
    state = load_state(root)
    cfg = load_config(root)
    p = write_handoff(root, state, cfg, args.to, args.next_step or "")
    emit({"ok": True, "path": str(p.relative_to(root)), "to": args.to})


def cmd_adapt(args):
    """为各 AI 工具生成纪律适配壳，内容源永远是 AGENTS.md。"""
    root = project_root()
    tools: list[str] = []
    for t in args.tools.split(","):
        t = t.strip().lower()
        if not t:
            continue
        tools.extend(TOOL_ALIASES.get(t, [t]))
    written = write_adapters(root, tools)
    emit({"ok": True, "written": written, "source": "AGENTS.md"})


def build_parser():
    p = argparse.ArgumentParser(prog="sdd", description="SDD 交付底座状态机")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("init", help="初始化 .sdd/")
    s.add_argument("--project", required=True)
    s.set_defaults(func=cmd_init)

    s = sub.add_parser("status", help="查看进度")
    s.add_argument("--json", action="store_true")
    s.set_defaults(func=cmd_status)

    s = sub.add_parser("gate", help="运行门禁")
    s.add_argument("action", choices=["run"])
    s.add_argument("gate", choices=GATES)
    s.set_defaults(func=cmd_gate)

    s = sub.add_parser("guard", help="越界检测（防代码跑偏）")
    s.set_defaults(func=cmd_guard)

    s = sub.add_parser("advance", help="门禁全过才推进")
    s.add_argument("--owner", default="")
    s.set_defaults(func=cmd_advance)

    s = sub.add_parser("rollback", help="回退阶段")
    s.add_argument("--to", required=True)
    s.add_argument("--reason", required=True)
    s.set_defaults(func=cmd_rollback)

    s = sub.add_parser("lock", help="团队锁")
    s.add_argument("action", choices=["lock", "unlock"])
    s.add_argument("--owner", required=True)
    s.set_defaults(func=cmd_lock)

    s = sub.add_parser("rtm", help="追溯矩阵")
    s.add_argument("action", choices=["build", "verify"])
    s.set_defaults(func=cmd_rtm)

    s = sub.add_parser("context", help="生成/校验上下文快照")
    s.add_argument("action", nargs="?", default="build", choices=["build", "check"])
    s.set_defaults(func=cmd_context)

    s = sub.add_parser("note", help="向上下文快照 MANUAL 区追加记录")
    s.add_argument("--decision", default="")
    s.add_argument("--dead-end", default="")
    s.add_argument("--question", default="")
    s.add_argument("--next", default="")
    s.set_defaults(func=cmd_note)

    s = sub.add_parser("next", help="输出下一步动作包（AAEP）")
    s.add_argument("--prompt", action="store_true", help="输出提示词版而非 JSON")
    s.set_defaults(func=cmd_next)

    s = sub.add_parser("handoff", help="生成交接检查点")
    s.add_argument("--to", required=True, help="接手角色")
    s.add_argument("--next-step", default="")
    s.set_defaults(func=cmd_handoff)

    s = sub.add_parser("adapt", help="生成各 AI 工具的纪律适配壳")
    s.add_argument("--tools", default="all",
                   help="all 或逗号分隔：agents,claude,copilot,cursor,gemini,windsurf")
    s.set_defaults(func=cmd_adapt)

    return p


def main():
    args = build_parser().parse_args()
    try:
        args.func(args)
    except FileNotFoundError as e:
        fail(str(e), EXIT_USAGE)


if __name__ == "__main__":
    main()
