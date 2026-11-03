"""ffmpeg 工具：二进制解析（默认 imageio-ffmpeg 内置二进制，零 out-resources 依赖）+ 切割 + 时长探测。"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path


def ffmpeg_exe(cfg: dict) -> str:
    """解析 ffmpeg 可执行文件：config.ffmpeg.path 优先，否则 imageio-ffmpeg 内置二进制。"""
    configured = str((cfg.get("ffmpeg", {}) or {}).get("path") or "").strip()
    if configured:
        path = Path(configured)
        if path.exists():
            return str(path)
        raise RuntimeError(f"ffmpeg 路径不存在：{configured}（请检查 config.json 的 ffmpeg.path）")
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(
            "未找到 ffmpeg：请安装 imageio-ffmpeg（pip install imageio-ffmpeg）"
            "或在 config.json 配置 ffmpeg.path"
        ) from exc


def get_duration_ms(cfg: dict, path: str | Path) -> int:
    """用 ffmpeg -i 解析音频时长（毫秒）；失败返回 0。"""
    exe = ffmpeg_exe(cfg)
    try:
        result = subprocess.run([exe, "-hide_banner", "-i", str(path)], capture_output=True)
    except OSError:
        return 0
    text = result.stderr.decode("utf-8", "ignore")
    match = re.search(r"Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)", text)
    if not match:
        return 0
    hours, minutes, seconds = int(match.group(1)), int(match.group(2)), float(match.group(3))
    return int(round((hours * 3600 + minutes * 60 + seconds) * 1000))


def cut_audio(cfg: dict, src: str | Path, start_ms: int, end_ms: int, out: str | Path) -> Path:
    """把 [start_ms, end_ms] 精确切割为重编码 mp3，返回输出路径。"""
    exe = ffmpeg_exe(cfg)
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    start = max(0, int(start_ms)) / 1000.0
    end = max(start + 0.01, int(end_ms) / 1000.0)
    cmd = [
        exe,
        "-y",
        "-i",
        str(src),
        "-ss",
        f"{start:.3f}",
        "-to",
        f"{end:.3f}",
        "-c:a",
        "libmp3lame",
        "-q:a",
        "2",
        str(out),
    ]
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        raise RuntimeError("ffmpeg 切割失败：" + result.stderr.decode("utf-8", "ignore")[-600:])
    return out
