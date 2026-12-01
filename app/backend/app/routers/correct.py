"""纠错与翻译批改（S3 · T3.4；S3.5 评分修复）。

POST /api/correct {text, type: "chat"|"translation", source?, reference?, direction?, difficulty?}
- chat：{items:[{type, original, suggestion, explanation}]}
- translation：{score: 0-100, errors:[...], reference, keyPoints[], incomplete?}
  S3.5（FIX-G1~G4）：translation 必须携带原句 source（空→400）；批改对照「原句 + 用户译文 + 参考译文」；
  服务端 sanity 兜底：拒答/未翻译/复制原句/与原文无关 → 低分并标记 incomplete；满分且有错误点 → 降分。
"""
from __future__ import annotations

import json
import re
from typing import Any, Literal, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .. import config as app_config
from ..services import llm

router = APIRouter()

_PUNCT_RE = re.compile(r"[\s\.,。，！!？?;；:：'\"'\"‘’“”()（）\[\]【】\-—~]+")


def _norm_text(text: str) -> str:
    return _PUNCT_RE.sub("", (text or "").strip().lower())


# 保守拒答模板（归一化后：去空格/标点/小写）
_REFUSAL_FULL = {
    _norm_text(p)
    for p in (
        "i dont know",
        "i do not know",
        "idontknow",
        "我不知道",
        "不知道",
        "不会",
        "no idea",
        "im not sure",
        "i'm not sure",
        "sorry",
        "对不起",
        "略",
    )
}
_REFUSAL_PREFIX = tuple(
    _norm_text(p) for p in ("i don't know", "i do not know", "i dont know", "我不知道", "不知道", "不会", "no idea", "im not sure", "i'm not sure")
)


class CorrectBody(BaseModel):
    text: str
    type: Literal["chat", "translation"] = "chat"
    direction: Optional[str] = None  # zh2en | en2zh
    difficulty: Optional[str] = None  # cet4 | cet6 | ky
    # S3.5：翻译批改必填（原句），参考译文可选
    source: Optional[str] = None
    reference: Optional[str] = None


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


def _translation_prompt(source: str, text: str, reference: str, direction: str, difficulty: str) -> str:
    subject = "用户把中文句子翻译成的英文" if direction != "en2zh" else "用户把英文句子翻译成的中文"
    ref_block = f"\n参考译文（仅用于对照，允许合理意译，不要因为与参考不同就扣分）：{reference}" if reference else ""
    return (
        "你是英语六级/考研翻译阅卷老师。以下是一道翻译练习题，" + subject + "。请依据**原句语义**严格评分与批改：\n"
        f"原句：{source}\n"
        f"用户译文：{text}{ref_block}\n\n"
        "评分维度：忠实原义（是否准确传达原句意思）、完整度（是否漏译/添加）、表达准确（语法/词汇/地道）。\n"
        "硬性规则（必须遵守）：\n"
        "1) 若用户译文是拒答/未翻译/空话（如 “I don't know”“我不知道”“不会”“sorry”），"
        "或与原文意思无关（例如复述/照抄原句），score 必须为 0~10，并在 errors 中说明“未完成翻译”；\n"
        "2) 语言再流畅也不能给高分——只按是否忠实原义给分；\n"
        "3) 满分（≥90）仅在基本无误时给出；存在明显错误时不得 ≥90；\n"
        "4) errors 指出词汇/语法/表达问题（span 为用户译文片段）；keyPoints 为 3~6 个得分要点。\n"
        "只输出 JSON（不要代码块），格式："
        '{"score":82,"errors":[{"type":"词汇|语法|表达","span":"译文片段","suggestion":"建议","explanation":"中文解释"}],'
        '"reference":"参考译文","keyPoints":["要点1","要点2"]}；\n'
        f"练习难度：{difficulty}。"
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
        "incomplete": False,
    }


def _is_refusal(text: str) -> bool:
    """保守拒答判定：归一化后整句等于模板，或很短且以模板开头（如 "i don't know."）。"""
    norm = _norm_text(text)
    if not norm:
        return False
    if norm in _REFUSAL_FULL:
        return True
    return len(norm) <= 25 and norm.startswith(_REFUSAL_PREFIX)


def _tokens(text: str) -> list[str]:
    """英文按词、中文按单字切分（用于相似度兜底）。"""
    raw = _PUNCT_RE.sub(" ", (text or "").lower())
    words = [w for w in raw.split() if w]
    if any(re.search(r"[\u4e00-\u9fff]", w) for w in words):
        return [ch for ch in _PUNCT_RE.sub("", text or "") if ch.strip()]
    return words


def _overlap_ratio(text: str, reference: str) -> float:
    a = set(_tokens(text))
    b = set(_tokens(reference))
    if not a or not b:
        return 0.0
    return len(a & b) / max(1, len(b))


def _apply_sanity(result: dict[str, Any], text: str, source: str, reference: str) -> dict[str, Any]:
    """S3.5 服务端兜底（FIX-G3）：LLM 未遵守规则也生效。"""
    score = int(result.get("score") or 0)
    errors = list(result.get("errors") or [])
    incomplete = False
    reason = ""

    if _is_refusal(text) or _norm_text(text) == _norm_text(source) and bool(_norm_text(source)):
        score = min(score, 5)
        incomplete = True
        reason = "未完成翻译：请先完成原句翻译再提交"
    elif reference:
        ref_tokens = len(set(_tokens(reference)))
        out_tokens = len(set(_tokens(text)))
        ratio = _overlap_ratio(text, reference)
        if ref_tokens > 0 and (out_tokens < max(2, int(ref_tokens * 0.3)) or ratio < 0.15):
            score = min(score, 20)
            incomplete = True
            reason = "译文与原文意思无关，请对照原句重新翻译"
    elif not text.strip():
        score = 0
        incomplete = True
        reason = "未完成翻译"

    if not incomplete and score >= 90 and errors:
        score = min(score, 60)

    result["score"] = max(0, min(100, score))
    result["incomplete"] = bool(incomplete or result.get("incomplete") is True)
    if incomplete:
        # 保证错误列表里出现"未完成翻译"说明（仅当 LLM 未给错误点时补充）
        has_note = any("未完成翻译" in (e.get("explanation") or "") or "未完成翻译" in (e.get("type") or "") for e in errors)
        if not has_note:
            errors.append({"type": "表达", "span": (text or "")[:60], "suggestion": "", "explanation": reason})
    result["errors"] = errors[:8]
    return result


@router.post("/correct")
def correct(body: CorrectBody):
    cfg = app_config.load_config()
    if not llm.is_configured(cfg):
        raise HTTPException(status_code=400, detail="未配置 LLM：请到 设置→模型 配置")
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="text 不能为空")
    if body.type == "translation":
        source = (body.source or "").strip()
        if not source:
            raise HTTPException(status_code=400, detail="缺少原句 source：翻译批改需提供被翻译的原句")
        reference = (body.reference or "").strip()
        direction = body.direction if body.direction in ("zh2en", "en2zh") else "zh2en"
        difficulty = body.difficulty if body.difficulty in ("cet4", "cet6", "ky") else "cet6"
        prompt = _translation_prompt(source, text, reference, direction, difficulty)
    else:
        prompt = _chat_prompt(text)
    try:
        raw = llm.chat_once(cfg, [{"role": "user", "content": prompt}], temperature=0.2, timeout=90.0)
    except llm.LlmError as exc:
        raise HTTPException(status_code=502, detail=f"纠错服务不可用：{exc}") from exc
    data = _extract_json(raw)
    if data is None:
        raise HTTPException(status_code=502, detail="纠错服务返回格式异常")
    if body.type == "translation":
        return _apply_sanity(_normalize_translation(data), text, source, reference)
    return _normalize_chat(data)
