"""S2 自测：aligner（lrc/srt/txt 解析 + 纯文本对齐）。用法：python tests/test_s2_aligner.py"""
from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.schema import Line, Transcript, Word  # noqa: E402
from app.services.aligner import align_plain_text, parse_transcript_file  # noqa: E402


def test_lrc() -> None:
    lrc = "[00:01.50]Hello world\n[00:03.00]Second line\n"
    tmp = BACKEND_DIR / "data" / "exp" / "test.lrc"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_text(lrc, encoding="utf-8")
    transcript = parse_transcript_file(tmp)
    assert len(transcript.lines) == 2, transcript.lines
    assert transcript.lines[0].text == "Hello world"
    assert transcript.lines[0].start_ms == 1500
    assert transcript.lines[0].end_ms == 3000  # 用下一句 start 修正
    print("test_lrc: OK")


def test_srt() -> None:
    srt = (
        "1\n00:00:01,000 --> 00:00:02,500\nHello there.\n\n"
        "2\n00:00:03,000 --> 00:00:04,000\nHow are you?\n"
    )
    tmp = BACKEND_DIR / "data" / "exp" / "test.srt"
    tmp.write_text(srt, encoding="utf-8")
    transcript = parse_transcript_file(tmp)
    assert len(transcript.lines) == 2
    assert transcript.lines[1].text == "How are you?"
    assert transcript.lines[0].start_ms == 1000 and transcript.lines[0].end_ms == 2500
    print("test_srt: OK")


def test_plain_text() -> None:
    tmp = BACKEND_DIR / "data" / "exp" / "test.txt"
    tmp.write_text("One two three.\nFour five.\n", encoding="utf-8")
    transcript = parse_transcript_file(tmp)
    assert len(transcript.lines) == 2
    print("test_plain_text: OK")


def test_align_plain_text() -> None:
    # 模拟 whisper 词级时间轴
    words = [Word(text="Hello", start_ms=0, end_ms=500),
             Word(text="world.", start_ms=500, end_ms=1000),
             Word(text="Second", start_ms=1000, end_ms=1500),
             Word(text="line.", start_ms=1500, end_ms=2000)]
    whisper = Transcript(lines=[Line(text="Hello world. Second line.", start_ms=0, end_ms=2000,
                                     words=words, translation="")])
    aligned = align_plain_text(["Hello world.", "Second line."], whisper)
    assert len(aligned.lines) == 2
    assert aligned.lines[0].start_ms == 0 and aligned.lines[0].end_ms == 1000
    assert aligned.lines[1].start_ms == 1000 and aligned.lines[1].end_ms == 2000
    assert len(aligned.lines[0].words) == 2
    print("test_align_plain_text: OK")


def test_unsupported_format() -> None:
    tmp = BACKEND_DIR / "data" / "exp" / "test.doc"
    tmp.write_text("x", encoding="utf-8")
    try:
        parse_transcript_file(tmp)
    except ValueError:
        print("test_unsupported_format: OK")
        return
    raise AssertionError("应拒绝不支持的格式")


if __name__ == "__main__":
    test_lrc()
    test_srt()
    test_plain_text()
    test_align_plain_text()
    test_unsupported_format()
    print("all aligner checks done")
