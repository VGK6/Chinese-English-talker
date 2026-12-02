"""素材库服务：文件布局（backend/library）+ SQLite 元数据 + 素材包导出/导入（S2）。

布局：
    library/materials/<mat-8hex>/audio.*   素材音频
    library/materials/<mat-8hex>/transcript.json  Transcript（契约结构）
    library/clips/<clip-8hex>.mp3          切割片段
    library/downloads/…                    下载区（下载完成后自动注册为素材）
"""
from __future__ import annotations

import io
import json
import re
import shutil
import sqlite3
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from ..config import library_root
from ..db import DB_PATH
from ..schema import CONTRACT_VERSION, Transcript
from . import cutter

SOURCE_TAGS = {"cet4", "cet6", "kaoyan", "other"}

# S6.6（SEC-02）：素材包 manifest 的 id 白名单（与服务端生成规则一致：mat-<8 位十六进制>）
_MATERIAL_ID_RE = re.compile(r"mat-[a-f0-9]{8}")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def _row(row: sqlite3.Row | None) -> Optional[dict]:
    if row is None:
        return None
    data = dict(row)
    data["tags"] = json.loads(data.get("tags") or "[]")
    data["translated"] = bool(data.get("translated"))
    return data


def ensure_dirs(cfg: dict) -> None:
    root = library_root(cfg)
    for sub in ("materials", "clips", "downloads"):
        (root / sub).mkdir(parents=True, exist_ok=True)


def _norm_tags(tags) -> list[str]:
    if tags is None:
        return []
    if isinstance(tags, str):
        tags = [t for t in tags.replace("，", ",").split(",")]
    return [str(t).strip() for t in tags if str(t).strip()][:10]


def list_materials(cfg: dict) -> list[dict]:
    ensure_dirs(cfg)
    with _conn() as conn:
        rows = conn.execute("SELECT * FROM materials ORDER BY created_at DESC").fetchall()
    return [_row(r) for r in rows]


def get_material(cfg: dict, material_id: str) -> Optional[dict]:
    with _conn() as conn:
        row = conn.execute("SELECT * FROM materials WHERE id = ?", (material_id,)).fetchone()
    return _row(row)


def material_audio_path(cfg: dict, material: dict) -> Path:
    return library_root(cfg) / material["audio_path"]


def material_transcript_path(cfg: dict, material: dict) -> Optional[Path]:
    rel = material.get("transcript_path")
    return library_root(cfg) / rel if rel else None


def import_audio(
    cfg: dict,
    filename: str,
    data: bytes,
    title: Optional[str] = None,
    source_tag: str = "other",
    tags=None,
) -> dict:
    """导入单个音频文件（上传复制入库 + ffmpeg 时长探测）。"""
    ensure_dirs(cfg)
    material_id = _new_id("mat")
    ext = Path(filename or "audio.mp3").suffix.lower() or ".mp3"
    rel = f"materials/{material_id}/audio{ext}"
    dest = library_root(cfg) / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    duration_ms = cutter.get_duration_ms(cfg, dest)
    name = (title or Path(filename).stem).strip() or "未命名素材"
    source = source_tag if source_tag in SOURCE_TAGS else "other"
    now = _now()
    with _conn() as conn:
        conn.execute(
            "INSERT INTO materials (id, title, source_tag, tags, duration_ms, audio_path,"
            " transcript_path, translated, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)",
            (material_id, name, source, json.dumps(_norm_tags(tags), ensure_ascii=False),
             duration_ms, rel, now, now),
        )
    return get_material(cfg, material_id)  # type: ignore[return-value]


def update_material(cfg: dict, material_id: str, title=None, source_tag=None, tags=None) -> dict:
    material = get_material(cfg, material_id)
    if material is None:
        raise KeyError("素材不存在")
    fields = []
    params: list = []
    if title is not None and str(title).strip():
        fields.append("title = ?")
        params.append(str(title).strip())
    if source_tag is not None:
        fields.append("source_tag = ?")
        params.append(source_tag if source_tag in SOURCE_TAGS else "other")
    if tags is not None:
        fields.append("tags = ?")
        params.append(json.dumps(_norm_tags(tags), ensure_ascii=False))
    if fields:
        fields.append("updated_at = ?")
        params.append(_now())
        params.append(material_id)
        with _conn() as conn:
            conn.execute(f"UPDATE materials SET {', '.join(fields)} WHERE id = ?", params)
    return get_material(cfg, material_id)  # type: ignore[return-value]


def delete_material(cfg: dict, material_id: str) -> None:
    material = get_material(cfg, material_id)
    if material is None:
        raise KeyError("素材不存在")
    with _conn() as conn:
        clip_rows = conn.execute(
            "SELECT id, audio_path FROM clips WHERE material_id = ?", (material_id,)
        ).fetchall()
        for clip in clip_rows:
            (library_root(cfg) / clip["audio_path"]).unlink(missing_ok=True)
        conn.execute("DELETE FROM clips WHERE material_id = ?", (material_id,))
        conn.execute("DELETE FROM materials WHERE id = ?", (material_id,))
    shutil.rmtree(library_root(cfg) / f"materials/{material_id}", ignore_errors=True)


def save_transcript(cfg: dict, material_id: str, transcript: Transcript, translated: bool = False) -> dict:
    material = get_material(cfg, material_id)
    if material is None:
        raise KeyError("素材不存在")
    rel = f"materials/{material_id}/transcript.json"
    path = library_root(cfg) / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(transcript.model_dump_json(indent=1), encoding="utf-8")
    with _conn() as conn:
        conn.execute(
            "UPDATE materials SET transcript_path = ?, translated = ?, updated_at = ? WHERE id = ?",
            (rel, 1 if translated else 0, _now(), material_id),
        )
    return get_material(cfg, material_id)  # type: ignore[return-value]


def load_transcript(cfg: dict, material_id: str) -> Optional[Transcript]:
    material = get_material(cfg, material_id)
    if material is None:
        return None
    path = material_transcript_path(cfg, material)
    if path is None or not path.exists():
        return None
    try:
        return Transcript.model_validate_json(path.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return None


def create_clip(
    cfg: dict,
    material_id: str,
    start_ms: int,
    end_ms: int,
    name: Optional[str] = None,
    tags=None,
    color: str = "#5B8DEF",
) -> dict:
    material = get_material(cfg, material_id)
    if material is None:
        raise KeyError("素材不存在")
    ensure_dirs(cfg)
    clip_id = _new_id("clip")
    rel = f"clips/{clip_id}.mp3"
    cutter.cut_audio(cfg, material_audio_path(cfg, material), start_ms, end_ms, library_root(cfg) / rel)
    text_en, text_zh = "", ""
    transcript = load_transcript(cfg, material_id)
    if transcript is not None:
        text_en, text_zh = _clip_text(transcript, start_ms, end_ms)
    now = _now()
    with _conn() as conn:
        conn.execute(
            "INSERT INTO clips (id, material_id, name, tags, color, start_ms, end_ms,"
            " text_en, text_zh, audio_path, created_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (clip_id, material_id, (name or "").strip() or text_en[:40] or "片段",
             json.dumps(_norm_tags(tags), ensure_ascii=False), color or "#5B8DEF",
             int(start_ms), int(end_ms), text_en, text_zh, rel, now),
        )
    return get_clip(cfg, clip_id)  # type: ignore[return-value]


def _clip_text(transcript: Transcript, start_ms: int, end_ms: int) -> tuple[str, str]:
    matched = [ln for ln in transcript.lines if ln.start_ms < end_ms and ln.end_ms > start_ms]
    en = " ".join(ln.text.strip() for ln in matched if ln.text.strip())
    zh = " ".join(ln.translation.strip() for ln in matched if ln.translation.strip())
    return en, zh


def list_clips(cfg: dict) -> list[dict]:
    ensure_dirs(cfg)
    with _conn() as conn:
        rows = conn.execute("SELECT * FROM clips ORDER BY created_at DESC").fetchall()
    return [_row(r) for r in rows]


def get_clip(cfg: dict, clip_id: str) -> Optional[dict]:
    with _conn() as conn:
        row = conn.execute("SELECT * FROM clips WHERE id = ?", (clip_id,)).fetchone()
    return _row(row)


def clip_audio_path(cfg: dict, clip: dict) -> Path:
    return library_root(cfg) / clip["audio_path"]


def delete_clip(cfg: dict, clip_id: str) -> None:
    clip = get_clip(cfg, clip_id)
    if clip is None:
        raise KeyError("片段不存在")
    clip_audio_path(cfg, clip).unlink(missing_ok=True)
    with _conn() as conn:
        conn.execute("DELETE FROM clips WHERE id = ?", (clip_id,))


def _material_item(material: dict) -> dict:
    return {
        "id": material["id"],
        "title": material["title"],
        "audio": "",
        "durationMs": int(material.get("duration_ms") or 0),
        "sourceTag": material.get("source_tag") or "other",
        "tags": material.get("tags") or [],
        "transcript": None,
        "translated": bool(material.get("translated")),
    }


def export_zip(cfg: dict, ids: Optional[list[str]] = None) -> bytes:
    """按蓝图 §5.1 Schema 导出素材包 zip（manifest.json + audio/* + transcripts/*）。"""
    ensure_dirs(cfg)
    materials = [m for m in list_materials(cfg) if not ids or m["id"] in ids]
    buffer = io.BytesIO()
    manifest = {
        "format": "listen-material",
        "version": CONTRACT_VERSION,
        "exportedAt": _now(),
        "materials": [],
    }
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for material in materials:
            audio = material_audio_path(cfg, material)
            if not audio.exists():
                continue
            audio_name = f"audio/{material['id']}{audio.suffix.lower() or '.mp3'}"
            zf.write(audio, audio_name)
            item = _material_item(material)
            item["audio"] = audio_name
            transcript_path = material_transcript_path(cfg, material)
            if transcript_path is not None and transcript_path.exists():
                transcript_name = f"transcripts/{material['id']}.json"
                zf.write(transcript_path, transcript_name)
                item["transcript"] = transcript_name
            manifest["materials"].append(item)
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
    return buffer.getvalue()


def _validate_member(name: str, prefix: str) -> None:
    if not name.startswith(prefix) or ".." in name or name.startswith("/"):
        raise ValueError(f"素材包内路径非法：{name}")


def _is_material_id(value: str) -> bool:
    """S6.6（SEC-02）：id 必须严格匹配 `mat-<8 位十六进制>`（拒绝 `..`、分隔符、任意字符）。"""
    return bool(_MATERIAL_ID_RE.fullmatch(str(value or "")))


def _material_path(cfg: dict, material_id: str, filename: str) -> Path:
    """拼接素材文件路径并做库根包含校验（防 `..` 越界写）。"""
    root = library_root(cfg).resolve()
    target = (root / "materials" / material_id / filename).resolve()
    try:
        inside = target == root or target.is_relative_to(root)
    except (OSError, RuntimeError):
        inside = False
    if not inside:
        raise ValueError("目标路径越界（不允许写入素材库之外的路径）")
    return target


def import_zip(cfg: dict, data: bytes) -> dict:
    """导入素材包：manifest 校验 → 按 id 去重 → 落盘入库。"""
    ensure_dirs(cfg)
    imported: list[str] = []
    skipped: list[str] = []
    errors: list[str] = []
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise ValueError("不是有效的 zip 文件") from exc
    names = zf.namelist()
    if "manifest.json" not in names:
        raise ValueError("素材包缺少 manifest.json")
    manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
    if manifest.get("format") != "listen-material":
        raise ValueError("素材包格式不匹配（format 需为 listen-material）")
    version = str(manifest.get("version") or "")
    # 契约 0.2.0（S1.5）只新增错题本字段，素材包 schema 未变 → 兼容 0.1.0 旧包
    if version and version not in ("0.1.0", "0.2.0"):
        raise ValueError(f"素材包版本不支持：{version}")

    items = manifest.get("materials") or []
    for item in items:
        try:
            material_id = str(item.get("id") or "")
            if not _is_material_id(material_id):
                errors.append(f"id 非法：{material_id}")
                continue
            if get_material(cfg, material_id) is not None:
                skipped.append(material_id)
                continue
            audio_member = str(item.get("audio") or "")
            _validate_member(audio_member, "audio/")
            audio_bytes = zf.read(audio_member)
            ext = Path(audio_member).suffix.lower() or ".mp3"
            rel = f"materials/{material_id}/audio{ext}"
            dest = _material_path(cfg, material_id, f"audio{ext}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(audio_bytes)
            duration_ms = cutter.get_duration_ms(cfg, dest)
            transcript_member = item.get("transcript")
            transcript_rel = None
            if transcript_member:
                _validate_member(str(transcript_member), "transcripts/")
                transcript_text = zf.read(str(transcript_member)).decode("utf-8")
                Transcript.model_validate_json(transcript_text)  # 校验结构
                transcript_rel = f"materials/{material_id}/transcript.json"
                transcript_dest = _material_path(cfg, material_id, "transcript.json")
                transcript_dest.parent.mkdir(parents=True, exist_ok=True)
                transcript_dest.write_text(transcript_text, encoding="utf-8")
            now = _now()
            with _conn() as conn:
                conn.execute(
                    "INSERT INTO materials (id, title, source_tag, tags, duration_ms, audio_path,"
                    " transcript_path, translated, created_at, updated_at)"
                    " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (material_id, str(item.get("title") or "未命名素材"),
                     item.get("sourceTag") if item.get("sourceTag") in SOURCE_TAGS else "other",
                     json.dumps(item.get("tags") or [], ensure_ascii=False),
                     duration_ms, rel, transcript_rel,
                     1 if item.get("translated") else 0, now, now),
                )
            imported.append(material_id)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{item.get('id')}: {exc}")
    return {"imported": imported, "skipped": skipped, "errors": errors, "total": len(items)}
