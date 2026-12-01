"""ASR 路由（S4 · T4.2）：短语音上传 → faster-whisper 转写 → {text}。

- 接受 webm/wav/ogg/mp4（浏览器 MediaRecorder 默认 webm/opus），PyAV 直接解码；
- 解码失败时用 imageio-ffmpeg 转 16k 单声道 wav 重试一次（无 out-resources 依赖）；
- 短音频固定 CPU int8（8GB 显存安全），全局互斥串行（transcriber.transcribe_short）。
"""
from __future__ import annotations

import shutil
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter, HTTPException, UploadFile

from .. import config as app_config
from ..services.transcriber import transcribe_short

router = APIRouter()

MAX_BYTES = 25 * 1024 * 1024
ALLOWED_SUFFIXES = {".webm", ".wav", ".ogg", ".oga", ".mp3", ".m4a", ".mp4", ".aac", ".flac"}


def _suffix_for(filename: str | None) -> str:
    suffix = Path(str(filename or "")).suffix.lower()
    return suffix if suffix in ALLOWED_SUFFIXES else ".webm"


def _asr_model_name(cfg: dict) -> str | None:
    """优先 resources.asr_model（S3 模型分区），回落 asr.default_model。"""
    chosen = str((cfg.get("resources") or {}).get("asr_model") or "").strip()
    return chosen or None


def _to_wav(src: Path, dst: Path) -> bool:
    """ffmpeg（imageio-ffmpeg 内置二进制，venv 内）转 16kHz 单声道 wav。"""
    try:
        import imageio_ffmpeg

        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        subprocess.run(
            [ffmpeg, "-y", "-i", str(src), "-ar", "16000", "-ac", "1", str(dst)],
            capture_output=True,
            timeout=60,
            check=False,
        )
        return dst.exists() and dst.stat().st_size > 0
    except Exception:  # noqa: BLE001
        return False


@router.post("/asr")
def transcribe_audio(audio_file: UploadFile):
    cfg = app_config.load_config()
    suffix = _suffix_for(audio_file.filename)
    raw = audio_file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="音频为空，请重新录音")
    if len(raw) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="音频过大（限制 25MB），请缩短录音")

    tmpdir = Path(tempfile.mkdtemp(prefix="asr-"))
    src = tmpdir / f"input{suffix}"
    wav = tmpdir / "input.wav"
    try:
        src.write_bytes(raw)
        try:
            text = transcribe_short(cfg, src, model_name=_asr_model_name(cfg))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception:  # noqa: BLE001
            if not _to_wav(src, wav):
                raise HTTPException(status_code=400, detail="音频解码失败，请重新录音（支持 webm/wav）")
            try:
                text = transcribe_short(cfg, wav, model_name=_asr_model_name(cfg))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
        if not text:
            raise HTTPException(status_code=422, detail="未识别到语音，请靠近麦克风重试")
        return {"text": text}
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
