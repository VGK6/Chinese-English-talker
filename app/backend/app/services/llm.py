"""LLM 服务层（S3）：OpenAI 兼容接口，云端 / llama.cpp / Ollama 三来源。

- 使用标准库 urllib 直连（不依赖额外 HTTP SDK；本地 127.0.0.1 直连、云端走系统代理）；
- 支持非流式（chat_once）与 SSE 流式（stream_chat）；
- 未配置/请求失败 → 抛 LlmError（路由层转 400/502）。
"""
from __future__ import annotations

import json
import socket
import urllib.error
import urllib.request
from typing import Any, Iterator, Optional

from ..config import resolve_llm


class LlmError(RuntimeError):
    """LLM 不可用/未配置/请求失败。"""


def llm_settings(cfg: dict[str, Any]) -> dict[str, Any]:
    return resolve_llm(cfg)


def is_configured(cfg: dict[str, Any]) -> bool:
    cfg_llm = resolve_llm(cfg)
    source = cfg_llm["source"]
    base = cfg_llm.get("base_url") or ""
    model = cfg_llm.get("model") or ""
    if not base or not model:
        return False
    if source == "cloud" and not cfg_llm.get("api_key"):
        return False
    return True


def _endpoint(cfg: dict[str, Any]) -> tuple[str, dict[str, str]]:
    cfg_llm = resolve_llm(cfg)
    base = (cfg_llm.get("base_url") or "").rstrip("/")
    if not base:
        raise LlmError("未配置 LLM 服务地址：请到 设置→模型 填写")
    url = base + "/chat/completions"
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    api_key = cfg_llm.get("api_key") or ""
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    return url, headers


def _payload(cfg: dict[str, Any], messages: list[dict[str, str]], stream: bool, temperature: float, max_tokens: Optional[int] = None) -> dict[str, Any]:
    cfg_llm = resolve_llm(cfg)
    payload: dict[str, Any] = {
        "model": cfg_llm.get("model") or "",
        "messages": messages,
        "stream": stream,
        "temperature": temperature,
    }
    if max_tokens:
        payload["max_tokens"] = max_tokens
    return payload


def chat_once(cfg: dict[str, Any], messages: list[dict[str, str]], temperature: float = 0.3, timeout: float = 90.0) -> str:
    """非流式对话，返回完整文本。"""
    if not is_configured(cfg):
        raise LlmError("未配置 LLM：请先在 设置→模型 选择来源并填写服务地址/模型")
    url, headers = _endpoint(cfg)
    data = json.dumps(_payload(cfg, messages, stream=False, temperature=temperature), ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as exc:  # 服务端 4xx/5xx
        detail = _read_error(exc)
        raise LlmError(f"模型服务返回错误（HTTP {exc.code}）：{detail}") from exc
    except (urllib.error.URLError, socket.timeout, TimeoutError) as exc:
        raise LlmError(f"无法连接模型服务：{exc}") from exc
    except json.JSONDecodeError as exc:
        raise LlmError("模型服务返回内容不是合法 JSON") from exc
    try:
        return str(body["choices"][0]["message"]["content"] or "").strip()
    except (KeyError, IndexError, TypeError) as exc:
        raise LlmError("模型服务返回结构异常（缺少 choices）") from exc


def stream_chat(cfg: dict[str, Any], messages: list[dict[str, str]], temperature: float = 0.7, timeout: float = 300.0) -> Iterator[str]:
    """SSE 流式对话：逐段 yield 增量文本。"""
    if not is_configured(cfg):
        raise LlmError("未配置 LLM：请先在 设置→模型 选择来源并填写服务地址/模型")
    url, headers = _endpoint(cfg)
    data = json.dumps(_payload(cfg, messages, stream=True, temperature=temperature), ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={**headers, "Accept": "text/event-stream"}, method="POST")
    try:
        resp = urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as exc:
        detail = _read_error(exc)
        raise LlmError(f"模型服务返回错误（HTTP {exc.code}）：{detail}") from exc
    except (urllib.error.URLError, socket.timeout, TimeoutError) as exc:
        raise LlmError(f"无法连接模型服务：{exc}") from exc
    try:
        while True:
            raw = resp.readline()
            if not raw:
                break
            line = raw.decode("utf-8", "replace").strip()
            if not line or not line.startswith("data:"):
                continue
            chunk = line[len("data:"):].strip()
            if not chunk or chunk == "[DONE]":
                if chunk == "[DONE]":
                    break
                continue
            try:
                body = json.loads(chunk)
            except json.JSONDecodeError:
                continue
            try:
                delta = body["choices"][0].get("delta") or {}
            except (KeyError, IndexError, TypeError):
                continue
            content = delta.get("content")
            if content:
                yield str(content)
    finally:
        try:
            resp.close()
        except Exception:  # noqa: BLE001
            pass


def _read_error(exc: urllib.error.HTTPError) -> str:
    try:
        raw = exc.read().decode("utf-8", "replace")
    except Exception:  # noqa: BLE001
        return exc.reason if isinstance(exc.reason, str) else "请求失败"
    try:
        body = json.loads(raw)
        err = body.get("error") if isinstance(body, dict) else None
        if isinstance(err, dict):
            return str(err.get("message") or raw[:300])
        return str(body)[:300]
    except Exception:  # noqa: BLE001
        return raw[:300]
