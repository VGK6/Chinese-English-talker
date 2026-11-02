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
        "version": "0.1.0",
    },
    "server": {
        "host": "127.0.0.1",
        "port": 8000,
        "cors_origins": [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
        ],
    },
    # 命名空间占位（计划 T0.3）：llm / tts / asr / listen / search
    "llm": {
        "source": "cloud",
        "cloud": {"base_url": "", "api_key": "", "model": ""},
        "local": {"base_url": "http://127.0.0.1:8080/v1", "model_dir": "", "model": ""},
    },
    "tts": {"engine": "edge-tts", "voice": "", "rate": 1.0},
    "asr": {"engine": "faster-whisper", "model": "small", "device": "auto"},
    "listen": {"library_root": "library", "default_speed": 1.0, "show_translation": True},
    "search": {"providers": []},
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
