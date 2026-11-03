"""翻译（OpenAI 兼容接口）：云端 API 与本地模型（llama.cpp / Ollama 等），译文缓存落盘（S2 复用）。"""
from __future__ import annotations

import json
from typing import Optional

from ..config import DATA_DIR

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
        return str((self.cfg.get("llm", {}) or {}).get("source", "cloud"))

    def _active(self) -> dict:
        llm = self.cfg.get("llm", {}) or {}
        return (llm.get("local", {}) or {}) if self.source() == "local" else (llm.get("cloud", {}) or {})

    def is_configured(self) -> bool:
        active = self._active()
        if self.source() == "local":
            return bool(active.get("base_url")) and bool(active.get("model"))
        return bool(active.get("api_key")) and bool(active.get("model"))

    def _get_client(self):
        active = self._active()
        key = (active.get("base_url"), active.get("api_key"))
        if self._client is None or self._client_key != key:
            from openai import OpenAI

            http_client = None
            try:  # 本地模型走直连，避免系统代理干扰；云端保留系统代理
                import httpx

                http_client = httpx.Client(trust_env=self.source() != "local")
            except Exception:  # noqa: BLE001
                http_client = None
            self._client = OpenAI(
                api_key=active.get("api_key") or "local",
                base_url=active.get("base_url") or None,
                http_client=http_client,
            )
            self._client_key = key
        return self._client

    def translate(self, lines: list[str]) -> list[str]:
        """把英文句子列表翻译成中文，返回等长列表。"""
        if not self.is_configured():
            raise RuntimeError(
                "未配置翻译 LLM：请先在 设置→对话 填写云端 API Key 或本地模型地址/模型名"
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
        active = self._active()
        model = active.get("model", "")
        client = self._get_client()
        prompt = (
            "Translate each English line below into natural, concise Chinese. "
            "Output ONLY the translations, one per line, in the same order, "
            "separated by the delimiter '|||'. Do not add numbering or any "
            "other text.\n\n" + "\n".join(texts)
        )
        try:
            resp = client.chat.completions.create(
                model=model,
                messages=[{"role": "user", "content": prompt}],
                temperature=0.2,
            )
            content = resp.choices[0].message.content or ""
            parts = [p.strip() for p in content.split(_DELIM)]
            if len(parts) == len(texts):
                return parts
        except Exception:  # noqa: BLE001
            pass
        return [self._translate_one(t, model, client) for t in texts]

    def _translate_one(self, text: str, model: str, client) -> str:
        resp = client.chat.completions.create(
            model=model,
            messages=[{"role": "user",
                       "content": "Translate this English sentence into "
                                  f"natural Chinese. Output only the Chinese: {text}"}],
            temperature=0.2,
        )
        return (resp.choices[0].message.content or "").strip()
