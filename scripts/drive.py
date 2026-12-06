#!/usr/bin/env python3
"""通用驱动器：把「流程推进权」从 AI 手里拿走。

为什么需要它：
  让 AI「按流程走」的提示词方案都不可靠——AI 会忘记、会跳步、会自作主张。
  正确做法是让脚本当调度器：每一轮只给 AI 一个动作包，AI 做完，脚本验门禁，
  过了才推下一步。AI 永远只看见「当前这一件事」，因此不需要它记住整个流程。

三种用法：
  1) 驱动模式（全自动）：drive.py --agent-cmd "claude -p" --max-steps 8
  2) 人工模式（半自动）：drive.py --dry-run    # 只打印当前动作包，人复制给任意 AI
  3) 守卫模式（CI）：drive.py --check-only     # 只验门禁，不调 agent

退出码：0 全部推进完成 / 1 某步门禁未过就地停止 / 2 用法错误
"""
import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib.common import EXIT_GATE_FAIL, EXIT_OK, EXIT_USAGE, load_config, project_root
from lib.nextaction import compute_next, render_prompt, write_action
from lib.state import advance, load_state, verify_hashes


def run_gate(root: Path, gate: str) -> int:
    script = root / "scripts" / "gates" / f"gate_{gate}.py"
    if not script.exists():
        print(f"[drive] 门禁脚本缺失，跳过：{gate}", file=sys.stderr)
        return EXIT_OK
    return subprocess.run([sys.executable, str(script)], cwd=str(root)).returncode


def run_guard(root: Path) -> int:
    script = root / "scripts" / "gates" / "gate_scope.py"
    if not script.exists():
        return EXIT_OK
    return subprocess.run([sys.executable, str(script)], cwd=str(root)).returncode


def main() -> None:
    ap = argparse.ArgumentParser(prog="drive", description="SDD 通用驱动器")
    ap.add_argument("--agent-cmd", default="", help='外部 Agent CLI，如 "claude -p" / "codex exec"')
    ap.add_argument("--max-steps", type=int, default=5)
    ap.add_argument("--dry-run", action="store_true", help="只打印当前动作包，不调用 Agent")
    ap.add_argument("--check-only", action="store_true", help="只验门禁，不调用 Agent、不推进")
    ap.add_argument("--owner", default="drive")
    args = ap.parse_args()

    root = project_root()
    cfg = load_config(root)

    for step in range(1, args.max_steps + 1):
        state = load_state(root)
        action = compute_next(root, state, cfg)
        write_action(root, action)

        if action.get("action_type") == "none":
            print(f"[drive] 阶段 {state['stage']} 已无待办动作，结束。")
            sys.exit(EXIT_OK)

        print(f"\n{'=' * 60}\n[drive] step {step} · {state['stage']} · {action.get('action_id')}\n{'=' * 60}")
        prompt = render_prompt(action)

        if args.dry_run:
            print(prompt)
            sys.exit(EXIT_OK)

        if args.check_only:
            gate = action.get("exit", {}).get("gate")
            rc = run_gate(root, gate)
            print(f"[drive] gate {gate} -> exit {rc}")
            sys.exit(EXIT_OK if rc == 0 else EXIT_GATE_FAIL)

        if not args.agent_cmd:
            print("[drive] 未提供 --agent-cmd。下面是可以直接复制给任意 AI 工具的动作包：\n")
            print(prompt)
            sys.exit(EXIT_OK)

        print(f"[drive] 调 agent：{args.agent_cmd}")
        proc = subprocess.run(args.agent_cmd, input=prompt, shell=True, text=True, cwd=str(root))
        if proc.returncode != 0:
            print(f"[drive] Agent 退出码 {proc.returncode}，停止推进。", file=sys.stderr)
            sys.exit(EXIT_GATE_FAIL)

        rc_guard = run_guard(root)
        if rc_guard != 0:
            print("[drive] 改动越界，停止推进。修正后再跑。", file=sys.stderr)
            sys.exit(EXIT_GATE_FAIL)

        gate = action.get("exit", {}).get("gate")
        rc = run_gate(root, gate)
        print(f"[drive] gate {gate} -> exit {rc}")
        if rc != 0:
            print(f"[drive] 门禁 {gate} 未通过，就地停止（不推进、不回退，等人或 AI 修）。", file=sys.stderr)
            sys.exit(EXIT_GATE_FAIL)

        state = load_state(root)
        stale = verify_hashes(root, state)
        if stale:
            print(f"[drive] 产物在门禁后被改，门禁失效：{stale}", file=sys.stderr)
            sys.exit(EXIT_GATE_FAIL)

        res = advance(root, state)
        if not res.get("ok"):
            print(f"[drive] 推进被拒：{res}", file=sys.stderr)
            sys.exit(EXIT_GATE_FAIL)
        print(f"[drive] 推进 {res['from']} -> {res['to']}")

    print(f"[drive] 达到 max-steps={args.max_steps}，停止（安全阀，避免失控长跑）。")
    sys.exit(EXIT_OK)


if __name__ == "__main__":
    main()
