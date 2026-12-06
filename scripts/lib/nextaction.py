"""Agent 无关执行协议（AAEP）：把「下一步该干什么」变成机器可读的动作包。

为什么需要它：不同工具（Codex / Claude Code / WorkBuddy / Copilot / 自研 Harness）
能力不一样，但都能做两件事——读文件、跑命令。所以把流程指令写成 JSON + markdown
两份，能力强的工具直接解析 JSON，能力弱的工具把 markdown 当提示词用。
流程的确定性由脚本保证，不由工具能力保证。
"""
import json
from pathlib import Path

from .context import parse_task_cards, task_status

PROTOCOL = "AAEP/1.0"

STAGE_RULES = {
    "clarify": {
        "action_type": "clarify",
        "role": "需求分析师",
        "goal": "把原始需求转成可验收的需求清单，通过 DoR 八项",
        "inputs": [{"kind": "raw_requirement", "ref": "（用户原始描述 / 需求池）"}],
        "must_not": [
            "不得讨论技术实现方案",
            "不得把「快/稳定/好用」这类形容词留到设计阶段",
            "不得替业务方决定业务规则，有多种后果时必须提问",
        ],
        "acceptance": ["每条需求有 FR 编号", "每条需求有 Given/When/Then", "In/Out 边界已划", "假设显式标注", "DoR 八项打勾"],
        "output": ".sdd/00-requirements.md",
        "exit_gate": "dor",
        "evidence": None,
    },
    "design": {
        "action_type": "design",
        "role": "架构设计者",
        "goal": "基于现状快照产出可冻结的设计：影响面 + 契约 + 数据模型 + ADR",
        "inputs": [
            {"kind": "requirements", "ref": ".sdd/00-requirements.md"},
            {"kind": "repo", "ref": "（现有代码：目录结构/构建配置/相邻模块）"},
        ],
        "must_not": [
            "不得凭空画架构，必须先出「现状快照」",
            "不得改动需求语义，发现需求缺口应回退 clarify",
            "不得写业务代码",
        ],
        "acceptance": ["现状快照", "影响面（改哪些文件 + 上游 2 跳）", "API 契约（入参/出参/错误码/幂等）", "数据模型 + 迁移", "ADR 含理由与被否方案"],
        "output": ".sdd/01-design.md",
        "exit_gate": "design",
        "evidence": None,
    },
    "decompose": {
        "action_type": "decompose",
        "role": "规格工程师",
        "goal": "把设计拆成可独立运行、可独立验证的任务卡，并排出依赖 DAG",
        "inputs": [
            {"kind": "design", "ref": ".sdd/01-design.md"},
            {"kind": "requirements", "ref": ".sdd/00-requirements.md"},
        ],
        "must_not": ["不得改动需求语义", "不得产出无运行入口的任务卡", "不得留孤儿需求"],
        "acceptance": ["每张卡四要素齐全（入口/前置数据/断言/证据）", "每张卡标注来源 FR", "依赖无环", "每条需求至少一张卡"],
        "output": ".sdd/04-tasks.md",
        "exit_gate": "tasks",
        "evidence": None,
    },
    "build": {
        "action_type": "implement",
        "role": "实现工程师",
        "goal": "按任务卡实现，越界即停",
        "inputs": [],
        "must_not": ["不得修改任务卡范围外的文件", "不得修改 state.json / next-action.json", "不得跳过失败测试"],
        "acceptance": [],
        "output": "",
        "exit_gate": "build",
        "evidence": None,
    },
    "test": {
        "action_type": "test",
        "role": "测试工程师",
        "goal": "补齐五层测试，红→绿两态留痕，禁止假测试",
        "inputs": [{"kind": "tasks", "ref": ".sdd/04-tasks.md"}, {"kind": "code", "ref": "（本次改动范围）"}],
        "must_not": ["不得只测 happy path", "不得用 assert True 这类无效断言", "不得为通过而放宽验收口径"],
        "acceptance": ["单元/接口契约/集成/沙箱E2E/边界各有用例", "每组用例有红态与绿态记录", "覆盖率达标"],
        "output": ".sdd/06-test/test-report.md",
        "exit_gate": "test",
        "evidence": ".sdd/evidence",
    },
    "review": {
        "action_type": "review",
        "role": "审查者",
        "goal": "清单化审查，分级 blocker/major/minor，给出可否合并结论",
        "inputs": [{"kind": "diff", "ref": "（本次改动）"}, {"kind": "tasks", "ref": ".sdd/04-tasks.md"}],
        "must_not": ["不得直接改代码", "不得把 blocker 降级为 minor", "不得在没有回归基线的情况下判通过"],
        "acceptance": ["八项审查清单逐项打勾", "问题已分级", "回归基线对比无新增失败", "结论明确"],
        "output": ".sdd/07-review/review.md",
        "exit_gate": "review",
        "evidence": None,
    },
    "verify": {
        "action_type": "verify",
        "role": "发布把关人",
        "goal": "真环境集成验证 + RTM 闭合 + 归档",
        "inputs": [{"kind": "evidence", "ref": ".sdd/evidence"}],
        "must_not": ["不得拿沙箱结果冒充真环境", "不得以「已验证」文字代替响应体", "未完成项必须显式披露"],
        "acceptance": ["/health 与关键端点响应体已存", "前端连通（CORS/401）已验", "业务流状态变化已验", "RTM 四列闭合"],
        "output": ".sdd/08-verify/verify.md",
        "exit_gate": "verify",
        "evidence": ".sdd/evidence/verify",
    },
}

STAGE_ORDER = ["clarify", "design", "decompose", "build", "test", "review", "verify", "archived"]


def _pick_task(cards: dict) -> tuple[str, dict] | tuple[None, None]:
    """优先 doing，其次第一个 todo。"""
    for tid, c in cards.items():
        if task_status(c["fields"]) == "doing":
            return tid, c
    for tid, c in cards.items():
        if task_status(c["fields"]) == "todo":
            return tid, c
    return None, None


def compute_next(root: Path, state: dict, cfg: dict) -> dict:
    stage = state.get("stage", "clarify")
    base = {
        "protocol": PROTOCOL,
        "project": state.get("project"),
        "stage": stage,
        "generated_at": state.get("updated_at"),
        "context_digest": ".sdd/context-digest.md",
    }

    if stage == "archived":
        return {**base, "action_id": None, "action_type": "none", "goal": "已归档，无下一步动作"}

    rule = dict(STAGE_RULES.get(stage, {}))

    if stage == "build":
        tasks_p = root / cfg["paths"]["tasks"]
        cards = parse_task_cards(tasks_p.read_text(encoding="utf-8")) if tasks_p.exists() else {}
        tid, card = _pick_task(cards)
        if tid is None:
            return {
                **base, "action_id": None, "action_type": "advance",
                "role": "实现工程师",
                "goal": "所有任务卡已完成，推进到测试阶段",
                "next_command": "py -3 scripts/sdd.py gate run build && py -3 scripts/sdd.py advance --owner <you>",
                "inputs": [], "constraints": {"write_allow": [], "write_deny": [], "must_not": []},
                "acceptance": [], "evidence": None, "exit": {"gate": "build"},
                "on_blocked": "若有卡未闭环，回到 04-tasks.md 补状态与证据",
            }
        f = card["fields"]
        allow = [s.strip() for s in (f.get("改动范围") or "").split(",") if s.strip()]
        evidence_dir = (f.get("证据产出") or f".sdd/evidence/{tid}").strip()
        return {
            **base,
            "action_id": tid,
            "action_type": "implement",
            "role": "实现工程师",
            "goal": f"{tid} {card['title']}",
            "inputs": [
                {"kind": "task_card", "ref": f".sdd/04-tasks.md#{tid}"},
                {"kind": "contract", "ref": ".sdd/01-design.md"},
                {"kind": "context", "ref": ".sdd/context-digest.md"},
            ],
            "constraints": {
                "write_allow": allow or ["（未声明，默认仅限与本卡直接相关的文件）"],
                "write_deny": [".sdd/state.json", ".sdd/next-action.json", ".sdd/gates/**", ".sdd/context-digest.md"],
                "must_not": [
                    "不得修改任务卡范围外的文件",
                    "不得修改状态类文件（由脚本唯一写入）",
                    "不得为让测试通过而放宽断言或跳过用例",
                ],
            },
            "acceptance": [
                f"运行入口可执行：{f.get('运行入口', '未声明')}",
                f"断言成立：{f.get('断言', '未声明')}",
                f"证据落到：{evidence_dir}",
            ],
            "evidence": {"dir": evidence_dir, "required": [f.get("证据", "见任务卡")]},
            "exit": {"gate": "build", "scope_check": "py -3 scripts/sdd.py guard"},
            "on_blocked": "写 .sdd/handoff.md 记录卡点，然后 py -3 scripts/sdd.py rollback --to build --reason <原因>",
        }

    base.update({
        "action_id": stage,
        "action_type": rule["action_type"],
        "role": rule["role"],
        "goal": rule["goal"],
        "inputs": rule["inputs"],
        "constraints": {
            "write_allow": [rule["output"]] if rule.get("output") else [],
            "write_deny": [".sdd/state.json", ".sdd/next-action.json", ".sdd/gates/**"],
            "must_not": rule["must_not"],
        },
        "acceptance": rule["acceptance"],
        "output": rule.get("output"),
        "evidence": rule.get("evidence"),
        "exit": {"gate": rule["exit_gate"], "command": f"py -3 scripts/sdd.py gate run {rule['exit_gate']}"},
        "on_blocked": f"缺口写入 .sdd/handoff.md，留在 {stage} 阶段补齐后重跑门禁",
    })
    return base


def render_prompt(action: dict) -> str:
    """把动作包渲染成给任意 AI 工具直接用的提示词（弱能力工具走这条路）。"""
    if action.get("action_type") == "none":
        return "已归档，无下一步动作。"

    L = [
        f"# 下一步动作：{action.get('action_id') or '（无）'}",
        "",
        f"**角色**：{action.get('role')}　**阶段**：{action.get('stage')}",
        f"**目标**：{action.get('goal')}",
        "",
        "## 进场先读（只读这些，不要全仓库乱翻）",
    ]
    L.append(f"- 上下文快照：{action.get('context_digest')}")
    for i in action.get("inputs") or []:
        L.append(f"- {i.get('kind')}：{i.get('ref')}")

    c = action.get("constraints") or {}
    L += ["", "## 边界"]
    if c.get("write_allow"):
        L.append(f"- 只允许改：{', '.join(c['write_allow'])}")
    if c.get("write_deny"):
        L.append(f"- 禁止改：{', '.join(c['write_deny'])}")
    for m in c.get("must_not") or []:
        L.append(f"- {m}")

    L += ["", "## 出口条件（缺一不算完成）"]
    for a in action.get("acceptance") or []:
        L.append(f"- {a}")

    ev = action.get("evidence")
    L += ["", "## 证据"]
    if ev:
        if isinstance(ev, dict):
            L.append(f"- 落到 {ev.get('dir')}，必须包含：{', '.join(ev.get('required') or [])}")
        else:
            L += [f"- 落到 {ev}"]
    ex = action.get("exit") or {}
    L += ["", "## 收尾"]
    L.append(f"- 跑门禁：{ex.get('command') or 'py -3 scripts/sdd.py gate run ' + str(ex.get('gate'))}")
    L.append(f"- 越界自检：{ex.get('scope_check', 'py -3 scripts/sdd.py guard')}")
    L.append(f"- 阻塞时：{action.get('on_blocked')}")
    L.append("- **禁止**自行修改 state.json / next-action.json 来「让流程通过」，那是伪造。")
    L.append("")
    return "\n".join(L)


def write_action(root: Path, action: dict) -> Path:
    p = root / ".sdd" / "next-action.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(action, ensure_ascii=False, indent=2), encoding="utf-8")
    return p
