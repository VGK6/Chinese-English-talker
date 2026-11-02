"""构建期数据管线：Qwerty Learner 词库 + ECDICT → 前端静态数据包（S1/F01）。

用法（在 app/backend/.venv 或任意 Python 3.11 下）：
    python app/scripts/build-dicts.py

读取：
    app/shared/data/dicts/CET4_T.json      （Qwerty Learner 词库，name/trans/usphone/ukphone）
    app/shared/data/dicts/CET6_T.json
    app/shared/data/dicts/KaoYan_2024.json
    app/shared/data/ecdict/ecdict.csv      （ECDICT，考纲标签过滤 cet4/cet6/ky）

产出（前端静态资源，供离线/首次加载）：
    app/frontend/public/dicts/manifest.json
    app/frontend/public/dicts/cet4.json
    app/frontend/public/dicts/cet6.json
    app/frontend/public/dicts/kaoyan.json

字段 = 契约 WordRecord（蓝图 §4.6）：
    word / phonetic_uk / phonetic_us / trans / pos / tags[] / freq
"""
from __future__ import annotations

import csv
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # app/
DICT_DIR = ROOT / "shared" / "data" / "dicts"          # 词库 JSON
ECDICT_CSV = ROOT / "shared" / "data" / "ecdict" / "ecdict.csv"
OUT_DIR = ROOT / "frontend" / "public" / "dicts"       # 前端静态包

DECKS = [
    {"id": "cet4", "name": "四级", "file": "CET4_T.json", "out": "cet4.json"},
    {"id": "cet6", "name": "六级", "file": "CET6_T.json", "out": "cet6.json"},
    {"id": "kaoyan", "name": "考研", "file": "KaoYan_2024.json", "out": "kaoyan.json"},
]

POS_PREFIXES = ("v.", "vt.", "vi.", "n.", "adj.", "adv.", "prep.", "conj.",
                "pron.", "num.", "int.", "art.", "aux.", "abbr.")


def load_dict(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, list):
        raise SystemExit(f"词库格式不支持：{path}")
    return data


def load_ecdict(path: Path) -> dict[str, dict]:
    """流式读取 ECDICT CSV（多行字段由 csv 模块处理），返回 lower(word) → row。"""
    if not path.exists():
        print(f"WARN: 未找到 {path}，将只使用词库数据（音标/标签/词频为空）", file=sys.stderr)
        return {}
    out: dict[str, dict] = {}
    with path.open(encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            word = (row.get("word") or "").strip().lower()
            if word and word not in out:
                out[word] = row
    return out


def clean_trans(row: dict | None, fallback: list[str]) -> str:
    """ECDICT translation 清理：去掉 [网络] 行，多义以「；」连接；缺失回退词库释义。"""
    if row is not None:
        raw = (row.get("translation") or "").strip()
        if raw:
            # ECDICT CSV 中部分字段以字面 "\n" 表示换行
            raw = raw.replace("\\n", "\n")
            lines = [ln.strip() for ln in raw.split("\n") if ln.strip()]
            lines = [ln for ln in lines if not ln.startswith("[网络]")]
            if lines:
                return "；".join(lines)
    return "；".join(t.strip() for t in fallback if t.strip())


def derive_pos(row: dict | None, trans: str) -> str:
    if row is not None:
        pos = (row.get("pos") or "").strip()
        if pos:
            return pos
    for prefix in POS_PREFIXES:
        if trans.lower().startswith(prefix.lower()):
            return prefix
    return ""


def main() -> int:
    if not ECDICT_CSV.exists() and not DICT_DIR.exists():
        print("ERROR: 缺少词库/ECDICT 数据", file=sys.stderr)
        return 1

    print(f"读取 ECDICT: {ECDICT_CSV}")
    ecdict = load_ecdict(ECDICT_CSV)
    print(f"ECDICT 词条数: {len(ecdict)}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict = {
        "version": "0.1.0",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": {"dicts": [d["file"] for d in DECKS], "ecdict": "ecdict.csv"},
        "decks": [],
    }
    seen: dict[str, dict] = {}

    for deck in DECKS:
        path = DICT_DIR / deck["file"]
        if not path.exists():
            print(f"ERROR: 缺少词库 {path}", file=sys.stderr)
            return 1
        items = load_dict(path)
        records: list[dict] = []
        for item in items:
            word = (item.get("name") or "").strip()
            if not word:
                continue
            key = word.lower()
            if key in seen:
                records.append({**seen[key], "word": word})
                continue
            row = ecdict.get(key)
            trans = clean_trans(row, item.get("trans") or [])
            rec = {
                "word": word,
                "phonetic_uk": (row.get("phonetic") or "") if row else "",
                "phonetic_us": (row.get("phonetic") or "") if row else "",
                "trans": trans,
                "pos": derive_pos(row, trans),
                "tags": (row.get("tag") or "").split() if row else [],
                "freq": int(row["frq"]) if row and str(row.get("frq") or "").isdigit() else 0,
            }
            # 音标优先使用 Qwerty 词库（更规范），ECDICT 作回退
            if item.get("ukphone"):
                rec["phonetic_uk"] = item["ukphone"]
            if item.get("usphone"):
                rec["phonetic_us"] = item["usphone"]
            seen[key] = rec
            records.append(rec)

        out_path = OUT_DIR / deck["out"]
        out_path.write_text(json.dumps(records, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
        manifest["decks"].append({"id": deck["id"], "name": deck["name"],
                                  "file": deck["out"], "count": len(records)})
        print(f"{deck['id']}: {len(records)} 词 -> {out_path}")

    (OUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"并集去重: {len(seen)} 词；manifest -> {OUT_DIR / 'manifest.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
