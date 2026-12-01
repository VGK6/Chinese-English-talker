"""对话 API（S3 · T3.1/T3.3/T3.8）：SSE 流式对话 + 会话持久化 + 引用 + AI 练习题。

POST /api/chat         {messages, system_prompt?, scene?, targets?, conversation_id?} → SSE 流
GET  /api/conversations?scene=       历史会话列表
GET  /api/conversations/{id}         会话详情（含消息）
POST /api/practice/next {direction, difficulty} → 一道练习题（LLM 生成，失败 502 由前端回退题库）
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .. import config as app_config
from ..db import DB_PATH
from ..services import llm, rag

router = APIRouter()

MAX_CONTEXT_MESSAGES = 20  # 最近 10 轮


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatBody(BaseModel):
    messages: list[ChatMessage] = []
    system_prompt: str | None = None
    scene: str | None = None
    targets: list[str] | None = None
    conversation_id: str | None = None


class PracticeBody(BaseModel):
    direction: str = "zh2en"  # zh2en | en2zh
    difficulty: str = "cet6"  # cet4 | cet6 | ky


def _ensure_conversation(conn: sqlite3.Connection, conversation_id: str | None, scene: str | None, first_text: str) -> str:
    if conversation_id:
        row = conn.execute("SELECT id FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
        if row:
            conn.execute("UPDATE conversations SET updated_at = ? WHERE id = ?", (_now(), conversation_id))
            conn.commit()
            return conversation_id
    cid = conversation_id or uuid.uuid4().hex[:12]
    title = (first_text.strip().splitlines()[0] if first_text and first_text.strip() else "新会话")[:40]
    now = _now()
    conn.execute(
        "INSERT OR IGNORE INTO conversations (id, scene, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
        (cid, scene or "six", title, now, now),
    )
    conn.commit()
    return cid


def _save_message(conn: sqlite3.Connection, conversation_id: str, role: str, text_en: str, text_zh: str = "") -> None:
    conn.execute(
        "INSERT INTO messages (conversation_id, role, text_en, text_zh, created_at) VALUES (?, ?, ?, ?, ?)",
        (conversation_id, role, text_en, text_zh, _now()),
    )
    conn.commit()


def _build_prompt(body: ChatBody, cfg: dict[str, Any]) -> tuple[list[dict[str, str]], list[dict[str, Any]]]:
    """组装 system prompt（场景 + 目标词 + RAG 引用）与消息列表（最近 10 轮）。"""
    system = (body.system_prompt or "").strip()
    if body.targets:
        words = "、".join(str(w) for w in body.targets[:20])
        system += f"\n\n【本轮目标词】请自然引导用户使用以下已学词（每次回复用到 3~6 个即可）：{words}。"
    user_texts = [m.content for m in body.messages if m.role == "user"]
    hits: list[dict[str, Any]] = []
    if user_texts:
        try:
            hits = rag.query(cfg, user_texts[-1], 3)
        except Exception:  # noqa: BLE001
            hits = []
    if hits:
        lines = "\n".join(f"- {h['text']}（来源：{h['source']}）" for h in hits)
        system += f"\n\n【可引用素材原句（相关时自然引用，不要逐字罗列）】\n{lines}"
    messages: list[dict[str, str]] = []
    if system:
        messages.append({"role": "system", "content": system})
    history = [m for m in body.messages if m.role in ("user", "assistant")][-MAX_CONTEXT_MESSAGES:]
    messages.extend({"role": m.role, "content": m.content} for m in history)
    return messages, hits


def _sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


@router.post("/chat")
def chat(body: ChatBody):
    cfg = app_config.load_config()
    if not llm.is_configured(cfg):
        raise HTTPException(status_code=400, detail="未配置 LLM：请到 设置→模型 选择来源并填写服务地址/模型")
    if not body.messages:
        raise HTTPException(status_code=400, detail="messages 不能为空")
    messages, hits = _build_prompt(body, cfg)
    last_user = body.messages[-1].content if body.messages else ""
    conversation_id = None
    conn = _connect()
    try:
        conversation_id = _ensure_conversation(conn, body.conversation_id, body.scene, last_user)
        _save_message(conn, conversation_id, "user", last_user)
    finally:
        conn.close()

    def gen():
        yield _sse("meta", {"conversationId": conversation_id})
        if hits:
            yield _sse("refs", {"hits": hits})
        full: list[str] = []
        try:
            for delta in llm.stream_chat(cfg, messages):
                full.append(delta)
                yield _sse("delta", {"delta": delta})
        except llm.LlmError as exc:
            yield _sse("error", {"message": str(exc)})
        except Exception as exc:  # noqa: BLE001
            yield _sse("error", {"message": f"对话失败：{exc}"})
        text = "".join(full).strip()
        if text:
            c2 = _connect()
            try:
                _save_message(c2, conversation_id, "assistant", text)
            finally:
                c2.close()
        yield _sse("done", {"text": text})

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/conversations")
def conversations(scene: str | None = Query(default=None), limit: int = Query(default=20, ge=1, le=100)):
    conn = _connect()
    try:
        if scene:
            rows = conn.execute(
                "SELECT id, scene, title, created_at, updated_at FROM conversations WHERE scene = ? ORDER BY updated_at DESC LIMIT ?",
                (scene, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, scene, title, created_at, updated_at FROM conversations ORDER BY updated_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
    finally:
        conn.close()
    return {"conversations": [dict(r) for r in rows]}


@router.get("/conversations/{conversation_id}")
def conversation_detail(conversation_id: str):
    conn = _connect()
    try:
        conv = conn.execute(
            "SELECT id, scene, title, created_at, updated_at FROM conversations WHERE id = ?",
            (conversation_id,),
        ).fetchone()
        if not conv:
            raise HTTPException(status_code=404, detail="会话不存在")
        rows = conn.execute(
            "SELECT id, role, text_en, text_zh, audio_path, created_at FROM messages WHERE conversation_id = ? ORDER BY id ASC",
            (conversation_id,),
        ).fetchall()
    finally:
        conn.close()
    return {"conversation": dict(conv), "messages": [dict(r) for r in rows]}


@router.post("/practice/next")
def practice_next(body: PracticeBody):
    """AI 换题：LLM 生成一道翻译练习题（失败 502，前端回退内置题库）。"""
    cfg = app_config.load_config()
    if not llm.is_configured(cfg):
        raise HTTPException(status_code=400, detail="未配置 LLM：请到 设置→模型 配置")
    direction = body.direction if body.direction in ("zh2en", "en2zh") else "zh2en"
    difficulty = body.difficulty if body.difficulty in ("cet4", "cet6", "ky") else "cet6"
    if direction == "zh2en":
        prompt = (
            "你是一名英语六级/考研翻译出题老师。随机生成一道【中译英】练习题，"
            f"难度：{difficulty}。只输出 JSON（不要代码块），格式："
            '{"source":"中文原句（30~60字，学术/社会/科技/教育话题之一）",'
            '"reference":"高质量英文参考译文","keyPoints":["考点词1","考点词2","考点词3"]}'
        )
    else:
        prompt = (
            "你是一名英语六级/考研翻译出题老师。随机生成一道【英译中】练习题，"
            f"难度：{difficulty}。只输出 JSON（不要代码块），格式："
            '{"source":"英文原句（25~50词）","reference":"高质量中文参考译文","keyPoints":["考点1","考点2","考点3"]}'
        )
    try:
        text = llm.chat_once(cfg, [{"role": "user", "content": prompt}], temperature=1.0, timeout=60.0)
    except llm.LlmError as exc:
        raise HTTPException(status_code=502, detail=f"AI 换题失败：{exc}") from exc
    data = _extract_json(text)
    if not isinstance(data, dict) or not data.get("source"):
        raise HTTPException(status_code=502, detail="AI 换题失败：模型返回格式异常")
    return {
        "source": str(data.get("source")),
        "reference": str(data.get("reference") or ""),
        "keyPoints": [str(p) for p in (data.get("keyPoints") or [])][:6],
        "direction": direction,
        "difficulty": difficulty,
    }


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
