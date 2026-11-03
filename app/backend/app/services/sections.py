"""按前置词把原文切分成段落/片段，并智能补齐缺失的段首标记（迁移自 out-resources/English）。"""
from __future__ import annotations

import re
from typing import List, NamedTuple, Optional

from ..schema import Line, Transcript

_ORDINAL_WORDS = ("one", "two", "three", "four", "five", "six",
                  "seven", "eight", "nine", "ten", "eleven", "twelve")
_ORDINAL = rf"(?:{'|'.join(_ORDINAL_WORDS)}|[0-9]+)"
_ORDINAL_TO_INT = {w: i + 1 for i, w in enumerate(_ORDINAL_WORDS)}

_SECTION_RE = re.compile(r"\b(section\s*[a-z])\b", re.IGNORECASE)
_CHUNK_RE = re.compile(
    rf"\b(conversation|passage|recording|lecture)\b\s*({_ORDINAL})",
    re.IGNORECASE,
)
_MARKER_WORDS = ("conversation", "passage", "recording", "lecture")

_DIRECTION_HINTS = (
    "directions", "you will hear", "will be spoken", "will be played",
    "played only once", "mark the corresponding", "answer sheet",
    "choose the best answer", "four choices", "through the center",
)


class Anchor(NamedTuple):
    kind: str
    label: str
    type: str
    number: Optional[int]
    line: int
    ms: int


def _ordinal_to_int(word: str) -> Optional[int]:
    w = word.lower()
    if w.isdigit():
        return int(w)
    return _ORDINAL_TO_INT.get(w)


def _normalize_name(name: str) -> str:
    parts = name.split()
    parts[0] = parts[0].capitalize()
    if len(parts) > 1:
        parts[1] = (parts[1].capitalize()
                    if parts[1].lower() in _ORDINAL_WORDS
                    else parts[1].upper())
    return " ".join(parts)


def _best_marker(text: str):
    m = _SECTION_RE.search(text)
    if m:
        return ("section", m.group(0), "section", None)
    m = _CHUNK_RE.search(text)
    if m:
        return ("chunk", m.group(0), m.group(1).lower(),
                _ordinal_to_int(m.group(2)))
    words = re.sub(r"[^\w\s]", " ", text).split()
    if len(words) == 1 and words[0].lower() in _MARKER_WORDS:
        return ("chunk", words[0], words[0].lower(), None)
    return None


def is_direction_line(text: str) -> bool:
    low = text.lower()
    return any(h in low for h in _DIRECTION_HINTS)


def is_section_line(text: str) -> bool:
    return bool(_SECTION_RE.search(text))


def chunk_marker_span(text: str):
    m = _CHUNK_RE.search(text)
    return (m.start(), m.end()) if m else None


def _first_content_after(lines, start: int, end: int) -> Optional[int]:
    if start >= len(lines):
        return None
    prev_direction = is_direction_line(lines[start].text or "")
    for i in range(start + 1, end):
        text = lines[i].text or ""
        if is_direction_line(text) or (prev_direction and len(text.split()) < 6):
            prev_direction = True
            continue
        return i
    return None


def split_sections(transcript):
    lines = transcript.lines
    anchors: List[Anchor] = []
    for i, line in enumerate(lines):
        m = _best_marker(line.text or "")
        if m:
            kind, raw, type_, num = m
            anchors.append(Anchor(kind, _normalize_name(raw), type_, num, i, line.start_ms))
    if not anchors:
        return []
    deduped: List[Anchor] = []
    for a in anchors:
        if deduped and deduped[-1].label == a.label:
            continue
        deduped.append(a)
    deduped = _fill_missing_first_chunks(lines, deduped)
    return [(a.label, a.line, a.ms) for a in deduped]


def _fill_missing_first_chunks(lines: List, anchors: List[Anchor]) -> List[Anchor]:
    section_lines = [a.line for a in anchors if a.kind == "section"]
    if not section_lines:
        return anchors
    extra: List[Anchor] = []
    for si, s_line in enumerate(section_lines):
        end = section_lines[si + 1] if si + 1 < len(section_lines) else len(lines)
        chunks = [a for a in anchors if a.kind == "chunk" and s_line <= a.line < end]
        if not chunks:
            continue
        chunk_type = chunks[0].type
        nums = [a.number for a in chunks if a.number is not None]
        if not nums or min(nums) <= 1:
            continue
        start = _first_content_after(lines, s_line, end)
        if start is None or start >= chunks[0].line:
            continue
        extra.append(Anchor("chunk", _normalize_name(f"{chunk_type} one"),
                            chunk_type, 1, start, lines[start].start_ms))
    if extra:
        anchors = sorted(anchors + extra,
                         key=lambda a: (a.line, 0 if a.kind == "section" else 1))
    return anchors


def merge_word_fragments(lines):
    result = []
    buf = []
    for line in lines:
        text = (line.text or "").strip()
        if not text:
            continue
        if _is_word_fragment(text):
            buf.append(line)
            if _ends_sentence(text):
                result.append(_join_fragments(buf))
                buf = []
        else:
            if buf:
                result.append(_join_fragments(buf))
                buf = []
            result.append(line)
    if buf:
        result.append(_join_fragments(buf))
    return result


def merge_fragment_texts(texts):
    result = []
    buf = []
    for text in texts:
        text = (text or "").strip()
        if not text:
            continue
        if _is_word_fragment(text):
            buf.append(text)
            if _ends_sentence(text):
                result.append(" ".join(buf))
                buf = []
        else:
            if buf:
                result.append(" ".join(buf))
                buf = []
            result.append(text)
    if buf:
        result.append(" ".join(buf))
    return result


def merge_transcript(transcript):
    if transcript is None:
        return None
    merged = merge_word_fragments(transcript.lines)
    return Transcript(lines=merged, source_path=transcript.source_path)


def _is_word_fragment(text):
    return len(text.split()) <= 1


def _ends_sentence(text):
    return text.rstrip().endswith((".", "?", "!"))


def _join_fragments(buf):
    if len(buf) == 1:
        return buf[0]
    text = " ".join((l.text or "").strip() for l in buf if (l.text or "").strip())
    words = [w for l in buf for w in l.words]
    if words:
        start_ms, end_ms = words[0].start_ms, words[-1].end_ms
    else:
        start_ms = buf[0].start_ms
        end_ms = buf[-1].end_ms or buf[0].end_ms
    return Line(text=text, start_ms=start_ms, end_ms=end_ms, words=words,
                translation=buf[0].translation or "")
