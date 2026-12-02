"""S6.6 安全中间件：令牌认证 + per-IP 限流（默认本机来源直接放行，PC 用户无感）。

顺序（main.py 注册时）：TokenAuth（内层）→ RateLimit（外层）→ CORS（最外层，保证 401/429 也带 CORS 头）。
"""
from __future__ import annotations

import time
from collections import deque
from typing import Deque

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from . import config as app_config
from .security import client_ip, is_loopback, token_ok

# 令牌校验白名单（健康检查用于手机「测试连接」；docs 路径放行以便 lan 模式直接返回 404 而不是 401）
TOKEN_WHITELIST = {"/api/health", "/docs", "/redoc", "/openapi.json"}
RATE_LIMIT_WHITELIST = {"/api/health"}

# 每次请求都读 config.json 太重：1 秒缓存（改配置后最多 1 秒生效）
_CONFIG_TTL = 1.0
_config_cache: dict[str, object] = {"at": 0.0, "cfg": {}}


def _cached_config() -> dict:
    now = time.monotonic()
    if now - float(_config_cache["at"] or 0.0) > _CONFIG_TTL:
        _config_cache["cfg"] = app_config.load_config()
        _config_cache["at"] = now
    return _config_cache["cfg"]  # type: ignore[return-value]


def reset_config_cache() -> None:
    """测试/配置变更后强制重新读取。"""
    _config_cache["at"] = 0.0
    _config_cache["cfg"] = {}


class TokenAuthMiddleware(BaseHTTPMiddleware):
    """lan 模式下：非本机来源必须携带正确访问令牌。"""

    async def dispatch(self, request: Request, call_next):
        if request.method == "OPTIONS" or request.url.path in TOKEN_WHITELIST:
            return await call_next(request)
        if is_loopback(client_ip(request)):
            return await call_next(request)
        cfg = _cached_config()
        server = cfg.get("server") if isinstance(cfg.get("server"), dict) else {}
        token = str((server or {}).get("api_token") or "").strip()
        if not token or token_ok(request, token):
            return await call_next(request)
        return JSONResponse(
            status_code=401,
            content={"detail": "访问令牌缺失或错误：请在 设置→连接 填写令牌（PC 上用 dev.bat lan 启动会打印令牌）"},
            headers={"WWW-Authenticate": "X-Auth-Token"},
        )


class RateLimitMiddleware(BaseHTTPMiddleware):
    """per-IP 滑动窗口限流（默认 120 次/分钟；`server.rate_limit_per_min`=0 关闭）。"""

    def __init__(self, app, limit: int | None = None, window: float = 60.0):
        super().__init__(app)
        self._hits: dict[str, Deque[float]] = {}
        self._limit = limit
        self._window = float(window)

    def reset(self) -> None:
        self._hits.clear()

    def _resolved_limit(self) -> int:
        if self._limit is not None:
            return int(self._limit)
        cfg = _cached_config()
        server = cfg.get("server") if isinstance(cfg.get("server"), dict) else {}
        try:
            return int((server or {}).get("rate_limit_per_min", 120))
        except (TypeError, ValueError):
            return 120

    def allow(self, ip: str, now: float | None = None) -> tuple[bool, int]:
        """返回 (是否放行, 建议 Retry-After 秒)；纯函数式便于单测。"""
        limit = self._resolved_limit()
        if limit <= 0:
            return True, 0
        stamp = time.monotonic() if now is None else float(now)
        bucket = self._hits.setdefault(ip or "unknown", deque())
        while bucket and stamp - bucket[0] > self._window:
            bucket.popleft()
        if len(bucket) >= limit:
            retry = max(1, int(self._window - (stamp - bucket[0])) + 1)
            return False, retry
        bucket.append(stamp)
        return True, 0

    async def dispatch(self, request: Request, call_next):
        if request.method == "OPTIONS" or request.url.path in RATE_LIMIT_WHITELIST:
            return await call_next(request)
        allowed, retry = self.allow(client_ip(request))
        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": "请求过于频繁，请稍后再试"},
                headers={"Retry-After": str(retry)},
            )
        return await call_next(request)
