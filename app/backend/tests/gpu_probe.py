"""S2 前置实验：faster-whisper + ctranslate2 在 RTX 5060 上的 GPU 兼容性。

用法：cd app/backend && .venv\Scripts\python.exe tests\gpu_probe.py [--cpu]
输出：JSON 结果（device / 耗时 / 首句 / 词数 / 错误信息）
"""
import json
import sys
import time

import ctranslate2

SAMPLE = r"D:\software-develop\Chinese-English_talker\app\backend\data\exp\sample60.mp3"
MODEL_DIR = r"D:\lm_mutiple_sessitive\asr\faster-whisper-small"


def probe(device: str, compute_type: str) -> dict:
    result = {
        "device": device,
        "compute_type": compute_type,
        "ok": False,
        "load_s": None,
        "run_s": None,
        "words": 0,
        "first_lines": [],
        "error": None,
    }
    try:
        from faster_whisper import WhisperModel

        t0 = time.time()
        model = WhisperModel(MODEL_DIR, device=device, compute_type=compute_type)
        result["load_s"] = round(time.time() - t0, 2)
        t1 = time.time()
        segments, info = model.transcribe(
            SAMPLE, word_timestamps=True, language="en", vad_filter=True
        )
        lines = []
        words = 0
        for seg in segments:
            words += len(seg.words or [])
            if len(lines) < 3:
                lines.append(seg.text.strip())
        result["run_s"] = round(time.time() - t1, 2)
        result["words"] = words
        result["first_lines"] = lines
        result["ok"] = True
    except Exception as exc:  # noqa: BLE001
        result["error"] = f"{type(exc).__name__}: {exc}"
    return result


def main() -> None:
    print("cuda_device_count:", ctranslate2.get_cuda_device_count())
    print("ct2_version:", ctranslate2.__version__)
    out = []
    if "--cpu" in sys.argv:
        out.append(probe("cpu", "int8"))
    else:
        out.append(probe("cuda", "float16"))
        if not out[-1]["ok"]:
            out.append(probe("cpu", "int8"))
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
