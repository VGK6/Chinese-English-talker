"""SQLite：PRAGMA user_version 迁移框架（计划 T0.3；S2 迁移 #2；S3 迁移 #3）。

- 迁移一旦发布只增不改，新迁移追加版本号；
- 每次启动幂等执行未应用迁移；
- 迁移 #1 建 meta 表（schema_version 元数据）；
- 迁移 #2 建 materials/clips 表（S2 听力素材与片段库）；
- 迁移 #3 建 conversations/messages/rag_fts/rag_index（S3 对话与 RAG 字幕检索）。
"""
from __future__ import annotations

import sqlite3

from .config import DATA_DIR

DB_PATH = DATA_DIR / "app.db"
SCHEMA_VERSION = 3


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


def _migration_2_media(conn: sqlite3.Connection) -> None:
    """迁移 #2：materials（素材）与 clips（片段库）。"""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS materials ("
        " id TEXT PRIMARY KEY,"
        " title TEXT NOT NULL,"
        " source_tag TEXT NOT NULL DEFAULT 'other',"
        " tags TEXT NOT NULL DEFAULT '[]',"
        " duration_ms INTEGER NOT NULL DEFAULT 0,"
        " audio_path TEXT NOT NULL,"
        " transcript_path TEXT,"
        " translated INTEGER NOT NULL DEFAULT 0,"
        " created_at TEXT NOT NULL,"
        " updated_at TEXT NOT NULL"
        ")"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS clips ("
        " id TEXT PRIMARY KEY,"
        " material_id TEXT,"
        " name TEXT NOT NULL,"
        " tags TEXT NOT NULL DEFAULT '[]',"
        " color TEXT NOT NULL DEFAULT '#5B8DEF',"
        " start_ms INTEGER NOT NULL DEFAULT 0,"
        " end_ms INTEGER NOT NULL DEFAULT 0,"
        " text_en TEXT NOT NULL DEFAULT '',"
        " text_zh TEXT NOT NULL DEFAULT '',"
        " audio_path TEXT NOT NULL,"
        " created_at TEXT NOT NULL"
        ")"
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_materials_created ON materials(created_at)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_clips_material ON clips(material_id)")


def _migration_3_chat(conn: sqlite3.Connection) -> None:
    """迁移 #3：S3 对话（conversations/messages）与 RAG（FTS5 字幕索引）。"""
    conn.execute(
        "CREATE TABLE IF NOT EXISTS conversations ("
        " id TEXT PRIMARY KEY,"
        " scene TEXT NOT NULL,"
        " title TEXT NOT NULL DEFAULT '',"
        " created_at TEXT NOT NULL,"
        " updated_at TEXT NOT NULL"
        ")"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS messages ("
        " id INTEGER PRIMARY KEY AUTOINCREMENT,"
        " conversation_id TEXT NOT NULL,"
        " role TEXT NOT NULL,"
        " text_en TEXT NOT NULL DEFAULT '',"
        " text_zh TEXT NOT NULL DEFAULT '',"
        " audio_path TEXT,"
        " created_at TEXT NOT NULL"
        ")"
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_conversations_scene ON conversations(scene)")
    # RAG：素材转写字幕全文索引（FTS5）
    conn.execute(
        "CREATE VIRTUAL TABLE IF NOT EXISTS rag_fts USING fts5("
        " text,"
        " source UNINDEXED,"
        " material_id UNINDEXED,"
        " tokenize = 'unicode61'"
        ")"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS rag_index ("
        " material_id TEXT PRIMARY KEY,"
        " transcript_mtime REAL NOT NULL DEFAULT 0,"
        " indexed_at TEXT NOT NULL DEFAULT (datetime('now'))"
        ")"
    )


MIGRATIONS: dict[int, "callable"] = {
    1: _migration_1_meta,
    2: _migration_2_media,
    3: _migration_3_chat,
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
