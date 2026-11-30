"""FastAPI 入口：S0 /api/health + S2 听力接口（计划 T0.3/T0.5、09-S2 §5）。

后续阶段在此注册对话/语音等业务接口（蓝图 §十）。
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
from .routers import align, clips, cut, download, materials, search, transcribe, translate

APP_NAME = "Chinese-English Talker"
APP_VERSION = "0.2.0"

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
    yield
    logger.info("后端退出")


app = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=app_config.load_config()["server"]["cors_origins"],
    allow_methods=["*"],
    allow_headers=["*"],
)

for _module in (transcribe, align, cut, clips, materials, search, download, translate):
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
