"""全网搜索：搜索源抽象 + Internet Archive / DuckDuckGo / CET通 / SearXNG（迁移自 out-resources/English）。"""
from __future__ import annotations

import re
from urllib.parse import quote, unquote

import requests

from .models import SearchResult

_AUDIO_EXTS = (".mp3", ".ogg", ".oga", ".flac", ".m4a", ".wav", ".aac", ".opus", ".wma")
_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
       "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")


def http_session(cfg: dict) -> requests.Session:
    s = requests.Session()
    s.headers["User-Agent"] = _UA
    scfg = cfg.get("search", {}) or {}
    proxy = (scfg.get("proxy") or "").strip()
    if proxy:
        s.proxies = {"http": proxy, "https": proxy}
    return s


def _to_float(v, default=0.0):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def _to_int(v, default=0):
    try:
        return int(v)
    except (TypeError, ValueError):
        return default


class SearchProvider:
    name = "base"

    def __init__(self, cfg=None):
        self.cfg = cfg or {}

    def search(self, query: str, limit: int, session: requests.Session) -> list:
        raise NotImplementedError


class InternetArchiveProvider(SearchProvider):
    name = "Internet Archive"
    SEARCH_URL = "https://archive.org/advancedsearch.php"
    METADATA_URL = "https://archive.org/metadata/{ident}"

    def search(self, query, limit, session):
        params = {
            "q": f"mediatype:audio {query}",
            "fl[]": ["identifier", "title", "downloads"],
            "rows": max(1, limit),
            "page": 1,
            "output": "json",
            "sort[]": "downloads desc",
        }
        r = session.get(self.SEARCH_URL, params=params, timeout=(10, 30))
        r.raise_for_status()
        docs = r.json().get("response", {}).get("docs", [])
        results = []
        k = min(10, len(docs))
        for doc in docs[:k]:
            ident = doc.get("identifier", "")
            title = doc.get("title") or ident
            audio = self._best_audio(ident, session)
            if audio:
                name, fmt, length, size = audio
                results.append(SearchResult(
                    title=title, source=self.name,
                    page_url=f"https://archive.org/details/{ident}",
                    audio_url=f"https://archive.org/download/{ident}/{quote(name)}",
                    description="", format=fmt, duration_s=length, size=size,
                    is_direct=True, category="英文"))
            else:
                results.append(SearchResult(
                    title=title, source=self.name,
                    page_url=f"https://archive.org/details/{ident}",
                    audio_url="", is_direct=False))
        for doc in docs[k:]:
            ident = doc.get("identifier", "")
            results.append(SearchResult(
                title=doc.get("title") or ident, source=self.name,
                page_url=f"https://archive.org/details/{ident}",
                audio_url="", is_direct=False))
        return results

    def _best_audio(self, ident, session):
        try:
            meta = session.get(self.METADATA_URL.format(ident=ident), timeout=(10, 30)).json()
        except Exception:  # noqa: BLE001
            return None
        best = None
        for f in meta.get("files", []):
            name = f.get("name", "")
            low = name.lower()
            if not low.endswith(_AUDIO_EXTS):
                continue
            score = 0
            if low.endswith(".mp3"):
                score = 4
            elif low.endswith(".m4a") or low.endswith(".flac"):
                score = 3
            elif low.endswith(".ogg") or low.endswith(".oga"):
                score = 2
            elif low.endswith(".wav"):
                score = 1
            if "vbr" in (f.get("format") or "").lower():
                score += 1
            if best is None or score > best[0]:
                best = (score, name, f.get("format", ""),
                        _to_float(f.get("length")), _to_int(f.get("size")))
        if best is None:
            return None
        return best[1], best[2], best[3], best[4]


class DuckDuckGoProvider(SearchProvider):
    name = "DuckDuckGo"
    SEARCH_URL = "https://html.duckduckgo.com/html/"

    def search(self, query, limit, session):
        from bs4 import BeautifulSoup

        r = session.get(self.SEARCH_URL, params={"q": query}, timeout=(10, 30))
        r.raise_for_status()
        soup = BeautifulSoup(r.text, "html.parser")
        results = []
        for node in soup.select(".result")[:limit]:
            a = node.select_one("a.result__a")
            if not a:
                continue
            href = _resolve_ddg(a.get("href", ""))
            if not href:
                continue
            snip = node.select_one(".result__snippet")
            results.append(SearchResult(
                title=a.get_text(" ", strip=True), source=self.name,
                page_url=href, audio_url="",
                description=snip.get_text(" ", strip=True) if snip else "",
                is_direct=False))
        return results


class SearXNGProvider(SearchProvider):
    name = "SearXNG"

    def search(self, query, limit, session):
        searxng = (self.cfg.get("search", {}) or {}).get("searxng", {}) or {}
        base_url = (searxng.get("base_url") or "").rstrip("/")
        if not base_url:
            return []
        r = session.get(f"{base_url}/search", params={"q": query, "format": "json"}, timeout=(10, 30))
        r.raise_for_status()
        return [
            SearchResult(title=item.get("title") or item.get("url", ""), source=self.name,
                         page_url=item.get("url") or "",
                         description=(item.get("content") or "")[:200])
            for item in r.json().get("results", [])[:limit]
            if item.get("url")
        ]


_CET_IDS = [
    "2019_06_1", "2019_06_2", "2019_12_1", "2019_12_2",
    "2020_07_1", "2020_09_1", "2020_12_1", "2020_12_2",
    "2021_06_1", "2021_06_2", "2021_12_1", "2021_12_2",
    "2022_06_1", "2022_09_1", "2022_12_1", "2022_12_2",
    "2023_03_1", "2023_06_1", "2023_06_2", "2023_12_1", "2023_12_2",
    "2024_06_1", "2024_06_2", "2024_12_1", "2024_12_2",
    "2025_06_1", "2025_06_2", "2025_12_1", "2025_12_2",
]


class CETProvider(SearchProvider):
    name = "CET通"
    BASE = "https://www.cettong.cn/library"

    def search(self, query, limit, session):
        if not self._is_relevant(query):
            return []
        level = self._parse_level(query)
        year = self._parse_year(query)
        results = []
        for ident in reversed(_CET_IDS):
            y, m, s = ident.split("_")
            y, m = int(y), int(m)
            if year is not None and y != year:
                continue
            for lv in (("cet4", "cet6") if level is None else (level,)):
                results.append(self._make(lv, ident, y, m, s))
        return results[:limit]

    def _make(self, lv, ident, y, m, s):
        level_cn = "六级" if lv == "cet6" else "四级"
        return SearchResult(
            title=f"英语{level_cn}听力真题 {y}年{m}月 第{s}套",
            source=self.name,
            page_url=f"https://www.cettong.cn/library/{lv}/{ident}",
            audio_url=f"{self.BASE}/{lv}/{ident}/listening.mp3",
            description=f"{y}年{m}月英语{level_cn}听力真题音频（CET通，含试题/答案 PDF）",
            format="MP3", is_direct=True, category=f"{level_cn}/{y}年{m:02d}月")

    @staticmethod
    def _is_relevant(q):
        if re.search(r"四级|六级|cet|四六级|46级|真题", q, re.I):
            return True
        return bool(re.search(r"听力", q) and re.search(r"20\d\d", q))

    @staticmethod
    def _parse_level(q):
        if re.search(r"四六级|四、六级|46级", q, re.I):
            return None
        if re.search(r"六级|cet6|cet-6|6级", q, re.I):
            return "cet6"
        if re.search(r"四级|cet4|cet-4|4级", q, re.I):
            return "cet4"
        return None

    @staticmethod
    def _parse_year(q):
        m = re.search(r"(20\d\d)", q)
        return int(m.group(1)) if m else None


PROVIDERS = {
    "cet": CETProvider,
    "internet_archive": InternetArchiveProvider,
    "duckduckgo": DuckDuckGoProvider,
    "searxng": SearXNGProvider,
}


def search_all(query: str, cfg: dict, providers: list[str] | None = None) -> tuple[list[SearchResult], list[str]]:
    """依次调用搜索源并合并；单源失败不中断，全部失败抛明确中文错误。"""
    scfg = cfg.get("search", {}) or {}
    names = providers or scfg.get("providers", ["internet_archive", "duckduckgo"])
    limit = int(scfg.get("max_results", 20))
    session = http_session(cfg)
    results: list[SearchResult] = []
    errors: list[str] = []
    for name in names:
        cls = PROVIDERS.get(name)
        if cls is None:
            continue
        try:
            results.extend(cls(cfg).search(query, limit, session))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{cls.name}: {exc}")
    if not results and errors:
        raise RuntimeError("搜索失败：网络不可达或搜索源被限制。请检查「设置 → 搜索代理」。\n" + "；".join(errors))
    return results, errors


def _resolve_ddg(href: str) -> str:
    if "uddg=" in href:
        m = re.search(r"uddg=([^&]+)", href)
        if m:
            return unquote(m.group(1))
    if href.startswith("//"):
        return "https:" + href
    return href
