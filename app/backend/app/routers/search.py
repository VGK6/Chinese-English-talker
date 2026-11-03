"""搜索 API：多源搜索（CET通 / Internet Archive / DuckDuckGo / SearXNG，S2）。"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services.search import search_all

router = APIRouter()


def _cfg() -> dict:
    return app_config.load_config()


class SearchBody(BaseModel):
    q: str
    providers: Optional[list[str]] = None


@router.post("/search")
def search(body: SearchBody):
    query = (body.q or "").strip()
    if not query:
        raise HTTPException(status_code=400, detail="请输入搜索关键词")
    try:
        results, errors = search_all(query, _cfg(), body.providers)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"results": [r.model_dump() for r in results], "errors": errors}
