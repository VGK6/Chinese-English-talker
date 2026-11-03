"""片段库 API（S2）。"""
from __future__ import annotations

import mimetypes

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from .. import config as app_config
from ..services import materials as svc

router = APIRouter()


def _cfg() -> dict:
    return app_config.load_config()


@router.get("/clips")
def list_clips():
    return svc.list_clips(_cfg())


@router.get("/clips/{clip_id}/audio")
def clip_audio(clip_id: str):
    cfg = _cfg()
    clip = svc.get_clip(cfg, clip_id)
    if clip is None:
        raise HTTPException(status_code=404, detail="片段不存在")
    path = svc.clip_audio_path(cfg, clip)
    if not path.exists():
        raise HTTPException(status_code=404, detail="片段音频缺失")
    media_type = mimetypes.guess_type(str(path))[0] or "audio/mpeg"
    return FileResponse(path, media_type=media_type, filename=path.name)


@router.delete("/clips/{clip_id}")
def delete_clip(clip_id: str):
    cfg = _cfg()
    if svc.get_clip(cfg, clip_id) is None:
        raise HTTPException(status_code=404, detail="片段不存在")
    svc.delete_clip(cfg, clip_id)
    return {"ok": True}
