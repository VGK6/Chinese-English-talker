"""S2 自测：cutter（真实 ffmpeg 切割 + 时长探测）。用法：python tests/test_s2_cutter.py"""
from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app import config as app_config  # noqa: E402
from app.services import cutter  # noqa: E402


def main() -> None:
    cfg = app_config.load_config()
    source = BACKEND_DIR / "data" / "exp" / "sample60.mp3"
    if not source.exists():
        print("SKIP: 缺少样例音频 data/exp/sample60.mp3")
        return
    out = BACKEND_DIR / "data" / "exp" / "cut_test.mp3"
    cutter.cut_audio(cfg, source, 1000, 5000, out)
    assert out.exists() and out.stat().st_size > 0, "切割输出为空"
    duration = cutter.get_duration_ms(cfg, out)
    assert 3500 <= duration <= 6500, f"切割时长异常：{duration}"
    duration_src = cutter.get_duration_ms(cfg, source)
    assert 55000 <= duration_src <= 65000, f"源时长异常：{duration_src}"
    print(f"test_cutter: OK (cut={duration}ms, src={duration_src}ms, size={out.stat().st_size})")


if __name__ == "__main__":
    main()
