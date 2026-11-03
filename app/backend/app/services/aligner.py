"""解析 .lrc / .srt / .txt 原文，以及纯文本强制对齐（迁移自 out-resources/English）。"""
from __future__ import annotations

import difflib
import re
from pathlib import Path

from ..schema import Line, Transcript, Word
from .sections import merge_fragment_texts, merge_transcript, merge_word_fragments


def parse_transcript_file(path: str | Path) -> Transcript:
    """按扩展名解析 lrc / srt / txt，返回带时间戳的 Transcript。"""
    p = Path(path)
    ext = p.suffix.lower()
    text = p.read_text(encoding="utf-8", errors="ignore")
    if ext == ".lrc":
        return merge_transcript(_parse_lrc(text))
    if ext == ".srt":
        return merge_transcript(_parse_srt(text))
    if ext == ".txt":
        return _from_plain_text(text.splitlines())
    raise ValueError(f"不支持的原文格式：{ext}")


def read_plain_lines(path: str | Path) -> list[str]:
    text = Path(path).read_text(encoding="utf-8", errors="ignore")
    return merge_fragment_texts([ln.strip() for ln in text.splitlines() if ln.strip()])


def _parse_lrc(text: str) -> Transcript:
    lines = []
    tag = re.compile(r"\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\]")
    for raw in text.splitlines():
        matches = list(tag.finditer(raw))
        if not matches:
            continue
        content = tag.sub("", raw).strip()
        if not content:
            continue
        stamps = []
        for m in matches:
            mm = int(m.group(1))
            ss = int(m.group(2))
            frac = (m.group(3) or "0").ljust(3, "0")[:3]
            stamps.append((mm * 60 + ss) * 1000 + int(frac))
        stamps.sort()
        for i, start in enumerate(stamps):
            end = stamps[i + 1] if i + 1 < len(stamps) else start + 3000
            lines.append(Line(text=content, start_ms=start, end_ms=end, words=[]))
    if lines:
        for i in range(len(lines) - 1):
            if lines[i].end_ms > lines[i + 1].start_ms:
                lines[i].end_ms = lines[i + 1].start_ms
    return Transcript(lines=lines)


def _parse_srt(text: str) -> Transcript:
    lines = []
    time_re = re.compile(
        r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*"
        r"(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})"
    )
    blocks = [b for b in re.split(r"\n\s*\n", text) if b.strip()]
    for b in blocks:
        m = time_re.search(b)
        if not m:
            continue
        start = _hms(int(m.group(1)), int(m.group(2)), int(m.group(3)), m.group(4))
        end = _hms(int(m.group(5)), int(m.group(6)), int(m.group(7)), m.group(8))
        body = time_re.sub("", b)
        parts = [ln.strip() for ln in body.splitlines() if ln.strip()]
        if parts and parts[0].isdigit():
            parts = parts[1:]
        content = " ".join(parts)
        if content:
            lines.append(Line(text=content, start_ms=start, end_ms=end, words=[]))
    return Transcript(lines=lines)


def _hms(h: int, m: int, s: int, frac: str) -> int:
    return ((h * 60 + m) * 60 + s) * 1000 + int(frac.ljust(3, "0")[:3])


def _from_plain_text(text_lines: list[str]) -> Transcript:
    lines = [Line(text=ln, start_ms=0, end_ms=0, words=[])
             for ln in text_lines if ln.strip()]
    return Transcript(lines=merge_word_fragments(lines))


def _norm_words(words: list[str]) -> list[str]:
    return [re.sub(r"[^a-z0-9']", "", w.lower()) for w in words]


def align_plain_text(user_lines: list[str], whisper: Transcript) -> Transcript:
    """把无时间戳的纯文本对齐到 whisper 的词级时间轴（兜底，精度略低）。"""
    user_lines = [ln.strip() for ln in user_lines if ln.strip()]

    whisper_words = []
    for wline in whisper.lines:
        for w in wline.words:
            whisper_words.append(w)

    u_words: list[str] = []
    line_ranges = []
    for ln in user_lines:
        toks = ln.split()
        s = len(u_words)
        u_words.extend(toks)
        line_ranges.append((s, len(u_words)))

    w_norm = _norm_words([w.text for w in whisper_words])
    u_norm = _norm_words(u_words)

    sm = difflib.SequenceMatcher(a=u_norm, b=w_norm, autojunk=False)
    user_to_whisper = {}
    for i, j, n in sm.get_matching_blocks():
        if n == 0:
            continue
        for k in range(n):
            user_to_whisper[i + k] = j + k

    result = []
    for idx, ln in enumerate(user_lines):
        s, e = line_ranges[idx]
        matched = [user_to_whisper[x] for x in range(s, e) if x in user_to_whisper]
        if matched:
            ws = whisper_words[min(matched)].start_ms
            we = whisper_words[max(matched)].end_ms
            words = [whisper_words[wi] for wi in sorted(set(matched))]
        else:
            ws = we = 0
            words = []
        result.append(Line(text=ln, start_ms=ws, end_ms=we, words=words))
    return Transcript(lines=result)
