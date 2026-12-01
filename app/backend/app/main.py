"""FastAPI 入口：S0 /api/health + S2 听力接口 + S3 对话/纠错/RAG/模型管理（计划 T0.3/T0.5/09-S2/10-S3）。

后续阶段在此注册语音等业务接口（蓝图 §十）。
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncIterator, Dict

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import config as app_config
from .db import DB_PATH, init_db
from .logging import setup_logging
from .routers import align, asr, chat, clips, correct, cut, download, materials, models, rag, search, transcribe, translate, tts
from .services import llama_server

APP_NAME = "Chinese-English Talker"
APP_VERSION = "0.6.0"

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    setup_logging()
    init_db()
    logger.info(
        "后端启动：%s v%s | 配置=%s | 数据库=%s",
        APP_NAME,
        APP_VERSION,
        app_config.CONFIG_PATH,
        DB_PATH,
    )
    try:
        yield
    finally:
        llama_server.cleanup_on_exit()
        logger.info("后端退出")


app = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=lifespan)

# S6：放行 Capacitor WebView 源（手机局域网访问 PC 后端；PC 浏览器源仍来自 config.json）
_cors_origins = list(app_config.load_config()["server"]["cors_origins"])
for _origin in ("http://localhost", "https://localhost", "capacitor://localhost"):
    if _origin not in _cors_origins:
        _cors_origins.append(_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

for _module in (transcribe, align, cut, clips, materials, search, download, translate, chat, correct, rag, models, asr, tts):
    app.include_router(_module.router, prefix="/api")


@app.get("/api/health")
def health() -> Dict[str, object]:
    """健康检查：前端顶栏状态点数据源（计划 §5）。"""
    return {
        "ok": True,
        "app": APP_NAME,
        "version": APP_VERSION,
        "time": datetime.now(timezone.utc).isoformat(),
    }
