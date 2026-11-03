"""旧素材迁移（一次性）：out-resources/English 的 library.json / sessions / 音频 → 新素材库。

- 把旧库中"可用到"的音频复制进 app/backend/library（materials/clips），运行时不再依赖 out-resources；
- 旧片段（library.json clips）导入片段库；旧会话转写（sessions/*.json）匹配则导入为已转写；
- 幂等：同名素材/同 id 片段已存在则跳过。
用法：python app/scripts/migrate-old-library.py
"""
from __future__ import annotations

import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent.parent            # app/
BACKEND_DIR = APP_DIR / "backend"
OLD_ROOT = APP_DIR.parent / "out-resources" / "English"
sys.path.insert(0, str(BACKEND_DIR))

from app import config as app_config  # noqa: E402
from app.db import DB_PATH, init_db  # noqa: E402
from app.schema import Transcript  # noqa: E402
from app.services import materials as svc  # noqa: E402

SOURCE_TAGS = {"cet4": "cet4", "六级": "cet6", "四级": "cet4", "考研": "kaoyan"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def guess_source_tag(text: str) -> str:
    for key, tag in SOURCE_TAGS.items():
        if key in text:
            return tag
    return "other"


def find_audio_file(basename: str) -> Path | None:
    for path in OLD_ROOT.rglob(basename):
        if path.is_file():
            return path
    return None


def migrate(cfg: dict) -> dict:
    init_db()
    svc.ensure_dirs(cfg)
    report = {"materials_imported": 0, "materials_skipped": 0, "clips_imported": 0,
              "clips_skipped": 0, "missing_audio": [], "transcripts_imported": 0}

    library_json = OLD_ROOT / "library" / "library.json"
    clips_data = json.loads(library_json.read_text(encoding="utf-8")) if library_json.exists() else {}
    old_clips = clips_data.get("clips", [])

    # 1) 收集源音频（片段 source_audio + 会话 audio_path）
    sources: dict[str, Path] = {}
    for clip in old_clips:
        src = clip.get("source_audio") or ""
        name = Path(src).name
        if name and name not in sources:
            found = find_audio_file(name)
            if found is not None:
                sources[name] = found
    sessions_dir = OLD_ROOT / "sessions"
    if sessions_dir.exists():
        for sf in sessions_dir.glob("*.json"):
            try:
                data = json.loads(sf.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            name = Path(data.get("audio_path") or data.get("audio_name") or "").name
            if name and name not in sources:
                found = find_audio_file(name)
                if found is not None:
                    sources[name] = found

    # 2) 导入素材（同名跳过）
    existing_titles = {m["title"] for m in svc.list_materials(cfg)}
    material_by_basename: dict[str, str] = {}
    for basename, audio_path in sources.items():
        title = Path(basename).stem
        if title in existing_titles:
            report["materials_skipped"] += 1
            material_by_basename[basename] = next(
                (m["id"] for m in svc.list_materials(cfg) if m["title"] == title), "")
            continue
        material = svc.import_audio(
            cfg, basename, audio_path.read_bytes(),
            title=title, source_tag=guess_source_tag(basename), tags=[],
        )
        material_by_basename[basename] = material["id"]
        report["materials_imported"] += 1

    # 3) 旧会话转写 → 素材转写（无转写时）
    if sessions_dir.exists():
        for sf in sessions_dir.glob("*.json"):
            try:
                data = json.loads(sf.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            audio_name = Path(data.get("audio_path") or data.get("audio_name") or "").name
            material_id = material_by_basename.get(audio_name)
            if not material_id or svc.load_transcript(cfg, material_id) is not None:
                continue
            try:
                transcript = Transcript.model_validate(data.get("transcript") or {})
            except Exception:  # noqa: BLE001
                continue
            svc.save_transcript(cfg, material_id, transcript, translated=False)
            report["transcripts_imported"] += 1

    # 4) 旧片段 → 片段库（复制文件 + 直接入库）
    with sqlite3.connect(DB_PATH) as conn:
        existing_clip_ids = {row[0] for row in conn.execute("SELECT id FROM clips").fetchall()}
    for clip in old_clips:
        rel_path = clip.get("rel_path") or ""
        src = OLD_ROOT / "library" / rel_path
        if not src.exists():
            report["missing_audio"].append(rel_path)
            continue
        old_id = clip.get("id") or ""
        clip_id = f"clip-{old_id[:8]}" if old_id else svc._new_id("clip")
        if clip_id in existing_clip_ids:
            report["clips_skipped"] += 1
            continue
        new_rel = f"clips/{clip_id}.mp3"
        dest = svc.library_root(cfg) / new_rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(src.read_bytes())
        material_id = material_by_basename.get(Path(clip.get("source_audio") or "").name)
        with sqlite3.connect(DB_PATH) as conn:
            conn.execute(
                "INSERT INTO clips (id, material_id, name, tags, color, start_ms, end_ms,"
                " text_en, text_zh, audio_path, created_at)"
                " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (clip_id, material_id, clip.get("label") or "片段",
                 json.dumps(clip.get("tags") or [], ensure_ascii=False),
                 clip.get("color") or "#5B8DEF", int(clip.get("start_ms") or 0),
                 int(clip.get("end_ms") or 0), clip.get("text_en") or "",
                 clip.get("text_zh") or "", new_rel, clip.get("created_at") or _now()),
            )
        report["clips_imported"] += 1
    return report


def main() -> None:
    cfg = app_config.load_config()
    if not OLD_ROOT.exists():
        print(f"旧库不存在：{OLD_ROOT}")
        sys.exit(1)
    report = migrate(cfg)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    materials = svc.list_materials(cfg)
    clips = svc.list_clips(cfg)
    print(f"当前素材 {len(materials)} 个，片段 {len(clips)} 个")
    for m in materials:
        print(f"  - {m['id']} {m['title']} [{m['source_tag']}] transcript={bool(m['transcript_path'])}")
    for c in clips[:20]:
        print(f"  - {c['id']} {c['name'][:40]}")


if __name__ == "__main__":
    main()
