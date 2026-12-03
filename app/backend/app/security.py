"""S6.6 安全基础设施（纯函数，便于单测）：lan 模式、来源判定、令牌校验、路径/可执行白名单。

设计（见 WorkLog/Logs/S6.6/00-决策记录.md §3.3）：
- **默认零暴露**：未开 lan 时前端只绑 127.0.0.1、后端只绑 127.0.0.1，局域网设备不可达；
- **令牌**：lan 模式（`CET_LAN=1` 或 `server.lan_mode`）下，**非本机来源**必须携带
  `X-Auth-Token`（或 `?token=`，供 `<audio>` 这类无法自定义头的请求使用）；
- **信任边界**：`X-Real-IP` 仅在直连 peer 为回环（即本机 vite 代理）时采信，
  LAN 客户端伪造 `X-Real-IP: 127.0.0.1` 无效；
- **路径白名单**：llama-server 可执行文件与 open_folder/probe 目录限制在允许根内。
"""
from __future__ import annotations

import hmac
import ipaddress
import os
import secrets
from pathlib import Path
from typing import Any

# 回环/测试客户端的名字（Starlette TestClient 的 client.host 为 "testclient"）
_LOOPBACK_NAMES = {"localhost", "testclient"}

# 引擎可执行文件名（SEC-03：只允许 llama-server；其它任意 exe 一律拒绝）
_EXE_PREFIX = "llama-server"


def env_lan() -> bool:
    """环境变量是否要求 lan 模式（由 dev.ps1/dev.bat 注入 CET_LAN=1）。"""
    return str(os.environ.get("CET_LAN", "")).strip().lower() in {"1", "true", "yes", "on"}


def lan_mode(cfg: dict[str, Any] | None = None) -> bool:
    """是否 lan（局域网）模式：环境变量优先，其次 config.server.lan_mode。"""
    if env_lan():
        return True
    server = (cfg or {}).get("server")
    return bool(isinstance(server, dict) and server.get("lan_mode"))


def is_loopback(ip: str | None) -> bool:
    """是否本机回环来源。"""
    value = str(ip or "").strip().strip("[]")
    if not value:
        return False
    if value.lower() in _LOOPBACK_NAMES:
        return True
    try:
        return ipaddress.ip_address(value).is_loopback
    except ValueError:
        return False


def client_ip(request: Any) -> str:
    """真实来源 IP：直连 peer 为回环时采信 X-Real-IP（vite 代理注入），否则用 peer 本身。"""
    peer = str(getattr(getattr(request, "client", None), "host", "") or "").strip()
    forwarded = ""
    try:
        forwarded = str(request.headers.get("x-real-ip") or "").split(",")[0].strip()
    except (AttributeError, TypeError):
        forwarded = ""
    if forwarded and is_loopback(peer):
        return forwarded
    return peer


def token_ok(request: Any, expected: str) -> bool:
    """请求是否携带正确令牌（缺省配置 token 时视为不启用）。"""
    expected = str(expected or "").strip()
    if not expected:
        return True
    supplied = ""
    try:
        supplied = request.headers.get("x-auth-token") or request.query_params.get("token") or ""
    except (AttributeError, TypeError):
        supplied = ""
    supplied = str(supplied).strip()
    if not supplied:
        return False
    return hmac.compare_digest(supplied, expected)


def new_token() -> str:
    """生成 32 位十六进制访问令牌。"""
    return secrets.token_hex(16)


def exe_name_ok(path: str | Path) -> bool:
    """可执行文件名是否为 llama-server（SEC-03）。"""
    name = Path(str(path or "")).name.lower()
    return name.startswith(_EXE_PREFIX)


def _backend_dir() -> Path:
    return Path(__file__).resolve().parent.parent


def _exists_dir(path: Path) -> bool:
    try:
        return path.is_dir()
    except OSError:
        return False


def allowed_roots(cfg: dict[str, Any] | None = None) -> list[Path]:
    """lan 模式允许的路径根（引擎目录 / 模型目录 / ASR 目录 / 素材库 / config 追加）。

    S6.7（FIX-Q7）：改为配置驱动——`security.allowed_roots`（列表）追加到内置默认；
    内置默认只保留**真实存在**的目录（后端目录始终保留），不再硬编码不存在的路径。
    """
    cfg = cfg or {}
    roots: list[Path] = []
    builtin_candidates: list[Path] = [
        _backend_dir(),
        Path("D:/llamacpp"),
        Path(os.environ.get("LOCALAPPDATA", "")) / "llamacpp",
    ]
    for candidate in builtin_candidates:
        if candidate == _backend_dir() or _exists_dir(candidate):
            roots.append(candidate)
    # S6.7：config 追加（security.allowed_roots）
    security = cfg.get("security") if isinstance(cfg.get("security"), dict) else {}
    for value in ((security or {}).get("allowed_roots") or []):
        text = str(value or "").strip()
        if text:
            roots.append(Path(text))
    res = cfg.get("resources") if isinstance(cfg.get("resources"), dict) else {}
    for key in ("llm_model_dir", "asr_model_dir"):
        value = str((res or {}).get(key) or "").strip()
        if value:
            roots.append(Path(value))
    asr = cfg.get("asr") if isinstance(cfg.get("asr"), dict) else {}
    for value in ((asr or {}).get("models") or {}).values():
        if value:
            roots.append(Path(str(value)))
    listen = cfg.get("listen") if isinstance(cfg.get("listen"), dict) else {}
    library = str((listen or {}).get("library_root") or "library")
    roots.append(Path(library) if Path(library).is_absolute() else _backend_dir() / library)

    out: list[Path] = []
    seen: set[str] = set()
    for root in roots:
        try:
            resolved = root.expanduser().resolve()
        except (OSError, RuntimeError):
            continue
        key = str(resolved).lower()
        if key and key not in seen:
            seen.add(key)
            out.append(resolved)
    return out


def path_allowed(cfg: dict[str, Any] | None, path: str | Path) -> bool:
    """路径是否位于允许根内（lan 模式下用于 llama 启动 / 打开目录 / 探测）。"""
    try:
        target = Path(str(path)).expanduser().resolve()
    except (OSError, RuntimeError):
        return False
    for root in allowed_roots(cfg):
        try:
            if target == root or target.is_relative_to(root):
                return True
        except (OSError, RuntimeError):
            continue
    return False
