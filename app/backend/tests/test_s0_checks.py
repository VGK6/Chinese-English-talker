"""S0 自测脚本（计划 T0.6 附加）：配置合并保护、SQLite 迁移幂等、契约模型可用。

用法：cd app/backend && .venv\\Scripts\\python.exe tests\\test_s0_checks.py
退出码 0 = 通过；1 = 失败。
"""
from __future__ import annotations

import importlib.util
import sqlite3
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app import config as app_config  # noqa: E402
from app import db  # noqa: E402


def check_config_merge() -> None:
    cfg = app_config.load_config()
    assert cfg["server"]["port"] == 8000, cfg["server"]
    for ns in ("llm", "tts", "asr", "listen", "search"):
        assert ns in cfg, f"missing namespace {ns}"
    # 用户已有值不被默认值覆盖（缺什么补什么）
    merged = app_config._deep_merge({"a": {"b": 1, "c": 2}}, {"a": {"b": 9}})
    assert merged["a"] == {"b": 9, "c": 2}, merged
    print("check_config_merge: OK")


def check_db_migration_idempotent() -> None:
    db.init_db()
    db.init_db()  # 幂等：重复调用不报错、不重复建表
    conn = sqlite3.connect(db.DB_PATH)
    try:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        assert version == db.SCHEMA_VERSION, f"user_version={version}"
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "meta" in tables, tables
        row = conn.execute("SELECT value FROM meta WHERE key='schema_version'").fetchone()
        assert row is not None and row[0] == str(db.SCHEMA_VERSION), row
    finally:
        conn.close()
    print("check_db_migration_idempotent: OK")


def check_contract_models() -> None:
    contracts_dir = BACKEND_DIR.parent / "shared" / "contracts"
    spec = importlib.util.spec_from_file_location("contract_models", contracts_dir / "models.py")
    assert spec and spec.loader, "cannot load shared/contracts/models.py"
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    transcript = module.Transcript(lines=[module.Line(text="hi", start_ms=0, end_ms=100)])
    assert transcript.lines[0].words == []
    assert transcript.lines[0].translation == ""

    card = module.Card(cardKey="abandon@cet4", deck="cet4", word="abandon")
    assert card.state == 0 and card.favorite is False

    log = module.ReviewLog(
        cardKey="abandon@cet4",
        rating="good",
        reviewedAt="2026-11-02T00:00:00+08:00",
        elapsedMs=3000,
    )
    assert log.rating == "good"

    manifest = module.MaterialManifest(
        version="0.1.0",
        exportedAt="2026-11-02T00:00:00+08:00",
        materials=[
            module.MaterialManifestItem(
                id="mat-00000001",
                title="t",
                audio="audio/a.mp3",
                durationMs=1000,
                sourceTag="cet4",
            )
        ],
    )
    assert manifest.materials[0].transcript is None
    assert manifest.materials[0].translated is False
    print("check_contract_models: OK")


def main() -> int:
    checks = [check_config_merge, check_db_migration_idempotent, check_contract_models]
    for fn in checks:
        try:
            fn()
        except ImportError as exc:  # 依赖未安装时跳过（如 pydantic）
            print(f"{fn.__name__}: SKIP ({exc})")
        except AssertionError as exc:
            print(f"{fn.__name__}: FAIL ({exc})")
            return 1
    print("all checks done")
    return 0


if __name__ == "__main__":
    sys.exit(main())
