"""模型资源管理 API（S3 · T3.10~T3.12）：设置→模型 读写、探测、启动/停止 llama.cpp、Ollama 检测。

GET  /api/settings/resources        读取 resources.*（api_key 掩码）与运行时状态
POST /api/settings/resources        保存 resources.*（掩码值保留原 key）
POST /api/models/probe              {kind: llama_exe|gguf|asr_dir, path?} 自动探测/扫描
GET  /api/models/llama/status        llama-server 运行状态
POST /api/models/llama/start        启动 llama-server（隐藏窗口）
POST /api/models/llama/stop         停止 llama-server
GET  /api/models/ollama?base_url=   检测 Ollama（/api/tags 拉模型列表）
POST /api/models/open_folder        {path} 打开文件夹（Windows）
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

import urllib.error
import urllib.request

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from .. import config as app_config
from ..security import lan_mode, path_allowed
from ..services import llama_server

router = APIRouter()

MASK = "••••••••"


def _masked_resources(cfg: dict[str, Any]) -> dict[str, Any]:
    res = dict(app_config.resources(cfg))
    cloud = dict(res.get("cloud") or {})
    key = str(cloud.get("api_key") or "")
    cloud["api_key"] = MASK if key else ""
    res["cloud"] = cloud
    return res


def _asr_ready(cfg: dict[str, Any]) -> bool:
    """ASR 可用性：resources.asr_model_dir 存在，或旧版 asr.models 默认模型目录存在。"""
    res = app_config.resources(cfg)
    asr_dir = str(res.get("asr_model_dir") or "").strip()
    if asr_dir and Path(asr_dir).exists():
        return True
    asr = cfg.get("asr") or {}
    models = asr.get("models") or {}
    default = str(res.get("asr_model") or asr.get("default_model") or "small")
    legacy = str(models.get(default) or "").strip()
    return bool(legacy) and Path(legacy).exists()


def _status_view(cfg: dict[str, Any]) -> dict[str, Any]:
    from ..services import llm, tts

    return {
        "resources": _masked_resources(cfg),
        "llm_configured": llm.is_configured(cfg),
        "llama": llama_server.status(cfg),
        "asr_ready": _asr_ready(cfg),
        "tts_ready": tts.is_available(),
    }


@router.get("/settings/resources")
def get_resources():
    cfg = app_config.load_config()
    return _status_view(cfg)


class ResourcesBody(BaseModel):
    resources: dict[str, Any] = {}


def _clean_resources(incoming: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    from ..config import DEFAULT_CONFIG, LLM_SOURCES

    defaults = DEFAULT_CONFIG["resources"]
    out: dict[str, Any] = {**{k: defaults.get(k) for k in defaults}, **{k: v for k, v in current.items() if k in defaults}}
    cloud = dict(out.get("cloud") or {})
    cloud_in = incoming.get("cloud") if isinstance(incoming.get("cloud"), dict) else {}
    # S6.6（SEC-04）：改服务地址时必须重新输入 API Key（否则可把已存 key 转发到任意地址）
    if isinstance(cloud_in.get("api_key"), str) and cloud_in.get("api_key", "").strip() == MASK:
        old_base = str(cloud.get("base_url") or "").strip()
        new_base = cloud_in.get("base_url") if isinstance(cloud_in.get("base_url"), str) else None
        if new_base is not None and new_base.strip() and new_base.strip() != old_base:
            raise HTTPException(
                status_code=400,
                detail="修改服务地址需重新输入 API Key（防止已保存的密钥被转发到新地址）",
            )
    for key in ("base_url", "api_key", "model"):
        if key in cloud_in and isinstance(cloud_in[key], str):
            value = cloud_in[key].strip()
            if key == "api_key" and value == MASK:
                continue  # 掩码值 → 保留原 key
            cloud[key] = value
    out["cloud"] = cloud
    source = str(incoming.get("llm_source") or out.get("llm_source") or "cloud")
    out["llm_source"] = source if source in LLM_SOURCES else "cloud"
    for key in ("llama_cpp_path", "llm_model_dir", "llm_model", "ollama_base_url", "ollama_model", "asr_model_dir"):
        if key in incoming and isinstance(incoming[key], str):
            out[key] = incoming[key].strip()
    if "llama_server_port" in incoming:
        try:
            port = int(incoming["llama_server_port"])
            if 1 <= port <= 65535:
                out["llama_server_port"] = port
        except (TypeError, ValueError):
            pass
    asr_model = str(incoming.get("asr_model") or out.get("asr_model") or "small")
    out["asr_model"] = asr_model if asr_model in ("small", "medium") else "small"
    return out


@router.post("/settings/resources")
def save_resources(body: ResourcesBody):
    cfg = app_config.load_config()
    cleaned = _clean_resources(body.resources or {}, app_config.resources(cfg))
    cfg["resources"] = cleaned
    app_config.save_config(cfg)
    return {"ok": True, **_status_view(app_config.load_config())}


class ProbeBody(BaseModel):
    kind: str
    path: str | None = None


@router.post("/models/probe")
def probe(body: ProbeBody):
    cfg = app_config.load_config()
    res = app_config.resources(cfg)
    if body.kind == "llama_exe":
        paths = llama_server.auto_detect_llama_server()
        return {"kind": body.kind, "paths": paths, "found": bool(paths)}
    if body.kind == "gguf":
        target = Path(str(body.path or res.get("llm_model_dir") or ""))
        if not target.is_dir():
            raise HTTPException(status_code=400, detail=f"模型目录不存在：{target}")
        if lan_mode(cfg) and not path_allowed(cfg, target):
            raise HTTPException(status_code=400, detail="局域网(lan)模式：仅允许扫描模型目录等受限路径")
        items = []
        for p in sorted(target.glob("*.gguf")):
            try:
                items.append({"name": p.name, "path": str(p), "size": p.stat().st_size})
            except OSError:
                continue
        return {"kind": body.kind, "dir": str(target), "models": items}
    if body.kind == "asr_dir":
        target = Path(str(body.path or res.get("asr_model_dir") or ""))
        if not target.is_dir():
            raise HTTPException(status_code=400, detail=f"ASR 目录不存在：{target}")
        if lan_mode(cfg) and not path_allowed(cfg, target):
            raise HTTPException(status_code=400, detail="局域网(lan)模式：仅允许扫描 ASR 目录等受限路径")
        found = []
        if (target / "model.bin").exists():
            found.append({"name": target.name, "path": str(target)})
        for child in sorted(target.iterdir()) if target.is_dir() else []:
            if child.is_dir() and (child / "model.bin").exists():
                found.append({"name": child.name, "path": str(child)})
        return {"kind": body.kind, "dir": str(target), "models": found}
    raise HTTPException(status_code=400, detail=f"未知探测类型：{body.kind}")


@router.get("/models/llama/status")
def llama_status():
    return llama_server.status(app_config.load_config())


@router.post("/models/llama/start")
def llama_start():
    cfg = app_config.load_config()
    try:
        return llama_server.start(cfg)
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/models/llama/stop")
def llama_stop():
    return llama_server.stop(app_config.load_config())


@router.get("/models/ollama")
def ollama_tags(base_url: str | None = Query(default=None)):
    cfg = app_config.load_config()
    base = (base_url or str(app_config.resources(cfg).get("ollama_base_url") or "http://127.0.0.1:11434")).rstrip("/")
    try:
        with urllib.request.urlopen(f"{base}/api/tags", timeout=5) as resp:  # noqa: S310
            data = json.loads(resp.read().decode("utf-8", "replace"))
    except (urllib.error.URLError, OSError, json.JSONDecodeError, TimeoutError) as exc:
        return {"ok": False, "base_url": base, "models": [], "error": f"Ollama 未运行或不可达（请先 ollama serve）：{exc}"}
    models = [str(m.get("name")) for m in (data.get("models") or []) if isinstance(m, dict) and m.get("name")]
    return {"ok": True, "base_url": base, "models": models}


class OpenFolderBody(BaseModel):
    path: str


@router.post("/models/open_folder")
def open_folder(body: OpenFolderBody):
    path = Path(body.path)
    if not path.exists():
        raise HTTPException(status_code=400, detail=f"目录不存在：{path}")
    if not path.is_dir():
        raise HTTPException(status_code=400, detail=f"不是目录：{path}")
    # S6.6（SEC-03）：lan 模式只允许打开素材库/模型/程序等受限目录
    cfg = app_config.load_config()
    if lan_mode(cfg) and not path_allowed(cfg, path):
        raise HTTPException(status_code=400, detail="局域网(lan)模式：仅允许打开素材库/模型等受限目录")
    if sys.platform == "win32":
        try:
            os.startfile(str(path))  # type: ignore[attr-defined]
        except OSError as exc:
            raise HTTPException(status_code=500, detail=f"打开目录失败：{exc}") from exc
        return {"ok": True}
    raise HTTPException(status_code=400, detail="仅 Windows 支持打开文件夹")
