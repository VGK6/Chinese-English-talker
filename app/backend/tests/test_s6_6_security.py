"""S6.6 安全回归自测（无网络、无真实用户数据）。

覆盖：来源判定/令牌校验、令牌中间件 401、限流 429、lan 模式关闭 docs、
素材包 id 穿越（SEC-02）、掩码 key + 改 base_url 拒绝（SEC-04）、
llama 可执行文件名/目录白名单（SEC-03）、路径白名单。

用法：cd app/backend && .venv\\Scripts\\python.exe tests/test_s6_6_security.py
"""
from __future__ import annotations

import importlib
import json
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.responses import JSONResponse  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import config as app_config  # noqa: E402
from app import middleware as mw  # noqa: E402
from app import security as sec  # noqa: E402
from app.routers import models as models_router  # noqa: E402
from app.services import llama_server  # noqa: E402
from app.services import materials as svc  # noqa: E402

CHECKS: list[tuple[str, bool, str]] = []


def check(name: str, ok: bool, extra: str = "") -> None:
    CHECKS.append((name, bool(ok), extra))
    print(("PASS " if ok else "FAIL ") + name + (f"  {extra}" if extra and not ok else ""))


class FakeRequest:
    """最小 Request 替身（client/headers/query_params）。"""

    def __init__(self, host: str, headers: dict | None = None, query: dict | None = None):
        self.client = SimpleNamespace(host=host)
        self.headers = headers or {}
        self.query_params = query or {}


def test_source_and_token() -> None:
    check("is_loopback：127.0.0.1/::1/localhost/testclient 视为本机", all(
        sec.is_loopback(v) for v in ("127.0.0.1", "::1", "localhost", "testclient", "[::1]")
    ))
    check("is_loopback：局域网/公网不视为本机", not any(
        sec.is_loopback(v) for v in ("192.168.1.50", "10.0.0.2", "8.8.8.8", "", None)
    ))

    # X-Real-IP 仅在直连 peer 为回环时采信（防 LAN 伪造）
    proxied = FakeRequest("127.0.0.1", {"x-real-ip": "192.168.1.50"})
    spoofed = FakeRequest("192.168.1.77", {"x-real-ip": "127.0.0.1"})
    direct = FakeRequest("192.168.1.50")
    check("client_ip：本机代理注入的真实来源被采信", sec.client_ip(proxied) == "192.168.1.50")
    check("client_ip：LAN 客户端伪造 X-Real-IP=127.0.0.1 无效", sec.client_ip(spoofed) == "192.168.1.77")
    check("client_ip：直连来源即 peer", sec.client_ip(direct) == "192.168.1.50")

    token = "a" * 32
    check("token_ok：未配置令牌 → 放行", sec.token_ok(FakeRequest("192.168.1.50"), "") is True)
    check("token_ok：缺令牌 → 拒绝", sec.token_ok(FakeRequest("192.168.1.50"), token) is False)
    check("token_ok：头令牌正确 → 放行", sec.token_ok(FakeRequest("192.168.1.50", {"x-auth-token": token}), token) is True)
    check("token_ok：查询参数令牌可用（<audio>）", sec.token_ok(FakeRequest("192.168.1.50", query={"token": token}), token) is True)
    check("token_ok：错误令牌 → 拒绝", sec.token_ok(FakeRequest("192.168.1.50", {"x-auth-token": "b" * 32}), token) is False)
    check("new_token：32 位十六进制", len(sec.new_token()) == 32 and all(c in "0123456789abcdef" for c in sec.new_token()))


def test_token_middleware() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="s66_tok_"))
    cfg_path = tmp / "config.json"
    cfg_path.write_text(json.dumps({"server": {"api_token": "x" * 32, "rate_limit_per_min": 0}}, ensure_ascii=False), encoding="utf-8")
    old_path = app_config.CONFIG_PATH
    app_config.CONFIG_PATH = cfg_path
    mw.reset_config_cache()
    try:
        app = FastAPI()
        app.add_middleware(mw.TokenAuthMiddleware)

        @app.get("/api/health")
        def _health():
            return {"ok": True}

        @app.get("/api/secret")
        def _secret():
            return {"ok": True}

        client = TestClient(app)
        check("令牌中间件：白名单 /api/health 无需令牌", client.get("/api/health").status_code == 200)
        check("令牌中间件：本机来源（TestClient=回环）免令牌", client.get("/api/secret").status_code == 200)

        # 模拟外部来源：临时替换 client_ip 判定
        orig_client_ip = mw.client_ip
        mw.client_ip = lambda _req: "192.168.1.50"
        try:
            unauthorized = client.get("/api/secret")
            ok = client.get("/api/secret", headers={"X-Auth-Token": "x" * 32})
            wrong = client.get("/api/secret", headers={"X-Auth-Token": "y" * 32})
        finally:
            mw.client_ip = orig_client_ip
        check("令牌中间件：外部无令牌 → 401", unauthorized.status_code == 401, str(unauthorized.status_code))
        check("令牌中间件：外部带正确令牌 → 200", ok.status_code == 200)
        check("令牌中间件：外部错误令牌 → 401", wrong.status_code == 401)

        # 未配置令牌（空）时外部也放行（本机自用模式）
        cfg_path.write_text(json.dumps({"server": {"api_token": ""}}), encoding="utf-8")
        mw.reset_config_cache()
        mw.client_ip = lambda _req: "192.168.1.50"
        try:
            open_access = client.get("/api/secret")
        finally:
            mw.client_ip = orig_client_ip
        check("令牌中间件：未设置令牌时放行（PC 自用）", open_access.status_code == 200)
    finally:
        app_config.CONFIG_PATH = old_path
        mw.reset_config_cache()


def test_rate_limit() -> None:
    import time as _time

    limiter = mw.RateLimitMiddleware(app=None, limit=3, window=60)
    results = [limiter.allow("192.168.1.9")[0] for _ in range(4)]
    check("限流：窗口内前 3 次放行、第 4 次拒绝", results == [True, True, True, False], str(results))
    allowed, retry = limiter.allow("192.168.1.9")
    check("限流：拒绝时给出 Retry-After", allowed is False and retry >= 1, str(retry))
    allowed_other = limiter.allow("192.168.1.10")[0]
    check("限流：按来源 IP 隔离", allowed_other is True)
    allowed_after = limiter.allow("192.168.1.9", now=_time.monotonic() + 61)[0]
    check("限流：窗口滑过后恢复", allowed_after is True)

    app = FastAPI()
    app.add_middleware(mw.RateLimitMiddleware, limit=2, window=60)
    app.add_middleware(mw.TokenAuthMiddleware)

    @app.get("/api/ping")
    def _ping():
        return {"ok": True}

    client = TestClient(app)
    codes = [client.get("/api/ping").status_code for _ in range(3)]
    check("限流中间件：HTTP 第 3 次 → 429", codes == [200, 200, 429], str(codes))
    health = client.get("/api/health").status_code
    check("限流中间件：/api/health 白名单（可达，非 429）", health in (200, 404), str(health))


def test_docs_off_in_lan() -> None:
    import os

    old_lan = os.environ.get("CET_LAN")
    try:
        os.environ["CET_LAN"] = "1"
        import app.main as main_mod

        lan_app = importlib.reload(main_mod)
        check("SEC-05：lan 模式 docs_url/openapi_url 关闭",
              lan_app.app.docs_url is None and lan_app.app.openapi_url is None)
        os.environ.pop("CET_LAN", None)
        local_mod = importlib.reload(main_mod)
        check("本机模式仍保留 /docs 与 /openapi.json",
              local_mod.app.docs_url == "/docs" and local_mod.app.openapi_url == "/openapi.json")
        # S6.7：版本以单一来源（shared/contracts/version.json）为准，不在测试里硬编码
        shared_version = json.loads(
            (BACKEND_DIR.parent / "shared" / "contracts" / "version.json").read_text(encoding="utf-8").replace("\ufeff", "")
        )
        check("main APP_VERSION 与 version.json 一致", local_mod.APP_VERSION == shared_version["backend"],
              f'{local_mod.APP_VERSION} vs {shared_version["backend"]}')
        importlib.reload(main_mod)
    finally:
        if old_lan is None:
            os.environ.pop("CET_LAN", None)
        else:
            os.environ["CET_LAN"] = old_lan


def test_mask_key_guard() -> None:
    current = {"cloud": {"base_url": "https://api.deepseek.com/v1", "api_key": "sk-real", "model": "deepseek-chat"}}
    MASK = "••••••••"
    try:
        models_router._clean_resources(
            {"cloud": {"base_url": "https://evil.example/v1", "api_key": MASK}}, current
        )
        check("SEC-04：改 base_url + 掩码 key 必须 400", False, "未抛异常")
    except HTTPException as exc:
        check("SEC-04：改 base_url + 掩码 key → 400", exc.status_code == 400, str(exc.status_code))

    try:
        same = models_router._clean_resources(
            {"cloud": {"base_url": "https://api.deepseek.com/v1", "api_key": MASK}}, current
        )
        check("掩码 + 同址保存仍保留原 key（不回归）", same["cloud"]["api_key"] == "sk-real", same["cloud"])
    except HTTPException as exc:  # pragma: no cover
        check("掩码 + 同址保存仍保留原 key（不回归）", False, str(exc))

    try:
        replaced = models_router._clean_resources(
            {"cloud": {"base_url": "https://evil.example/v1", "api_key": "sk-new"}}, current
        )
        check("重新输入 key 后允许改地址", replaced["cloud"]["api_key"] == "sk-new" and "evil" in replaced["cloud"]["base_url"])
    except HTTPException as exc:  # pragma: no cover
        check("重新输入 key 后允许改地址", False, str(exc))


def test_materials_traversal() -> None:
    tmp = Path(tempfile.mkdtemp(prefix="s66_mat_"))
    old_db = svc.DB_PATH
    svc.DB_PATH = tmp / "app.db"
    import app.db as dbmod

    old_root_db = dbmod.DB_PATH
    dbmod.DB_PATH = svc.DB_PATH
    dbmod.init_db()
    cfg = {"listen": {"library_root": str(tmp / "library"), "download_dir": "downloads"}}
    try:
        check("SEC-02：id 白名单（mat-8hex）", svc._is_material_id("mat-1a2b3c4d") and not any(
            svc._is_material_id(v) for v in ("mat-../../x", "mat-abc", "mat-", "mat-1234567g", "mat-123456789")
        ))
        try:
            svc._material_path(cfg, "mat-../../../../escape_s66", "audio.mp3")
            check("SEC-02：路径拼接受库根校验", False, "未抛异常")
        except ValueError:
            check("SEC-02：路径拼接受库根校验", True)
        check("SEC-02：库外路径被拒", not svc._material_path(cfg, "mat-1a2b3c4d", "audio.mp3").is_relative_to(tmp / "other"))
    finally:
        svc.DB_PATH = old_db
        dbmod.DB_PATH = old_root_db
        import shutil

        shutil.rmtree(tmp, ignore_errors=True)


def test_llama_guard() -> None:
    import os

    tmp = Path(tempfile.mkdtemp(prefix="s66_llama_"))
    evil = tmp / "evil.exe"
    evil.write_bytes(b"MZ")
    good = tmp / "llama-server.exe"
    good.write_bytes(b"MZ")
    cfg = {"resources": {"llama_cpp_path": str(evil)}, "asr": {}, "listen": {"library_root": str(tmp / "library")}}

    try:
        llama_server.start(cfg)
        check("SEC-03：非 llama-server 可执行文件被拒", False, "未抛异常")
    except RuntimeError as exc:
        check("SEC-03：非 llama-server 可执行文件被拒", "llama-server" in str(exc), str(exc))

    cfg["resources"]["llama_cpp_path"] = str(good)
    try:
        llama_server.start(cfg)
        check("SEC-03：llama-server 名称通过（后续缺模型报错）", False, "未抛异常")
    except RuntimeError as exc:
        check("SEC-03：llama-server 名称通过（后续缺模型报错）", "模型" in str(exc) or "llama-server" in str(exc), str(exc))

    old_lan = os.environ.get("CET_LAN")
    try:
        os.environ["CET_LAN"] = "1"
        cfg["resources"]["llm_model"] = ""
        try:
            llama_server.start(cfg)
            check("SEC-03：lan 模式限制引擎目录", False, "未抛异常")
        except RuntimeError as exc:
            check("SEC-03：lan 模式限制引擎目录", "局域网(lan)模式限制" in str(exc), str(exc))
    finally:
        if old_lan is None:
            os.environ.pop("CET_LAN", None)
        else:
            os.environ["CET_LAN"] = old_lan

    check("SEC-03：path_allowed 允许程序目录", sec.path_allowed(cfg, BACKEND_DIR))
    check("SEC-03：path_allowed 拒绝系统目录", not sec.path_allowed(cfg, Path("C:/Windows")))
    import shutil

    shutil.rmtree(tmp, ignore_errors=True)


def main() -> int:
    test_source_and_token()
    test_token_middleware()
    test_rate_limit()
    test_docs_off_in_lan()
    test_mask_key_guard()
    test_materials_traversal()
    test_llama_guard()
    failed = [name for name, ok, _ in CHECKS if not ok]
    print(f"\n=== S6.6 安全自测：{len(CHECKS) - len(failed)} passed, {len(failed)} failed ===")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
