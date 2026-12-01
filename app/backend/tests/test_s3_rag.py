"""S3 后端自测：RAG（FTS5 字幕索引 + 查询）。"""
from __future__ import annotations

import json
import sqlite3
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db as dbmod  # noqa: E402
from app.services import materials  # noqa: E402
from app.services import rag  # noqa: E402


def build_env() -> tuple[Path, Path]:
    tmp = Path(tempfile.mkdtemp())
    db_path = tmp / "app.db"
    lib = tmp / "library"
    # 用正式迁移框架建库（迁移 #1~#3：materials/clips/conversations/messages/rag_fts/rag_index）
    dbmod.DB_PATH = db_path  # type: ignore[assignment]
    dbmod.DATA_DIR = tmp  # type: ignore[assignment]
    dbmod.init_db()
    materials.DB_PATH = db_path  # type: ignore[assignment]
    rag.DB_PATH = db_path  # type: ignore[assignment]
    conn = sqlite3.connect(db_path)
    conn.execute(
        "INSERT INTO materials (id, title, source_tag, tags, duration_ms, audio_path, transcript_path, created_at, updated_at)"
        " VALUES ('mat-test0001', '六级真题 2024-12', 'cet6', '[]', 60000, 'materials/mat-test0001/audio.mp3',"
        " 'materials/mat-test0001/transcript.json', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')"
    )
    conn.commit()
    conn.close()
    tdir = lib / "materials" / "mat-test0001"
    tdir.mkdir(parents=True, exist_ok=True)
    (tdir / "transcript.json").write_text(
        json.dumps(
            {
                "lines": [
                    {"text": "The quick brown fox jumps over the lazy dog.", "start_ms": 0, "end_ms": 2000, "words": [], "translation": ""},
                    {"text": "Education is the key to success.", "start_ms": 2000, "end_ms": 4000, "words": [], "translation": ""},
                ],
                "source_path": "audio.mp3",
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return db_path, lib


def main():
    db_path, lib = build_env()
    cfg = {"listen": {"library_root": str(lib)}}

    stats = rag.rebuild_index(cfg)
    assert stats["materials"] == 1 and stats["docs"] == 2, stats

    hits = rag.query(cfg, "quick brown fox", 5)
    assert len(hits) == 1, hits
    assert "quick" in hits[0]["text"].lower()
    assert hits[0]["source"] == "六级真题 2024-12"
    assert hits[0]["materialId"] == "mat-test0001"

    hits2 = rag.query(cfg, "education success", 5)
    assert any("Education" in h["text"] for h in hits2), hits2
    assert rag.query(cfg, "zzzzzz", 5) == []
    assert rag.query(cfg, "!!!", 5) == []

    # 增量：索引已是最新 → ensure_index 不重建
    ensured = rag.ensure_index(cfg)
    assert ensured["rebuilt"] is False, ensured
    print("rag: OK（FTS5 建索引/查询/引用来源/空查询）")


if __name__ == "__main__":
    main()
    print("all S3 rag checks done")
