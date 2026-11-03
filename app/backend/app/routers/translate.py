"""翻译 API：批量翻译（OpenAI 兼容，未配置返回 400，S2）。"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services.translator import Translator

router = APIRouter()


def _cfg() -> dict:
    return app_config.load_config()


class TranslateBody(BaseModel):
    texts: list[str]


@router.post("/translate")
def translate(body: TranslateBody):
    texts = [t for t in (body.texts or []) if isinstance(t, str)]
    if not texts:
        raise HTTPException(status_code=400, detail="texts 不能为空")
    try:
        translations = Translator(_cfg()).translate(texts)
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"翻译失败：{exc}") from exc
    return {"translations": translations}
