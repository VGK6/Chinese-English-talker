"""TTS 路由（S4 · T4.1）：edge-tts 合成 mp3 + 音色列表。

POST /api/tts        {text, voice?, rate?} → audio/mpeg（失败 502 中文 detail）
GET  /api/tts/voices?lang=en-US|zh-CN → 音色列表（静态，不联网）
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel

from .. import config as app_config
from ..services import tts

router = APIRouter()


class TtsBody(BaseModel):
    text: str
    voice: str | None = None
    rate: float | None = None


@router.post("/tts")
def synthesize(body: TtsBody):
    cfg = app_config.load_config()
    default_cfg = cfg.get("tts") or {}
    voice = body.voice or str(default_cfg.get("voice") or "") or None
    rate = body.rate if body.rate is not None else float(default_cfg.get("rate") or 1.0)
    try:
        audio = tts.synthesize(body.text, voice=voice, rate=rate)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except tts.TtsError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    if not audio:
        raise HTTPException(status_code=502, detail="语音合成失败：未返回音频数据")
    return Response(content=audio, media_type="audio/mpeg", headers={"Cache-Control": "no-store"})


@router.get("/tts/voices")
def voices(lang: str = Query(default="en-US")):
    return tts.list_voices(lang)


class TtsSettingsBody(BaseModel):
    voice: str | None = None
    rate: float | None = None


@router.get("/settings/tts")
def get_tts_settings():
    cfg = app_config.load_config()
    current = cfg.get("tts") or {}
    voice = str(current.get("voice") or "") or tts.DEFAULT_VOICE
    rate = float(current.get("rate") or 1.0)
    return {"voice": voice, "rate": rate, "default_voice": tts.DEFAULT_VOICE}


@router.post("/settings/tts")
def save_tts_settings(body: TtsSettingsBody):
    cfg = app_config.load_config()
    current = dict(cfg.get("tts") or {})
    if body.voice is not None:
        name = str(body.voice).strip()
        if name and name not in tts.VOICE_TABLE:
            raise HTTPException(status_code=400, detail=f"未知音色：{name}")
        current["voice"] = name or tts.DEFAULT_VOICE
    if body.rate is not None:
        try:
            rate = float(body.rate)
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail="语速需为数字（0.5~2.0）") from exc
        if not 0.5 <= rate <= 2.0:
            raise HTTPException(status_code=400, detail="语速需在 0.5~2.0 之间（1.0 为原速）")
        current["rate"] = round(rate, 2)
    current.setdefault("engine", "edge-tts")
    cfg["tts"] = current
    app_config.save_config(cfg)
    return {"ok": True, **get_tts_settings()}
