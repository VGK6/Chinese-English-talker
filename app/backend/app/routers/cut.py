"""切割 API：从素材生成片段（S2）。"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services import materials as svc

router = APIRouter()


def _cfg() -> dict:
    return app_config.load_config()


class CutBody(BaseModel):
    material_id: str
    start_ms: int
    end_ms: int
    name: Optional[str] = None
    tags: Optional[list[str]] = None


@router.post("/cut")
def cut(body: CutBody):
    if body.end_ms <= body.start_ms:
        raise HTTPException(status_code=400, detail="结束时间必须大于开始时间")
    cfg = _cfg()
    if svc.get_material(cfg, body.material_id) is None:
        raise HTTPException(status_code=404, detail="素材不存在")
    try:
        return svc.create_clip(cfg, body.material_id, body.start_ms, body.end_ms, body.name, body.tags)
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
