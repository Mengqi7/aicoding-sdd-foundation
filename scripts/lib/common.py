"""公共工具：退出码、配置加载、JSON 输出、hash。"""
import hashlib
import json
import os
import sys
from pathlib import Path

EXIT_OK = 0
EXIT_GATE_FAIL = 1
EXIT_USAGE = 2

DEFAULT_CONFIG = {
    "project": {"name": "unnamed", "stack": "unknown"},
    "commands": {},
    "thresholds": {"coverage": 0.0, "timeout_sec": 300},
    "paths": {
        "requirements": ".sdd/00-requirements.md",
        "design": ".sdd/01-design.md",
        "tasks": ".sdd/04-tasks.md",
        "evidence": ".sdd/evidence",
    },
    "team": {"roles": [], "reviewers": []},
}


def project_root() -> Path:
    env = os.environ.get("SDD_ROOT")
    if env:
        return Path(env).resolve()
    return Path.cwd().resolve()


def load_config(root: Path | None = None) -> dict:
    root = root or project_root()
    cfg_path = root / "sdd.config.json"
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if cfg_path.exists():
        user = json.loads(cfg_path.read_text(encoding="utf-8"))
        for key, val in user.items():
            if isinstance(val, dict) and isinstance(cfg.get(key), dict):
                cfg[key].update(val)
            else:
                cfg[key] = val
    return cfg


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def emit(result: dict) -> None:
    print(json.dumps(result, ensure_ascii=False, indent=2))


def fail(msg: str, code: int = EXIT_GATE_FAIL) -> "NoReturn":
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(code)
