"""下载 API：提交/轮询/暂停/恢复/取消/重试；完成后自动注册为素材（S2）。"""
from __future__ import annotations

from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services import materials as svc
from ..services.downloader import DownloadManager
from ..services.models import DownloadTask

router = APIRouter()

_manager: Optional[DownloadManager] = None


def _cfg() -> dict:
    return app_config.load_config()


def _register_downloaded(task: DownloadTask) -> None:
    """下载完成后复制进素材库并登记元数据（标题沿用搜索结果标题）。"""
    if not task.save_path or not Path(task.save_path).exists():
        return
    cfg = _cfg()
    try:
        data = Path(task.save_path).read_bytes()
        material = svc.import_audio(
            cfg,
            Path(task.save_path).name,
            data,
            title=task.title or Path(task.save_path).stem,
            source_tag="other",
        )
        task.material_id = material["id"]
    except Exception:  # noqa: BLE001
        pass


def _get_manager() -> DownloadManager:
    global _manager
    if _manager is None:
        _manager = DownloadManager(_cfg(), on_done=_register_downloaded)
    return _manager


class DownloadBody(BaseModel):
    url: str
    title: Optional[str] = None


@router.post("/download")
def submit_download(body: DownloadBody):
    if not (body.url or "").strip():
        raise HTTPException(status_code=400, detail="缺少下载链接")
    manager = _get_manager()
    save_dir = app_config.download_dir(_cfg())
    try:
        return manager.submit(body.url.strip(), body.title or body.url, save_dir)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/download/tasks")
def list_tasks():
    return _get_manager().list()


@router.post("/download/tasks/{task_id}/pause")
def pause_task(task_id: str):
    _get_manager().pause(task_id)
    return {"ok": True}


@router.post("/download/tasks/{task_id}/resume")
def resume_task(task_id: str):
    _get_manager().resume(task_id)
    return {"ok": True}


@router.post("/download/tasks/{task_id}/cancel")
def cancel_task(task_id: str):
    _get_manager().cancel(task_id)
    return {"ok": True}


@router.post("/download/tasks/{task_id}/retry")
def retry_task(task_id: str):
    task = _get_manager().get(task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="任务不存在")
    _get_manager().retry(task_id)
    return {"ok": True}
