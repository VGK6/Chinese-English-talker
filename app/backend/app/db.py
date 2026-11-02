"""SQLite：PRAGMA user_version 迁移框架（计划 T0.3）。

- 迁移一旦发布只增不改，新迁移追加版本号；
- 每次启动幂等执行未应用迁移；
- 迁移 #1 建 meta 表（schema_version 元数据）。
"""
from __future__ import annotations

import sqlite3

from .config import DATA_DIR

DB_PATH = DATA_DIR / "app.db"
SCHEMA_VERSION = 1


def _migration_1_meta(conn: sqlite3.Connection) -> None:
    """迁移 #1：meta 表（键值元数据）。"""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS meta ("
        " key TEXT PRIMARY KEY,"
        " value TEXT NOT NULL,"
        " updated_at TEXT NOT NULL DEFAULT (datetime('now'))"
        ")"
    )
    conn.execute(
        "INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1')"
    )


MIGRATIONS: dict[int, "callable"] = {
    1: _migration_1_meta,
}


def init_db() -> None:
    """创建/升级数据库至最新版本（幂等）。"""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        current = conn.execute("PRAGMA user_version").fetchone()[0]
        for version in sorted(MIGRATIONS):
            if version > current:
                MIGRATIONS[version](conn)
                conn.execute(f"PRAGMA user_version = {version}")
        # T01-01：schema_version 由 PRAGMA user_version 派生写回，新增迁移自动同步
        final_version = conn.execute("PRAGMA user_version").fetchone()[0]
        conn.execute(
            "INSERT OR REPLACE INTO meta (key, value, updated_at)"
            " VALUES ('schema_version', ?, datetime('now'))",
            (str(final_version),),
        )
        conn.commit()

