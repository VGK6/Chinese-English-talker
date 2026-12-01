"""翻译（OpenAI 兼容接口）：云端 API 与本地模型（llama.cpp / Ollama），译文缓存落盘（S2 复用；S3 统一来源解析）。"""
from __future__ import annotations

import json
from typing import Optional

from ..config import DATA_DIR, resolve_llm

_CACHE_PATH = DATA_DIR / "translation_cache.json"
_DELIM = "|||"


class Translator:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self._client = None
        self._client_key = None
        self._cache = self._load_cache()

    @staticmethod
    def _load_cache() -> dict:
        if _CACHE_PATH.exists():
            try:
                return json.loads(_CACHE_PATH.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                pass
        return {}

    def _save_cache(self) -> None:
        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            _CACHE_PATH.write_text(json.dumps(self._cache, ensure_ascii=False), encoding="utf-8")
        except OSError:
            pass

    def source(self) -> str:
        return str(resolve_llm(self.cfg).get("source") or "cloud")

    def _active(self) -> dict:
        return resolve_llm(self.cfg)

    def is_configured(self) -> bool:
        active = self._active()
        if self.source() == "cloud":
            return bool(active.get("api_key")) and bool(active.get("model"))
        return bool(active.get("base_url")) and bool(active.get("model"))

    def _get_client(self):
        return None

    def translate(self, lines: list[str]) -> list[str]:
        """把英文句子列表翻译成中文，返回等长列表。"""
        if not self.is_configured():
            raise RuntimeError(
                "未配置翻译 LLM：请先在 设置→模型 填写云端 API Key 或本地模型地址/模型名"
            )
        results: list[Optional[str]] = [self._cache.get(ln.strip()) for ln in lines]
        missing = [(i, lines[i].strip()) for i, r in enumerate(results) if r is None]
        if missing:
            translated = self._batch_translate([t for _, t in missing])
            for (i, _), zh in zip(missing, translated):
                self._cache[lines[i].strip()] = zh
                results[i] = zh
            self._save_cache()
        return [r or "" for r in results]

    def _batch_translate(self, texts: list[str]) -> list[str]:
        from . import llm as llm_service

        prompt = (
            "Translate each English line below into natural, concise Chinese. "
            "Output ONLY the translations, one per line, in the same order, "
            "separated by the delimiter '|||'. Do not add numbering or any "
            "other text.\n\n" + "\n".join(texts)
        )
        try:
            content = llm_service.chat_once(self.cfg, [{"role": "user", "content": prompt}], temperature=0.2, timeout=90.0)
            parts = [p.strip() for p in content.split(_DELIM)]
            if len(parts) == len(texts):
                return parts
        except Exception:  # noqa: BLE001
            pass
        return [self._translate_one(t) for t in texts]

    def _translate_one(self, text: str) -> str:
        from . import llm as llm_service

        content = llm_service.chat_once(
            self.cfg,
            [{"role": "user", "content": "Translate this English sentence into natural Chinese. Output only the Chinese: " + text}],
            temperature=0.2,
            timeout=60.0,
        )
        return content.strip()
