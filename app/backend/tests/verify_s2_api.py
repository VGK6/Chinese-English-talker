"""S2 真实服务验收脚本：素材 → 上传导入 → 异步转写（含并发复用）→ 字幕/片段/导出/搜索。

FIX-06（T03-07）：脚本结束时自动删除自己上传的测试素材（不污染用户素材库）。
用法：cd app/backend && .venv\\Scripts\\python.exe tests/verify_s2_api.py
前提：dev.bat 已启动（后端 8000）。
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import requests

BASE = "http://127.0.0.1:8000"
SAMPLE = Path(__file__).resolve().parent.parent / "data" / "exp" / "sample60.mp3"


def run_checks() -> None:
    print("== health ==")
    r = requests.get(f"{BASE}/api/health", timeout=10)
    print(r.status_code, r.json())
    assert r.status_code == 200

    print("== materials list ==")
    materials = requests.get(f"{BASE}/api/materials", timeout=10).json()
    print("count =", len(materials))
    assert len(materials) >= 1, "迁移素材应存在"
    migrated = next((m for m in materials if m["transcript_path"]), None)
    assert migrated is not None, "应有已转写的素材（旧素材迁移）"
    print("migrated:", migrated["id"], migrated["title"], "transcript:", bool(migrated["transcript_path"]))
    assert migrated["transcript_path"], "迁移素材应含转写"

    print("== migrated transcript ==")
    t = requests.get(f"{BASE}/api/materials/{migrated['id']}/transcript", timeout=10).json()
    lines = t.get("lines") or []
    print("lines =", len(lines), "| first:", lines[0]["text"][:60] if lines else "")
    assert lines, "转写行应存在"

    print("== material audio (range) ==")
    r = requests.get(
        f"{BASE}/api/materials/{migrated['id']}/audio",
        headers={"Range": "bytes=0-1023"},
        timeout=10,
    )
    print("status =", r.status_code, "len =", len(r.content), "content-type =", r.headers.get("content-type"))
    assert r.status_code in (200, 206)

    print("== clips ==")
    clips = requests.get(f"{BASE}/api/clips", timeout=10).json()
    print("clips =", len(clips))
    assert len(clips) >= 12
    clip_audio = requests.get(f"{BASE}/api/clips/{clips[0]['id']}/audio", timeout=10)
    print("clip audio:", clip_audio.status_code, len(clip_audio.content))
    assert clip_audio.status_code == 200


def run_transcribe_flow() -> dict:
    """上传 → 转写（含并发复用）→ 字幕 → 片段 → 导出。返回新素材（供清理）。"""
    print("== upload new audio ==")
    with SAMPLE.open("rb") as fh:
        r = requests.post(
            f"{BASE}/api/materials",
            files={"file": ("s2-verify-sample.mp3", fh, "audio/mpeg")},
            data={"source_tag": "cet6", "tags": "验收"},
            timeout=60,
        )
    print(r.status_code, (r.json().get("title") if r.status_code == 200 else r.text)[:80])
    assert r.status_code == 200
    new_material = r.json()
    assert new_material["duration_ms"] > 0

    print("== transcribe (async, CPU ~12s for 60s audio) ==")
    r = requests.post(f"{BASE}/api/transcribe", json={"material_id": new_material["id"]}, timeout=10)
    print(r.status_code, r.json())
    task_id = r.json()["taskId"]

    # FIX-04：同素材并发保护——立即再次提交应复用同一 taskId
    r2 = requests.post(f"{BASE}/api/transcribe", json={"material_id": new_material["id"]}, timeout=10)
    print("reuse check:", r2.status_code, r2.json())
    assert r2.status_code == 200 and r2.json().get("taskId") == task_id, "同素材转写应复用任务"

    started = time.time()
    while True:
        task = requests.get(f"{BASE}/api/transcribe/tasks/{task_id}", timeout=10).json()
        if task["status"] in ("done", "error", "cancelled"):
            elapsed = time.time() - started
            print("task:", task["status"], "elapsed:", round(elapsed, 1), "s", "error:", task["error"])
            assert task["status"] == "done", task
            break
        time.sleep(1)

    t2 = requests.get(f"{BASE}/api/materials/{new_material['id']}/transcript", timeout=10).json()
    lines2 = t2.get("lines") or []
    words = sum(len(line.get("words") or []) for line in lines2)
    print("new transcript lines =", len(lines2), "words =", words)
    assert lines2 and words > 0, "转写结果应有词级时间戳"
    assert 0 < (time.time() - started) < 120

    print("== cut clip from new material ==")
    r = requests.post(
        f"{BASE}/api/cut",
        json={"material_id": new_material["id"], "start_ms": 0, "end_ms": 2000, "name": "验收片段"},
        timeout=60,
    )
    print(r.status_code, r.json().get("id") if r.status_code == 200 else r.text)
    assert r.status_code == 200

    print("== export package ==")
    r = requests.get(f"{BASE}/api/materials/export?ids={new_material['id']}", timeout=30)
    print("zip:", r.status_code, len(r.content), "bytes")
    assert r.status_code == 200 and len(r.content) > 0
    return new_material


def run_tail_checks() -> None:
    print("== search (network; CET provider) ==")
    try:
        r = requests.post(f"{BASE}/api/search", json={"q": "六级听力 2024", "providers": ["cet"]}, timeout=30)
        body = r.json()
        print("status =", r.status_code, "results =", len(body.get("results") or []), "errors =", body.get("errors"))
    except Exception as exc:  # noqa: BLE001
        print("search skipped (network):", exc)

    print("== translate (未配置 LLM 应返回 400 明确提示) ==")
    r = requests.post(f"{BASE}/api/translate", json={"texts": ["hello"]}, timeout=10)
    print(r.status_code, r.json().get("detail", "")[:80])
    assert r.status_code in (400, 502)


def main() -> None:
    new_material: dict | None = None
    try:
        run_checks()
        new_material = run_transcribe_flow()
        run_tail_checks()
        print("ALL S2 API CHECKS PASSED")
    finally:
        # FIX-06 / T03-07：清理本脚本上传的测试素材（含其片段与转写文件）
        if new_material is not None:
            try:
                r = requests.delete(f"{BASE}/api/materials/{new_material['id']}", timeout=10)
                print("cleanup: delete test material", new_material["id"], r.status_code)
            except Exception as exc:  # noqa: BLE001
                print("cleanup failed:", exc)


if __name__ == "__main__":
    sys.exit(main())
