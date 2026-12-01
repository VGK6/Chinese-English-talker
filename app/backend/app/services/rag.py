"""RAG 检索（S3 · T3.6）：SQLite FTS5 索引素材字幕，对话时注入引用。

- 索引来源：backend/library 素材转写 JSON（逐句入库），按素材 transcript mtime 增量更新；
- 查询：FTS5 MATCH（词项双引号转义，避免运算符误用）；失败回退 LIKE；
- 返回命中句 + 来源（素材标题）+ materialId。
"""
from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path
from typing import Any

from ..db import DB_PATH

_TOKEN_RE = re.compile(r"[A-Za-z0-9']+")


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _transcript_lines(path: Path) -> list[str]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    lines = data.get("lines") if isinstance(data, dict) else None
    out: list[str] = []
    for line in lines or []:
        text = str((line or {}).get("text") or "").strip()
        if text:
            out.append(text)
    return out


def rebuild_index(cfg: dict[str, Any]) -> dict[str, Any]:
    """重建素材字幕索引（全量：先清空再入库）。返回 {materials, docs}。"""
    from .materials import list_materials, material_transcript_path

    conn = _connect()
    try:
        conn.execute("DELETE FROM rag_fts")
        conn.execute("DELETE FROM rag_index")
        materials = 0
        docs = 0
        for material in list_materials(cfg):
            tx = material_transcript_path(cfg, material)
            if tx is None or not tx.exists():
                continue
            lines = _transcript_lines(tx)
            if not lines:
                continue
            materials += 1
            title = str(material.get("title") or "素材")
            mid = str(material.get("id") or "")
            for text in lines:
                conn.execute(
                    "INSERT INTO rag_fts (text, source, material_id) VALUES (?, ?, ?)",
                    (text, title, mid),
                )
                docs += 1
            conn.execute(
                "INSERT OR REPLACE INTO rag_index (material_id, transcript_mtime) VALUES (?, ?)",
                (mid, tx.stat().st_mtime),
            )
        conn.commit()
        return {"materials": materials, "docs": docs}
    finally:
        conn.close()


def ensure_index(cfg: dict[str, Any]) -> dict[str, Any]:
    """索引为空或素材字幕更新时增量重建；返回统计。"""
    from .materials import list_materials, material_transcript_path

    conn = _connect()
    try:
        indexed = {row["material_id"]: row["transcript_mtime"] for row in conn.execute("SELECT material_id, transcript_mtime FROM rag_index")}
        current: dict[str, float] = {}
        for material in list_materials(cfg):
            tx = material_transcript_path(cfg, material)
            if tx is not None and tx.exists():
                current[str(material.get("id") or "")] = tx.stat().st_mtime
    finally:
        conn.close()
    if indexed == current:
        return {"materials": len(current), "docs": None, "rebuilt": False}
    return {**rebuild_index(cfg), "rebuilt": True}


def query(cfg: dict[str, Any], q: str, limit: int = 5) -> list[dict[str, Any]]:
    """FTS5 检索字幕句子，返回 [{text, source, materialId}]。"""
    tokens = _TOKEN_RE.findall(q or "")
    if not tokens:
        return []
    try:
        ensure_index(cfg)
    except Exception:  # noqa: BLE001
        pass
    match = " ".join(f'"{t}"' for t in tokens[:8])
    conn = _connect()
    try:
        try:
            rows = conn.execute(
                "SELECT text, source, material_id FROM rag_fts WHERE rag_fts MATCH ? LIMIT ?",
                (match, limit),
            ).fetchall()
        except sqlite3.OperationalError:
            like = f"%{tokens[0]}%"
            rows = conn.execute(
                "SELECT text, source, material_id FROM rag_fts WHERE text LIKE ? LIMIT ?",
                (like, limit),
            ).fetchall()
    finally:
        conn.close()
    return [{"text": row["text"], "source": row["source"], "materialId": row["material_id"]} for row in rows]
