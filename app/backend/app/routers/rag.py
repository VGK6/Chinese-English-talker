"""RAG 检索 API（S3 · T3.6）：素材字幕 FTS5 检索与重建。

POST /api/rag/query  {q, limit?} → {hits:[{text, source, materialId}]}
POST /api/rag/rebuild            → {materials, docs}
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services import rag

router = APIRouter()


class RagBody(BaseModel):
    q: str
    limit: int = 5


@router.post("/rag/query")
def rag_query(body: RagBody):
    q = (body.q or "").strip()
    if not q:
        raise HTTPException(status_code=400, detail="q 不能为空")
    limit = max(1, min(20, int(body.limit or 5)))
    hits = rag.query(app_config.load_config(), q, limit)
    return {"hits": hits}


@router.post("/rag/rebuild")
def rag_rebuild():
    stats = rag.rebuild_index(app_config.load_config())
    return stats
