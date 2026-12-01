"""faster-whisper 转写：词级毫秒时间戳 Transcript；GPU 不可用自动回退 CPU（S2）。

- 模型目录来自 config.asr.models（用户既有资源，不复制入库）；
- device=auto：检测到 GPU 时尝试 CUDA，失败（如缺 cublas64_12/cuDNN）记录并回退 CPU；
- 进度回调 + 取消事件（线程安全）。
"""
from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Callable, Optional

from ..schema import Line, Word
from .sections import merge_word_fragments

_MODELS: dict[tuple, object] = {}
_MODEL_LOCK = threading.Lock()
_CUDA_FAIL: dict[str, str] = {}
_AV_PATCHED = False


class TranscribeCancelled(Exception):
    """转写被取消。"""


def _patch_av() -> None:
    """兼容修复：新版 PyAV 移除了 av.open 的 metadata_errors/timeout 参数。"""
    global _AV_PATCHED
    if _AV_PATCHED:
        return
    try:
        import av

        _orig_open = av.open

        def _open(*args, **kwargs):
            kwargs.pop("metadata_errors", None)
            kwargs.pop("timeout", None)
            return _orig_open(*args, **kwargs)

        av.open = _open
        _AV_PATCHED = True
    except Exception:  # noqa: BLE001
        pass


def _model_path(cfg: dict, model_name: str) -> str:
    """ASR 模型目录（S3 T3.12）：resources.asr_model_dir/asr_model 优先，回落旧 asr.models。

    S3.5（FIX-G9）：配置的资源目录无效（不存在/缺少 model.bin）→ 中文报错，避免把无效路径丢给
    faster-whisper 后在任务里出现英文 "Invalid model size"。
    """
    res = cfg.get("resources") or {}
    base = str(res.get("asr_model_dir") or "").strip()
    chosen = str(res.get("asr_model") or "").strip() or model_name
    if base:
        root = Path(base)
        if not root.is_dir():
            raise ValueError(f"ASR 模型目录无效（不存在）：{root}（请在 设置→模型 重新选择或扫描）")
        if (root / "model.bin").exists():
            return str(root)  # 目录本身即模型目录
        for candidate in (root / f"faster-whisper-{chosen}", root / chosen):
            if (candidate / "model.bin").exists():
                return str(candidate)
        raise ValueError(
            f"ASR 模型目录无效（缺少 model.bin）：{root}"
            "（应直接指向含 model.bin 的目录，或包含 faster-whisper-small/medium 子目录）"
        )
    asr = cfg.get("asr", {}) or {}
    models = asr.get("models", {}) or {}
    value = str(models.get(chosen) or models.get(model_name) or "").strip()
    return value or chosen  # 未配置本地目录时允许传 HuggingFace 模型名


def _is_cuda_error(message: str) -> bool:
    low = message.lower()
    return any(k in low for k in ("cublas", "cudnn", "cuda", "gpu", "not found or cannot be loaded"))


def _resolve_device(cfg: dict) -> tuple[str, str]:
    asr = cfg.get("asr", {}) or {}
    device = str(asr.get("device") or "auto").lower()
    compute_type = str(asr.get("compute_type") or "auto").lower()
    if device in ("cuda", "auto") and "cuda" not in _CUDA_FAIL:
        try:
            import ctranslate2

            if ctranslate2.get_cuda_device_count() > 0:
                return "cuda", ("float16" if compute_type == "auto" else compute_type)
        except Exception:  # noqa: BLE001
            pass
    return "cpu", ("int8" if compute_type == "auto" else compute_type)


def _load_model(cfg: dict, model_name: str):
    device, compute_type = _resolve_device(cfg)
    key = (model_name, device, compute_type, _model_path(cfg, model_name))
    with _MODEL_LOCK:
        cached = _MODELS.get(key)
    if cached is not None:
        return cached

    os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
    from faster_whisper import WhisperModel

    model = WhisperModel(_model_path(cfg, model_name), device=device, compute_type=compute_type)
    with _MODEL_LOCK:
        _MODELS[key] = model
    return model


def transcribe_file(
    cfg: dict,
    path: str | Path,
    model_name: Optional[str] = None,
    progress_cb: Optional[Callable[[float], None]] = None,
    cancel_event: Optional[threading.Event] = None,
):
    """转写音频为 Transcript（词级毫秒时间戳）；CUDA 失败时自动回退 CPU。"""
    asr = cfg.get("asr", {}) or {}
    model_name = model_name or str(asr.get("default_model") or "small")
    _patch_av()
    try:
        return _transcribe_once(cfg, path, model_name, progress_cb, cancel_event)
    except RuntimeError as exc:
        message = str(exc)
        if _is_cuda_error(message) and "cuda" not in _CUDA_FAIL:
            _CUDA_FAIL["cuda"] = message
            return _transcribe_once(cfg, path, model_name, progress_cb, cancel_event)
        raise


_ASR_LOCK = threading.Lock()


def _load_short_model(cfg: dict, model_name: str):
    """S4 短语音模型：CPU int8（不占显存，与 llama.cpp 无 GPU 冲突）。"""
    key = ("short", model_name, "cpu", "int8", _model_path(cfg, model_name))
    with _MODEL_LOCK:
        cached = _MODELS.get(key)
    if cached is not None:
        return cached

    os.environ.setdefault("KMP_DUPLICATE_LIB_OK", "TRUE")
    from faster_whisper import WhisperModel

    model = WhisperModel(_model_path(cfg, model_name), device="cpu", compute_type="int8")
    with _MODEL_LOCK:
        _MODELS[key] = model
    return model


def transcribe_short(cfg: dict, path: str | Path, model_name: Optional[str] = None) -> str:
    """短语音转写（S4 /api/asr）：返回纯文本；CPU int8 + 全局互斥（串行、不占显存）。"""
    asr = cfg.get("asr", {}) or {}
    model_name = model_name or str(asr.get("default_model") or "small")
    _patch_av()
    with _ASR_LOCK:
        model = _load_short_model(cfg, model_name)
        segments, _info = model.transcribe(
            str(path),
            language=str(asr.get("language") or "en"),
            vad_filter=True,
        )
        return " ".join((seg.text or "").strip() for seg in segments).strip()


def _transcribe_once(cfg, path, model_name, progress_cb, cancel_event):
    asr = cfg.get("asr", {}) or {}
    model = _load_model(cfg, model_name)
    segments, info = model.transcribe(
        str(path),
        word_timestamps=True,
        language=str(asr.get("language") or "en"),
        vad_filter=bool(asr.get("vad_filter", True)),
    )
    total = float(getattr(info, "duration", 0.0) or 0.0)
    lines = []
    for seg in segments:
        if cancel_event is not None and cancel_event.is_set():
            raise TranscribeCancelled("转写已取消")
        words = []
        for w in (seg.words or []):
            words.append(
                Word(
                    text=(w.word or "").strip(),
                    start_ms=int(round(w.start * 1000)),
                    end_ms=int(round(w.end * 1000)),
                )
            )
        lines.append(
            Line(
                text=(seg.text or "").strip(),
                start_ms=int(round(seg.start * 1000)),
                end_ms=int(round(seg.end * 1000)),
                words=words,
                translation="",
            )
        )
        if progress_cb is not None and total > 0:
            progress_cb(min(1.0, seg.end / total))
    if progress_cb is not None:
        progress_cb(1.0)
    return _wrap(lines)


def _wrap(lines):
    from ..schema import Transcript

    return Transcript(lines=merge_word_fragments(lines))
