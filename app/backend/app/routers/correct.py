"""纠错与翻译批改（S3 · T3.4）：结构化 JSON 输出，失败由前端静默/回退。

POST /api/correct {text, type: "chat"|"translation", direction?, difficulty?}
- chat：{items:[{type, original, suggestion, explanation}]}
- translation：{score: 0-100, errors:[{type, span, suggestion, explanation}], reference, keyPoints[]}
"""
from __future__ import annotations

import json
from typing import Any, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services import llm

router = APIRouter()


class CorrectBody(BaseModel):
    text: str
    type: Literal["chat", "translation"] = "chat"
    direction: Optional[str] = None  # zh2en | en2zh
    difficulty: Optional[str] = None  # cet4 | cet6 | ky


def _extract_json(text: str) -> Any:
    text = (text or "").strip()
    if text.startswith("```"):
        lines = [ln for ln in text.splitlines() if not ln.strip().startswith("```")]
        text = "\n".join(lines).strip()
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        return json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None


def _chat_prompt(text: str) -> str:
    return (
        "你是英语口语教练。请检查下面这条英文表达（用户说的或 AI 说的），指出语法、用词、表达方面的问题；"
        "没有问题时 items 返回空数组。只输出 JSON（不要代码块），格式："
        '{"items":[{"type":"语法|用词|表达","original":"原文片段","suggestion":"修改后","explanation":"中文解释"}]}；'
        f"待检查：{text}"
    )


def _translation_prompt(text: str, direction: str, difficulty: str) -> str:
    if direction == "en2zh":
        subject = "用户把英文句子翻译成的中文"
    else:
        subject = "用户把中文句子翻译成的英文"
    return (
        "你是英语六级/考研翻译阅卷老师。下面是一道翻译练习题中" + subject + "。请评分并批改："
        "score 为 0~100 整数（按准确度/流畅度/语法综合），errors 指出词汇/语法/表达错误（span 为原文片段），"
        "reference 为参考译文，keyPoints 为 3~6 个得分要点。只输出 JSON（不要代码块），格式："
        '{"score":82,"errors":[{"type":"词汇|语法|表达","span":"原文片段","suggestion":"建议","explanation":"中文解释"}],'
        '"reference":"参考译文","keyPoints":["要点1","要点2"]}；'
        f"练习难度：{difficulty}；用户译文：{text}"
    )


def _normalize_chat(data: Any) -> dict[str, Any]:
    items = []
    for item in (data or {}).get("items") or []:
        if not isinstance(item, dict):
            continue
        original = str(item.get("original") or "").strip()
        suggestion = str(item.get("suggestion") or "").strip()
        if not original and not suggestion:
            continue
        items.append(
            {
                "type": str(item.get("type") or "表达"),
                "original": original,
                "suggestion": suggestion,
                "explanation": str(item.get("explanation") or ""),
            }
        )
    return {"items": items[:8]}


def _normalize_translation(data: Any) -> dict[str, Any]:
    try:
        score = int(round(float((data or {}).get("score") or 0)))
    except (TypeError, ValueError):
        score = 0
    errors = []
    for item in (data or {}).get("errors") or []:
        if not isinstance(item, dict):
            continue
        errors.append(
            {
                "type": str(item.get("type") or "表达"),
                "span": str(item.get("span") or ""),
                "suggestion": str(item.get("suggestion") or ""),
                "explanation": str(item.get("explanation") or ""),
            }
        )
    key_points = [str(p) for p in ((data or {}).get("keyPoints") or [])][:6]
    return {
        "score": max(0, min(100, score)),
        "errors": errors[:8],
        "reference": str((data or {}).get("reference") or ""),
        "keyPoints": key_points,
    }


@router.post("/correct")
def correct(body: CorrectBody):
    cfg = app_config.load_config()
    if not llm.is_configured(cfg):
        raise HTTPException(status_code=400, detail="未配置 LLM：请到 设置→模型 配置")
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="text 不能为空")
    if body.type == "translation":
        direction = body.direction if body.direction in ("zh2en", "en2zh") else "zh2en"
        difficulty = body.difficulty if body.difficulty in ("cet4", "cet6", "ky") else "cet6"
        prompt = _translation_prompt(text, direction, difficulty)
    else:
        prompt = _chat_prompt(text)
    try:
        raw = llm.chat_once(cfg, [{"role": "user", "content": prompt}], temperature=0.2, timeout=90.0)
    except llm.LlmError as exc:
        raise HTTPException(status_code=502, detail=f"纠错服务不可用：{exc}") from exc
    data = _extract_json(raw)
    if data is None:
        raise HTTPException(status_code=502, detail="纠错服务返回格式异常")
    return _normalize_translation(data) if body.type == "translation" else _normalize_chat(data)
