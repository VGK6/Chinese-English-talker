"""下载管理器：流式下载、进度、暂停/取消/重试、去重、安全校验（迁移自 out-resources/English，去 Qt）。

任务注册表在内存中（服务重启后任务丢失，文件已落盘不受影响）；前端轮询进度。
"""
from __future__ import annotations

import ipaddress
import re
import socket
import threading
import time
import uuid
from pathlib import Path
from typing import Callable, Optional
from urllib.parse import urlparse

import requests

from .models import DownloadTask

_AUDIO_EXTS = (".mp3", ".ogg", ".oga", ".flac", ".m4a", ".wav", ".aac", ".opus", ".wma")

# S6.7（FIX-Q7）：任务表上限（超出淘汰最旧的终态任务）与终态集合
_MAX_TASKS = 200
_TERMINAL_STATUSES = {"done", "error", "cancelled"}


def safe_filename(name: str, max_len: int = 60) -> str:
    base = re.sub(r"[^\w一-鿿-]+", "_", (name or "")).strip("_")
    return (base or "audio")[:max_len]


def is_safe_url(url: str) -> bool:
    """仅允许 http/https，拒绝 file、localhost、内网/保留 IP（含 DNS 二次校验）。"""
    try:
        parsed = urlparse(url)
    except ValueError:
        return False
    if parsed.scheme.lower() not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    if not host or host == "0.0.0.0" or host == "localhost" or host.endswith(".localhost"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        return not (ip.is_private or ip.is_loopback or ip.is_link_local
                    or ip.is_reserved or ip.is_multicast or ip.is_unspecified)
    except ValueError:
        try:
            for info in socket.getaddrinfo(host, None):
                ip = ipaddress.ip_address(info[4][0])
                if ip.is_private or ip.is_loopback or ip.is_link_local:
                    return False
        except Exception:  # noqa: BLE001
            pass
        return True


class DownloadManager:
    """线程任务注册表：submit → 后台下载 → 轮询状态 → 完成后回调 on_done。

    S6.7（FIX-Q7）：任务表有上限（默认 200），超出时按插入顺序淘汰已终态任务（运行中任务保留），
    避免长期运行/反复下载导致内存无界增长。
    """

    def __init__(self, cfg: dict, on_done: Optional[Callable[[DownloadTask], None]] = None):
        self.cfg = cfg
        self.on_done = on_done
        self._tasks: dict[str, DownloadTask] = {}
        self._controls: dict[str, tuple[threading.Event, threading.Event]] = {}
        self._lock = threading.Lock()
        self._reserved: set[str] = set()

    def _prune(self) -> None:
        """保持任务表不超过 _MAX_TASKS：只淘汰终态任务，不动运行中/暂停中的任务。"""
        if len(self._tasks) <= _MAX_TASKS:
            return
        for task_id in list(self._tasks.keys()):
            if len(self._tasks) <= _MAX_TASKS:
                break
            task = self._tasks.get(task_id)
            if task is not None and task.status in _TERMINAL_STATUSES:
                self._tasks.pop(task_id, None)
                self._controls.pop(task_id, None)
                self._reserved.discard(task.save_path)

    def list(self) -> list[DownloadTask]:
        with self._lock:
            self._prune()
            return list(self._tasks.values())

    def get(self, task_id: str) -> DownloadTask | None:
        return self._tasks.get(task_id)

    def submit(self, url: str, title: str, save_dir: Path) -> DownloadTask:
        if not is_safe_url(url):
            raise ValueError(f"链接未通过安全校验：{url}")
        save_dir.mkdir(parents=True, exist_ok=True)
        base = safe_filename(title)
        ext = Path(urlparse(url).path).suffix.lower()
        if ext not in _AUDIO_EXTS:
            ext = ".mp3"
        path = save_dir / f"{base}{ext}"
        i = 1
        while path.exists() or str(path) in self._reserved:
            path = save_dir / f"{base}_{i}{ext}"
            i += 1
        self._reserved.add(str(path))
        task = DownloadTask(
            id=uuid.uuid4().hex, title=title, url=url,
            save_path=str(path), status="pending", progress=0.0,
        )
        with self._lock:
            self._prune()
            self._tasks[task.id] = task
        self._start(task)
        return task

    def _start(self, task: DownloadTask) -> None:
        pause = threading.Event()
        pause.set()
        cancel = threading.Event()
        self._controls[task.id] = (pause, cancel)
        thread = threading.Thread(target=self._worker, args=(task, pause, cancel), daemon=True)
        thread.start()

    def pause(self, task_id: str) -> None:
        ctrl = self._controls.get(task_id)
        if ctrl:
            ctrl[0].clear()
            task = self._tasks.get(task_id)
            if task and task.status == "downloading":
                task.status = "paused"

    def resume(self, task_id: str) -> None:
        ctrl = self._controls.get(task_id)
        if ctrl:
            ctrl[0].set()
            task = self._tasks.get(task_id)
            if task and task.status == "paused":
                task.status = "downloading"

    def cancel(self, task_id: str) -> None:
        ctrl = self._controls.get(task_id)
        if ctrl:
            ctrl[1].set()
            ctrl[0].set()

    def retry(self, task_id: str) -> None:
        task = self._tasks.get(task_id)
        if not task or task.status not in ("error", "cancelled"):
            return
        task.status = "pending"
        task.progress = 0.0
        task.downloaded = 0
        task.total = 0
        task.error = ""
        self._start(task)

    def _worker(self, task: DownloadTask, pause: threading.Event, cancel: threading.Event) -> None:
        session = requests.Session()
        session.headers["User-Agent"] = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
        tmp = task.save_path + ".part"
        try:
            task.status = "downloading"
            last_err: Exception | None = None
            for _attempt in (1, 2):
                if cancel.is_set():
                    break
                pause.wait()
                try:
                    with session.get(task.url, stream=True, timeout=(10, 30)) as resp:
                        resp.raise_for_status()
                        task.total = int(resp.headers.get("Content-Length") or 0)
                        task.downloaded = 0
                        task.progress = 0.0
                        with open(tmp, "wb") as fh:
                            for chunk in resp.iter_content(65536):
                                if cancel.is_set():
                                    break
                                pause.wait()
                                fh.write(chunk)
                                task.downloaded += len(chunk)
                                if task.total:
                                    task.progress = min(1.0, task.downloaded / task.total)
                        if cancel.is_set():
                            break
                        Path(tmp).replace(task.save_path)
                        task.status = "done"
                        task.progress = 1.0
                        self._finish(task)
                        return
                except requests.RequestException as exc:
                    last_err = exc
            if cancel.is_set():
                task.status = "cancelled"
            else:
                task.status = "error"
                task.error = str(last_err or "下载失败")
        except Exception as exc:  # noqa: BLE001
            task.status = "error"
            task.error = str(exc)
        finally:
            try:
                Path(tmp).unlink(missing_ok=True)
            except OSError:
                pass
            self._controls.pop(task.id, None)
            if task.status == "done" and self.on_done is not None:
                try:
                    self.on_done(task)
                except Exception:  # noqa: BLE001
                    pass

    def _finish(self, task: DownloadTask) -> None:
        time.sleep(0)  # 保证 finally 中 on_done 在状态写入后执行
