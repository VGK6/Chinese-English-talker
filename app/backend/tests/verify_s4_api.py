"""S4 语音 API 验证（ASR / TTS / TTS 设置）——直连 FastAPI TestClient，不依赖独立服务。

覆盖（11-S4 §3 T4.1/T4.2/T4.6 + 降级）：
- GET /api/tts/voices（en-US / zh-CN 过滤）
- GET/POST /api/settings/tts（保存/校验/恢复）
- POST /api/tts（音频字节 + 空文本 400 + 非法语速 400）
- POST /api/asr（mp3 → 文本；webm/opus → 文本；空音频 400）
- GET /api/settings/resources（asr_ready / tts_ready 字段）

运行：.venv\\Scripts\\python.exe tests\\verify_s4_api.py
"""
from __future__ import annotations

import asyncio
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

PASS = 0
FAIL = 0


def check(name: str, cond: bool, extra: str = "") -> None:
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"PASS {name}")
    else:
        FAIL += 1
        print(f"FAIL {name} {extra}")


def synth_mp3(text: str = "Hello, I would like a cup of coffee please.") -> bytes:
    import edge_tts

    async def _run() -> bytes:
        comm = edge_tts.Communicate(text, "en-US-AriaNeural")
        data = b""
        async for chunk in comm.stream():
            if chunk.get("type") == "audio":
                data += chunk["data"]
        return data

    return asyncio.run(_run())


def main() -> int:
    with TestClient(app) as client:
        # —— 音色列表 ——
        r = client.get("/api/tts/voices", params={"lang": "en-US"})
        body = r.json()
        check("音色列表 en-US", r.status_code == 200 and len(body.get("voices", [])) >= 3, str(body)[:120])
        check("默认音色 en-US-AriaNeural", body.get("default") == "en-US-AriaNeural")
        r = client.get("/api/tts/voices", params={"lang": "zh-CN"})
        check("音色列表 zh-CN", r.status_code == 200 and all(v["name"].startswith("zh-CN") for v in r.json()["voices"]))

        # —— TTS 设置读写（记录原值，结束恢复）——
        original = client.get("/api/settings/tts").json()
        r = client.post("/api/settings/tts", json={"voice": "en-US-GuyNeural", "rate": 1.1})
        check("保存 TTS 设置", r.status_code == 200 and r.json()["voice"] == "en-US-GuyNeural" and r.json()["rate"] == 1.1)
        r = client.get("/api/settings/tts")
        check("读取 TTS 设置持久化", r.json()["voice"] == "en-US-GuyNeural")
        r = client.post("/api/settings/tts", json={"rate": 9})
        check("非法语速 400", r.status_code == 400)
        r = client.post("/api/settings/tts", json={"voice": "xx-UnknownNeural"})
        check("未知音色 400", r.status_code == 400)

        # —— TTS 合成 ——
        r = client.post("/api/tts", json={"text": "How are you doing today?", "voice": "en-US-AriaNeural", "rate": 1.0})
        check("TTS 合成 audio/mpeg", r.status_code == 200 and r.headers.get("content-type", "").startswith("audio/mpeg") and len(r.content) > 2000)
        r = client.post("/api/tts", json={"text": "How are you doing today?", "rate": 1.5})
        check("TTS 语速参数可用", r.status_code == 200 and len(r.content) > 1000)
        r = client.post("/api/tts", json={"text": "   "})
        check("空文本 TTS 400", r.status_code == 400)

        # —— ASR ——
        mp3 = synth_mp3()
        check("edge-tts 生成测试音频", len(mp3) > 2000, f"bytes={len(mp3)}")
        r = client.post("/api/asr", files={"audio_file": ("speech.mp3", mp3, "audio/mpeg")})
        text = r.json().get("text", "") if r.status_code == 200 else ""
        check("ASR mp3 转写", r.status_code == 200 and "coffee" in text.lower(), f"status={r.status_code} text={text!r}")

        d = Path(tempfile.mkdtemp(prefix="s4-asr-"))
        try:
            src = d / "speech.mp3"
            src.write_bytes(mp3)
            webm = d / "speech.webm"
            import imageio_ffmpeg

            ff = imageio_ffmpeg.get_ffmpeg_exe()
            subprocess.run([ff, "-y", "-i", str(src), "-c:a", "libopus", str(webm)], capture_output=True)
            if webm.exists():
                r = client.post("/api/asr", files={"audio_file": ("rec.webm", webm.read_bytes(), "audio/webm")})
                text = r.json().get("text", "") if r.status_code == 200 else ""
                check("ASR webm/opus 转写", r.status_code == 200 and text, f"status={r.status_code} text={text!r}")
            else:
                check("ASR webm/opus 转写", False, "ffmpeg 转 webm 失败（跳过）")
        finally:
            import shutil

            shutil.rmtree(d, ignore_errors=True)

        r = client.post("/api/asr", files={"audio_file": ("empty.webm", b"", "audio/webm")})
        check("空音频 400", r.status_code == 400)

        # —— 资源状态字段 ——
        r = client.get("/api/settings/resources")
        view = r.json()
        check("resources 含 tts_ready/asr_ready", "tts_ready" in view and "asr_ready" in view, str(view.keys()))
        check("tts_ready=True（edge-tts 已安装）", view.get("tts_ready") is True)

        # 恢复原 TTS 设置
        client.post("/api/settings/tts", json={"voice": original.get("voice"), "rate": original.get("rate")})

    print(f"\n=== S4 API 验证：{PASS} passed, {FAIL} failed ===")
    return 0 if FAIL == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
