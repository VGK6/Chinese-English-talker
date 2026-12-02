"""S6.6 安全设置 API：lan 模式/令牌状态 + 生成访问令牌（仅本机可调）。

GET  /api/settings/security   当前模式、是否已设置令牌、限流阈值
POST /api/settings/token      生成并保存 32hex 访问令牌（仅本机来源；返回明文一次）
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request

from .. import config as app_config
from ..security import client_ip, is_loopback, lan_mode, new_token

router = APIRouter()


@router.get("/settings/security")
def security_status():
    cfg = app_config.load_config()
    server = cfg.get("server") if isinstance(cfg.get("server"), dict) else {}
    server = server or {}
    try:
        limit = int(server.get("rate_limit_per_min", 120))
    except (TypeError, ValueError):
        limit = 120
    return {
        "lan_mode": lan_mode(cfg),
        "token_set": bool(str(server.get("api_token") or "").strip()),
        "rate_limit_per_min": limit,
    }


@router.post("/settings/token")
def rotate_token(request: Request):
    """生成新令牌并写 config.json；仅本机来源可调用（LAN 成员不能自助换令牌）。"""
    if not is_loopback(client_ip(request)):
        raise HTTPException(status_code=403, detail="仅本机可生成访问令牌")
    cfg = app_config.load_config()
    server = dict(cfg.get("server") or {})
    token = new_token()
    server["api_token"] = token
    cfg["server"] = server
    app_config.save_config(cfg)
    # 让中间件立即读到新令牌
    from ..middleware import reset_config_cache

    reset_config_cache()
    return {"ok": True, "token": token}
