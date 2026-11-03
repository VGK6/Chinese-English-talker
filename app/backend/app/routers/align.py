"""对齐 API：lrc/srt 直接解析；纯文本（txt/粘贴）→ 转写后按词级对齐（S2）。"""
from __future__ import annotations

import tempfile
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from .. import config as app_config
from ..services import materials as svc
from ..services.aligner import align_plain_text, parse_transcript_file
from ..services.transcriber import transcribe_file

router = APIRouter()


def _cfg() -> dict:
    return app_config.load_config()


@router.post("/align")
async def align_material(
    material_id: str = Form(...),
    file: Optional[UploadFile] = File(None),
    text: Optional[str] = Form(None),
):
    cfg = _cfg()
    material = svc.get_material(cfg, material_id)
    if material is None:
        raise HTTPException(status_code=404, detail="素材不存在")
    audio = svc.material_audio_path(cfg, material)
    if not audio.exists():
        raise HTTPException(status_code=404, detail="音频文件缺失")

    if file is not None:
        content = (await file.read()).decode("utf-8", "ignore")
        suffix = Path(file.filename or "").suffix.lower()
    else:
        content = text or ""
        suffix = ".txt"
    if not content.strip():
        raise HTTPException(status_code=400, detail="内容为空")

    try:
        if suffix in (".lrc", ".srt"):
            with tempfile.NamedTemporaryFile("w", suffix=suffix, delete=False, encoding="utf-8") as tmp:
                tmp.write(content)
                tmp_path = Path(tmp.name)
            try:
                transcript = parse_transcript_file(tmp_path)
            finally:
                tmp_path.unlink(missing_ok=True)
        else:
            lines = [ln.strip() for ln in content.splitlines() if ln.strip()]
            whisper = transcribe_file(cfg, audio)
            transcript = align_plain_text(lines, whisper)
        svc.save_transcript(cfg, material_id, transcript)
        return transcript
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
