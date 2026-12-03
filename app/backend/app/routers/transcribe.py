"""转写 API：异步任务 + 进度轮询 + 取消（S2）。"""
from __future__ import annotations

import threading
import time
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services import materials as svc
from ..services.transcriber import TranscribeCancelled, transcribe_file

router = APIRouter()

_tasks: dict[str, dict] = {}
_cancels: dict[str, threading.Event] = {}
# FIX-04：同素材运行中的任务复用（并发保护，避免重复线程竞写 transcript）
_active_by_material: dict[str, str] = {}
_lock = threading.Lock()

# S6.7（FIX-Q7）：任务表上限 200 + 终态任务保留 1 小时（超出淘汰最旧的终态任务，运行中不动）
_MAX_TASKS = 200
_TERMINAL_TTL_S = 3600.0
_TERMINAL_STATUSES = {"done", "error", "cancelled"}


def _prune_tasks(now: float | None = None) -> None:
    """限制内存中的转写任务数；调用方需持有 _lock。"""
    current = time.time() if now is None else now
    for task_id in list(_tasks.keys()):
        state = _tasks.get(task_id)
        if state is None:
            continue
        status = str(state.get("status") or "")
        created = float(state.get("createdAt") or current)
        if status in _TERMINAL_STATUSES and current - created > _TERMINAL_TTL_S:
            _tasks.pop(task_id, None)
            _cancels.pop(task_id, None)
            material_id = state.get("material_id")
            if material_id and _active_by_material.get(material_id) == task_id:
                _active_by_material.pop(material_id, None)
    if len(_tasks) <= _MAX_TASKS:
        return
    for task_id in list(_tasks.keys()):
        if len(_tasks) <= _MAX_TASKS:
            break
        state = _tasks.get(task_id)
        if state is not None and str(state.get("status") or "") in _TERMINAL_STATUSES:
            _tasks.pop(task_id, None)
            _cancels.pop(task_id, None)
            material_id = state.get("material_id")
            if material_id and _active_by_material.get(material_id) == task_id:
                _active_by_material.pop(material_id, None)


def _cfg() -> dict:
    return app_config.load_config()


class TranscribeBody(BaseModel):
    material_id: str
    model: Optional[str] = None


@router.post("/transcribe")
def start_transcribe(body: TranscribeBody):
    cfg = _cfg()
    material = svc.get_material(cfg, body.material_id)
    if material is None:
        raise HTTPException(status_code=404, detail="素材不存在")
    audio = svc.material_audio_path(cfg, material)
    if not audio.exists():
        raise HTTPException(status_code=404, detail="音频文件缺失")

    with _lock:
        _prune_tasks()
        active_id = _active_by_material.get(body.material_id)
        if active_id is not None:
            active = _tasks.get(active_id)
            if active is not None and active["status"] == "running":
                return {"taskId": active_id, "reused": True}

        task_id = uuid.uuid4().hex[:12]
        state = {
            "taskId": task_id,
            "status": "running",
            "progress": 0.0,
            "error": "",
            "material_id": body.material_id,
            "createdAt": time.time(),
        }
        cancel = threading.Event()
        _tasks[task_id] = state
        _cancels[task_id] = cancel
        _active_by_material[body.material_id] = task_id

    def _progress(value: float) -> None:
        state["progress"] = round(float(value), 4)

    def _worker() -> None:
        try:
            transcript = transcribe_file(
                cfg,
                svc.material_audio_path(cfg, material),
                model_name=body.model,
                progress_cb=_progress,
                cancel_event=cancel,
            )
            svc.save_transcript(cfg, body.material_id, transcript)
            state["status"] = "done"
            state["progress"] = 1.0
        except TranscribeCancelled:
            state["status"] = "cancelled"
        except Exception as exc:  # noqa: BLE001
            state["status"] = "error"
            state["error"] = str(exc)
        finally:
            with _lock:
                _cancels.pop(task_id, None)
                if _active_by_material.get(body.material_id) == task_id:
                    _active_by_material.pop(body.material_id, None)

    threading.Thread(target=_worker, daemon=True).start()
    return {"taskId": task_id}


@router.get("/transcribe/tasks/{task_id}")
def task_status(task_id: str):
    with _lock:
        state = _tasks.get(task_id)
    if state is None:
        raise HTTPException(status_code=404, detail="任务不存在")
    return state


@router.post("/transcribe/tasks/{task_id}/cancel")
def cancel_task(task_id: str):
    with _lock:
        cancel = _cancels.get(task_id)
    if cancel is not None:
        cancel.set()
    return {"ok": True}
