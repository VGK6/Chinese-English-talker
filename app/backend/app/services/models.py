"""搜索/下载的内部数据结构（S2，Pydantic 版本）。"""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel


class SearchResult(BaseModel):
    title: str
    source: str
    page_url: str
    audio_url: str = ""
    description: str = ""
    format: str = ""
    duration_s: float = 0.0
    size: int = 0
    is_direct: bool = False
    category: str = ""


class DownloadTask(BaseModel):
    id: str
    title: str
    url: str
    save_path: str
    status: Literal["pending", "downloading", "paused", "done", "error", "cancelled"]
    progress: float = 0.0
    downloaded: int = 0
    total: int = 0
    error: str = ""
    material_id: Optional[str] = None
