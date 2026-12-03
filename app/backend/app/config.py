"""配置：默认值 + 用户 config.json 合并保护（铁则 §12）。

- 新配置键只进 DEFAULT_CONFIG，旧用户配置不会因缺少新键而报错；
- 用户已有值不被默认值覆盖（默认值只做「缺什么补什么」）；
- 首次运行自动生成 backend/config.json 模板；
- 独立功能设置另存独立数据文件（铁则 §13），不塞进本文件。
"""
from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parent.parent
CONFIG_PATH = BACKEND_DIR / "config.json"
DATA_DIR = BACKEND_DIR / "data"
LOG_DIR = BACKEND_DIR / "logs"

DEFAULT_CONFIG: dict[str, Any] = {
    "app": {
        "name": "Chinese-English Talker",
        "version": "0.7.2",
    },
    "server": {
        "host": "127.0.0.1",
        "port": 8000,
        "cors_origins": [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
        # S6.6：lan 模式令牌（默认空=未启用；dev.bat lan 首次自动生成 32hex）
        "api_token": "",
        # S6.6：per-IP 限流（次/分钟；0=关闭）
        "rate_limit_per_min": 120,
        # S6.6：手动声明局域网模式（一般由 dev.bat lan 通过 CET_LAN=1 注入）
        "lan_mode": False,
    },
    # 命名空间占位（计划 T0.3）：llm / tts / asr / listen / search
    # TODO(0.8): 兼容期字段——S3 起由 resources.*（llm_source/cloud/base_url/...）取代，
    #            llm.* 仅用于旧配置回落（resolve_llm 内），0.8 版本将移除。
    "llm": {
        "source": "cloud",
        "cloud": {"base_url": "", "api_key": "", "model": ""},
        "local": {"base_url": "http://127.0.0.1:8080/v1", "model_dir": "", "model": ""},
    },
    "tts": {"engine": "edge-tts", "voice": "en-US-AriaNeural", "rate": 1.0},
    # S2：ASR（faster-whisper）——模型目录引用用户既有资源（不复制入库）
    "asr": {
        "engine": "faster-whisper",
        "models": {
            "small": r"D:\lm_mutiple_sessitive\asr\faster-whisper-small",
            "medium": r"D:\lm_mutiple_sessitive\asr\faster-whisper-medium",
        },
        "default_model": "small",
        # auto：检测到 GPU 且可用则用 GPU，否则 CPU 兜底（可强制 cpu / cuda）
        "device": "auto",
        "compute_type": "auto",
        "language": "en",
        "vad_filter": True,
    },
    "listen": {
        "library_root": "library",  # 相对 backend 目录
        "download_dir": "downloads",
        "default_speed": 1.0,
        "show_translation": True,
    },
    "search": {
        "providers": ["cet", "internet_archive", "duckduckgo"],
        "proxy": "",
        "max_results": 20,
        "searxng": {"base_url": ""},
    },
    # 空 = 使用 imageio-ffmpeg 自带二进制（venv 内，无 out-resources 依赖）
    "ffmpeg": {"path": ""},
    # S3（契约 E）：模型资源动态管理——打包分发默认空值，用户首次使用自动探测/手动选择
    "resources": {
        "llm_source": "cloud",
        "cloud": {
            "base_url": "https://api.deepseek.com/v1",
            "api_key": "",
            "model": "deepseek-chat",
        },
        "llama_cpp_path": "",
        "llm_model_dir": "",
        "llm_model": "",
        "llama_server_port": 8080,
        "ollama_base_url": "http://127.0.0.1:11434",
        "ollama_model": "",
        "asr_model_dir": "",
        "asr_model": "small",
    },
    # S6.7（FIX-Q7）：安全性配置（config 驱动；铁则 #12：新键进 DEFAULT_CONFIG）
    "security": {
        # lan 模式下允许「打开目录/扫描模型/启动引擎」的额外根目录（追加到内置默认）
        "allowed_roots": [],
    },
}


LLM_SOURCES = ("cloud", "llamacpp", "ollama")


def resources(cfg: dict[str, Any]) -> dict[str, Any]:
    """resources.* 命名空间（S3；缺失时返回空 dict，旧配置可安全降级）。"""
    value = cfg.get("resources")
    return value if isinstance(value, dict) else {}


def _legacy_llm_source(cfg: dict[str, Any]) -> str:
    """旧版 llm.source（cloud/local）映射到 S3 三来源。

    TODO(0.8): 旧版 llm.* 兼容期字段——仅在 resources.llm_source 缺失时回落；新配置请写 resources.*。
    """
    llm = cfg.get("llm") or {}
    source = str(llm.get("source") or "cloud")
    return "llamacpp" if source == "local" else "cloud"


def llm_source(cfg: dict[str, Any]) -> str:
    """当前 LLM 来源：resources.llm_source 优先，旧版 llm.source 回落。"""
    source = str(resources(cfg).get("llm_source") or "").strip()
    return source if source in LLM_SOURCES else _legacy_llm_source(cfg)


def resolve_llm(cfg: dict[str, Any]) -> dict[str, Any]:
    """解析当前生效的 LLM 连接参数：{source, base_url, api_key, model}。

    - cloud：resources.cloud（未配置时回落旧 llm.cloud）
    - llamacpp：OpenAI 兼容 http://127.0.0.1:<llama_server_port>/v1（未配置端口回落旧 llm.local.base_url）
    - ollama：<ollama_base_url>/v1
    """
    res = resources(cfg)
    legacy = cfg.get("llm") or {}
    source = llm_source(cfg)
    if source == "llamacpp":
        port = int(res.get("llama_server_port") or 8080)
        base = str(res.get("base_url") or "").strip() or f"http://127.0.0.1:{port}/v1"
        model = str(res.get("llm_model") or legacy.get("local", {}).get("model") or "").strip()
        return {"source": source, "base_url": base, "api_key": "", "model": model}
    if source == "ollama":
        base = str(res.get("ollama_base_url") or "http://127.0.0.1:11434").rstrip("/")
        return {
            "source": source,
            "base_url": f"{base}/v1",
            "api_key": "",
            "model": str(res.get("ollama_model") or "").strip(),
        }
    cloud = res.get("cloud") if isinstance(res.get("cloud"), dict) else {}
    cloud = {**((legacy.get("cloud") or {})), **cloud}
    return {
        "source": "cloud",
        "base_url": str(cloud.get("base_url") or "").strip(),
        "api_key": str(cloud.get("api_key") or "").strip(),
        "model": str(cloud.get("model") or "").strip(),
    }


def _deep_merge(base: dict, override: dict) -> dict:
    """override 覆盖 base；仅对 dict 递归，其余取 override 值。"""
    merged = copy.deepcopy(base)
    for key, value in override.items():
        if key in merged and isinstance(merged[key], dict) and isinstance(value, dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = copy.deepcopy(value)
    return merged


def load_config() -> dict[str, Any]:
    """读取 config.json（不存在则以默认值生成模板）。坏文件回退默认值，不抛异常。"""
    user: dict[str, Any] = {}
    if CONFIG_PATH.exists():
        try:
            parsed = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            user = parsed if isinstance(parsed, dict) else {}
        except (OSError, json.JSONDecodeError):
            user = {}
    cfg = _deep_merge(DEFAULT_CONFIG, user)
    if not CONFIG_PATH.exists():
        save_config(cfg)
    return cfg


def save_config(cfg: dict[str, Any]) -> None:
    CONFIG_PATH.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def resolve_path(value: str | Path, base: Path = BACKEND_DIR) -> Path:
    """相对路径基于 backend 目录解析；绝对路径原样返回。"""
    p = Path(value)
    return p if p.is_absolute() else base / p


def library_root(cfg: dict[str, Any]) -> Path:
    """素材库根目录（默认 backend/library）。"""
    return resolve_path((cfg.get("listen", {}) or {}).get("library_root", "library"))


def download_dir(cfg: dict[str, Any]) -> Path:
    """下载保存目录（默认 backend/library/downloads）。"""
    name = (cfg.get("listen", {}) or {}).get("download_dir", "downloads")
    return library_root(cfg) / name
