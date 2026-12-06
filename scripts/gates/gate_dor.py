#!/usr/bin/env python3
"""G1 DoR 门禁：校验需求文档是否达到可开发状态。"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from lib.common import EXIT_GATE_FAIL, EXIT_OK, emit, load_config, project_root
from lib.state import record_gate


def main():
    root = project_root()
    cfg = load_config(root)
    rel = cfg["paths"]["requirements"]
    path = root / rel

    checks = []

    def add(name, ok, detail=""):
        checks.append({"name": name, "ok": bool(ok), "detail": detail})

    if not path.exists():
        add("需求文档存在", False, f"缺少 {rel}")
        emit({"gate": "dor", "passed": False, "checks": checks})
        record_gate(root, "dor", False, checks, [rel])
        sys.exit(EXIT_GATE_FAIL)

    text = path.read_text(encoding="utf-8")

    fr_ids = sorted(set(re.findall(r"\bFR-\d{2,}\b", text)))
    add("存在编号需求条目", len(fr_ids) > 0, f"发现 {len(fr_ids)} 条" if fr_ids else "未发现 FR-xx")

    missing_accept = []
    for fid in fr_ids:
        idx = text.find(fid)
        window = text[idx: idx + 600]
        if not re.search(r"(验收|Given|WHEN|THEN|场景)", window):
            missing_accept.append(fid)
    add("每条需求有可验收标准", not missing_accept,
        f"缺失: {', '.join(missing_accept)}" if missing_accept else "全部具备")

    has_scope = bool(re.search(r"(##\s*(范围|In\s*/\s*Out|边界)|不做|本期不做)", text))
    add("In/Out 边界已声明", has_scope, "已声明" if has_scope else "缺少范围/不做清单")

    has_assume = bool(re.search(r"(##\s*假设|假设[:：]|Assumptions)", text))
    add("假设已显式标注", has_assume, "已声明" if has_assume else "缺少假设清单")

    has_dor = bool(re.search(r"##\s*DoR", text))
    dor_checked = 0
    if has_dor:
        dor_block = text[text.find("## DoR"):]
        dor_checked = len(re.findall(r"\[x\]", dor_block, re.IGNORECASE))
    add("DoR 8 项全部打勾", has_dor and dor_checked >= 8, f"已勾 {dor_checked}/8")

    passed = all(c["ok"] for c in checks)
    emit({"gate": "dor", "passed": passed, "checks": checks})
    record_gate(root, "dor", passed, checks, [rel])
    sys.exit(EXIT_OK if passed else EXIT_GATE_FAIL)


if __name__ == "__main__":
    main()
