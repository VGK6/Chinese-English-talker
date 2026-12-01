"""TTS 服务层（S4）：edge-tts 在线合成 mp3（PC 语音播报）。

- 音色静态表（edge-tts 无离线枚举 API）：en-US / zh-CN 常用音色；
- rate 浮点倍速（1.0=原速）→ edge-tts 百分比字符串；
- 失败抛 TtsError（路由转 502），前端静默降级。
"""
from __future__ import annotations

import asyncio
import re
from typing import Any

MAX_TEXT_LEN = 2000

DEFAULT_VOICE = "en-US-AriaNeural"

# 常用音色（name → 展示名）；lang 为语言前缀过滤
VOICE_TABLE: dict[str, dict[str, str]] = {
    "en-US-AriaNeural": {"label": "Aria（女声·美式·默认）", "lang": "en-US"},
    "en-US-JennyNeural": {"label": "Jenny（女声·美式）", "lang": "en-US"},
    "en-US-GuyNeural": {"label": "Guy（男声·美式）", "lang": "en-US"},
    "en-US-DavisNeural": {"label": "Davis（男声·美式）", "lang": "en-US"},
    "en-US-AndrewNeural": {"label": "Andrew（男声·美式）", "lang": "en-US"},
    "zh-CN-XiaoxiaoNeural": {"label": "晓晓（女声·中文）", "lang": "zh-CN"},
    "zh-CN-YunxiNeural": {"label": "云希（男声·中文）", "lang": "zh-CN"},
    "zh-CN-YunyangNeural": {"label": "云扬（男声·中文）", "lang": "zh-CN"},
}


class TtsError(RuntimeError):
    """TTS 合成失败。"""


def _edge_rate(rate: float) -> str:
    """浮点倍速 → edge-tts 百分比：1.0→+0%，1.2→+20%，0.8→-20%。"""
    pct = int(round((float(rate) - 1.0) * 100))
    pct = max(-50, min(50, pct))
    return f"{pct:+d}%"


def list_voices(lang: str = "en-US") -> dict[str, Any]:
    """音色列表：按语言前缀过滤；未知/空 lang 返回全部（S4-01 与 docstring 一致）。"""
    wanted = (lang or "").strip().lower()
    known = any(info["lang"].lower() == wanted for info in VOICE_TABLE.values())
    items = [
        {"name": name, "label": info["label"], "default": name == DEFAULT_VOICE}
        for name, info in VOICE_TABLE.items()
        if not wanted or not known or info["lang"].lower() == wanted
    ]
    return {"voices": items, "default": DEFAULT_VOICE}


def _normalize_voice(voice: str | None) -> str:
    name = str(voice or "").strip()
    return name if name in VOICE_TABLE else DEFAULT_VOICE


def _clean_text(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", str(text or "")).strip()
    return cleaned[:MAX_TEXT_LEN]


async def _synth_async(text: str, voice: str, rate: float) -> bytes:
    import edge_tts  # 延迟导入：未安装/不可用时抛 TtsError

    communicate = edge_tts.Communicate(text, voice, rate=_edge_rate(rate))
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.append(chunk["data"])
    return b"".join(chunks)


def synthesize(text: str, voice: str | None = None, rate: float = 1.0) -> bytes:
    """合成 mp3 字节；空文本 ValueError，失败 TtsError。"""
    cleaned = _clean_text(text)
    if not cleaned:
        raise ValueError("文本为空，无法合成语音")
    if not isinstance(rate, (int, float)) or not 0.5 <= float(rate) <= 2.0:
        raise ValueError("语速需在 0.5~2.0 之间（1.0 为原速）")
    try:
        return asyncio.run(_synth_async(cleaned, _normalize_voice(voice), float(rate)))
    except TtsError:
        raise
    except Exception as exc:  # noqa: BLE001
        raise TtsError(f"语音合成失败（edge-tts 需联网）：{exc}") from exc


def is_available() -> bool:
    """edge-tts 是否可导入（供前端判断 🔊 可用性）。"""
    try:
        import edge_tts  # noqa: F401

        return True
    except Exception:  # noqa: BLE001
        return False
