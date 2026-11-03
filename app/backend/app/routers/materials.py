"""素材库 API：导入/列表/编辑/删除/导出/素材包导入/音频与转写读取。"""
from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

from .. import config as app_config
from ..services import materials as svc

router = APIRouter()


def _cfg() -> dict:
    return app_config.load_config()


class MaterialPatch(BaseModel):
    title: Optional[str] = None
    source_tag: Optional[str] = None
    tags: Optional[list[str]] = None


def _get_or_404(cfg: dict, material_id: str) -> dict:
    material = svc.get_material(cfg, material_id)
    if material is None:
        raise HTTPException(status_code=404, detail="素材不存在")
    return material


@router.get("/materials")
def list_materials():
    return svc.list_materials(_cfg())


@router.post("/materials")
async def import_material(
    file: UploadFile = File(...),
    title: Optional[str] = Form(None),
    source_tag: str = Form("other"),
    tags: str = Form(""),
):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="空文件")
    if len(data) > 100 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="文件过大（限 100MB）")
    tag_list = [t.strip() for t in tags.split(",") if t.strip()]
    try:
        return svc.import_audio(_cfg(), file.filename or "audio.mp3", data, title, source_tag, tag_list)
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"导入失败：{exc}") from exc


@router.post("/materials/import-package")
async def import_package(file: UploadFile = File(...)):
    data = await file.read()
    try:
        return svc.import_zip(_cfg(), data)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"导入素材包失败：{exc}") from exc


@router.get("/materials/export")
def export_materials(ids: Optional[str] = None):
    id_list = [x.strip() for x in (ids or "").split(",") if x.strip()] or None
    data = svc.export_zip(_cfg(), id_list)
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="material-package.zip"'},
    )


@router.get("/materials/{material_id}")
def get_material(material_id: str):
    return _get_or_404(_cfg(), material_id)


@router.patch("/materials/{material_id}")
def patch_material(material_id: str, body: MaterialPatch):
    cfg = _cfg()
    _get_or_404(cfg, material_id)
    try:
        return svc.update_material(cfg, material_id, body.title, body.source_tag, body.tags)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.delete("/materials/{material_id}")
def delete_material(material_id: str):
    cfg = _cfg()
    _get_or_404(cfg, material_id)
    svc.delete_material(cfg, material_id)
    return {"ok": True}


@router.get("/materials/{material_id}/audio")
def material_audio(material_id: str):
    cfg = _cfg()
    material = _get_or_404(cfg, material_id)
    path = svc.material_audio_path(cfg, material)
    if not path.exists():
        raise HTTPException(status_code=404, detail="音频文件缺失")
    media_type = mimetypes.guess_type(str(path))[0] or "audio/mpeg"
    return FileResponse(path, media_type=media_type, filename=path.name)


@router.get("/materials/{material_id}/transcript")
def material_transcript(material_id: str):
    cfg = _cfg()
    _get_or_404(cfg, material_id)
    transcript = svc.load_transcript(cfg, material_id)
    if transcript is None:
        raise HTTPException(status_code=404, detail="该素材尚未转写")
    return transcript


@router.post("/materials/{material_id}/export")
def export_single(material_id: str):
    cfg = _cfg()
    _get_or_404(cfg, material_id)
    data = svc.export_zip(cfg, [material_id])
    return Response(
        content=data,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="material-package.zip"'},
    )
