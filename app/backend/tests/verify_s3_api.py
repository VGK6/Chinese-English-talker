"""S3 端到端自测：假 OpenAI 兼容服务 + 真后端（uvicorn :8011）。

覆盖：health / resources 掩码读写 / 探测 / SSE 对话与会话持久化 / 纠错（对话+翻译）/
RAG 查询 / AI 换题 / llama 状态 / Ollama 未运行降级。
运行后自动恢复 config.json 与关闭服务（不留孤儿进程）。
"""
from __future__ import annotations

import json
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
CONFIG = BACKEND / "config.json"
PORT = 8011
BASE = f"http://127.0.0.1:{PORT}"


class FakeLLMHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # noqa: D102
        pass

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        prompt = json.dumps(body.get("messages") or [], ensure_ascii=False)
        if body.get("stream"):
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for piece in ("Hello", " world"):
                self.wfile.write(f"data: {json.dumps({'choices': [{'delta': {'content': piece}}]})}\n\n".encode("utf-8"))
                self.wfile.flush()
                time.sleep(0.01)
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
            return
        if "JSON" in prompt or "score" in prompt:
            content = json.dumps(
                {
                    "items": [{"type": "语法", "original": "he go", "suggestion": "he goes", "explanation": "第三人称单数"}],
                    "score": 88,
                    "errors": [{"type": "词汇", "span": "big", "suggestion": "significant", "explanation": "更正式"}],
                    "reference": "With the development of technology, life has changed.",
                    "keyPoints": ["development", "dramatically"],
                    "source": "随着科技的发展，人们的生活发生了巨大变化。",
                },
                ensure_ascii=False,
            )
        else:
            content = "OK"
        resp = json.dumps({"choices": [{"message": {"content": content}}]}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(resp)))
        self.end_headers()
        self.wfile.write(resp)


def http(method: str, path: str, payload=None, timeout: float = 30.0):
    data = None
    headers = {"Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8", "replace"))


def stream_chat(payload: dict) -> list[dict]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        BASE + "/api/chat",
        data=data,
        headers={"Content-Type": "application/json", "Accept": "text/event-stream"},
        method="POST",
    )
    events: list[dict] = []
    with urllib.request.urlopen(req, timeout=60) as resp:
        cur_event = "message"
        while True:
            chunk = resp.readline()
            if not chunk:
                break
            line = chunk.decode("utf-8", "replace").strip()
            if not line:
                continue
            if line.startswith("event:"):
                cur_event = line[6:].strip()
            elif line.startswith("data:"):
                payload_text = line[5:].strip()
                try:
                    body = json.loads(payload_text)
                except json.JSONDecodeError:
                    body = payload_text
                events.append({"event": cur_event, "data": body})
    return events


def wait_health(timeout: float = 40.0) -> None:
    start = time.time()
    while time.time() - start < timeout:
        try:
            status, body = http("GET", "/api/health")
            if status == 200 and body.get("ok"):
                return
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.5)
    raise RuntimeError("后端未在超时内就绪")


def main() -> None:
    backup = CONFIG.read_text(encoding="utf-8") if CONFIG.exists() else ""
    cfg = json.loads(backup) if backup else {}
    fake = ThreadingHTTPServer(("127.0.0.1", 0), FakeLLMHandler)
    fake_port = fake.server_address[1]
    threading.Thread(target=fake.serve_forever, daemon=True).start()
    cfg["resources"] = {
        "llm_source": "cloud",
        "cloud": {"base_url": f"http://127.0.0.1:{fake_port}/v1", "api_key": "fake-key", "model": "fake-model"},
        "llama_cpp_path": "",
        "llm_model_dir": "",
        "llm_model": "",
        "llama_server_port": 8080,
        "ollama_base_url": "http://127.0.0.1:11434",
        "ollama_model": "",
        "asr_model_dir": "",
        "asr_model": "small",
    }
    CONFIG.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(PORT)],
        cwd=str(BACKEND),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        wait_health()
        status, health = http("GET", "/api/health")
        assert status == 200 and health["version"] == "0.7.0", health
        print("health: OK (v%s)" % health["version"])

        status, view = http("GET", "/api/settings/resources")
        assert status == 200 and view["llm_configured"] is True, view
        assert view["resources"]["cloud"]["api_key"] == "••••••••", view["resources"]["cloud"]
        # 掩码保存 → 原 key 保留
        saved = dict(view["resources"])
        saved["cloud"] = {**saved["cloud"], "api_key": "••••••••"}
        status, view2 = http("POST", "/api/settings/resources", {"resources": saved})
        assert status == 200 and view2["resources"]["cloud"]["api_key"] == "••••••••", view2
        cfg2 = json.loads(CONFIG.read_text(encoding="utf-8"))
        assert cfg2["resources"]["cloud"]["api_key"] == "fake-key", cfg2["resources"]["cloud"]
        print("resources: OK（GET 掩码 / POST 掩码保留原 key）")

        status, probe = http("POST", "/api/models/probe", {"kind": "llama_exe"})
        assert status == 200 and isinstance(probe.get("paths"), list), probe
        print(f"probe llama_exe: OK（{len(probe.get('paths') or [])} 个候选）")

        events = stream_chat(
            {
                "messages": [{"role": "user", "content": "Hello, let's talk about campus life."}],
                "system_prompt": "You are a friendly partner.",
                "scene": "daily",
            }
        )
        deltas = "".join(str(e["data"].get("delta", "")) for e in events if e.get("event") == "delta")
        done = [e for e in events if e.get("event") == "done"]
        meta = [e for e in events if e.get("event") == "meta"]
        assert deltas == "Hello world", events
        assert done and done[0]["data"].get("text") == "Hello world", done
        assert meta and meta[0]["data"].get("conversationId"), meta
        cid = meta[0]["data"]["conversationId"]
        print("chat SSE: OK（deltas=Hello world / done / conversationId）")

        status, convs = http("GET", "/api/conversations?scene=daily")
        assert status == 200 and any(c["id"] == cid for c in convs["conversations"]), convs
        status, detail = http("GET", f"/api/conversations/{cid}")
        assert status == 200 and len(detail["messages"]) >= 2, detail
        roles = [m["role"] for m in detail["messages"]]
        assert "user" in roles and "assistant" in roles, roles
        print("conversations: OK（列表 + 详情含 user/assistant 两条）")

        status, corrected = http("POST", "/api/correct", {"text": "he go to school", "type": "chat"})
        assert status == 200 and corrected["items"][0]["suggestion"] == "he goes", corrected
        # S3.5：翻译批改必须带原句；正常译文 → 88 且 incomplete=False
        source = "随着科技的发展，人们的生活发生了巨大变化。"
        reference = "With the development of technology, people's lives have changed greatly."
        normal_text = "With the development of technology, people's lives have changed greatly."
        status, trans = http(
            "POST",
            "/api/correct",
            {"text": normal_text, "type": "translation", "source": source, "reference": reference, "direction": "zh2en", "difficulty": "cet6"},
        )
        assert status == 200 and trans["score"] == 88 and trans["reference"] and trans["keyPoints"], trans
        assert trans["incomplete"] is False, trans
        # 拒答 → ≤5 + incomplete（LLM 返回 88 也由服务端兜底）
        status, refused = http(
            "POST",
            "/api/correct",
            {"text": "i don't know", "type": "translation", "source": source, "reference": reference, "direction": "zh2en", "difficulty": "cet6"},
        )
        assert status == 200 and refused["score"] <= 5 and refused["incomplete"] is True, refused
        # 复制原句 → ≤5 + incomplete
        status, copied = http(
            "POST",
            "/api/correct",
            {"text": source, "type": "translation", "source": source, "reference": reference, "direction": "zh2en", "difficulty": "cet6"},
        )
        assert status == 200 and copied["score"] <= 5 and copied["incomplete"] is True, copied
        # 无关内容 → ≤20 + incomplete
        status, unrelated = http(
            "POST",
            "/api/correct",
            {"text": "zzz", "type": "translation", "source": source, "reference": reference, "direction": "zh2en", "difficulty": "cet6"},
        )
        assert status == 200 and unrelated["score"] <= 20 and unrelated["incomplete"] is True, unrelated
        # 缺原句 → 400
        status, missing_source = http("POST", "/api/correct", {"text": "some text", "type": "translation", "direction": "zh2en", "difficulty": "cet6"})
        assert status == 400 and "source" in str(missing_source.get("detail", "")), missing_source
        print("correct: OK（对话纠错 items / 翻译 88+incomplete=false / 拒答≤5 / 复制原句≤5 / 无关≤20 / 缺 source→400）")

        status, rag = http("POST", "/api/rag/query", {"q": "the", "limit": 3})
        assert status == 200 and isinstance(rag.get("hits"), list), rag
        hits = rag["hits"]
        assert len(hits) >= 1, rag
        assert hits[0].get("source") and hits[0].get("materialId"), hits[0]
        print(f"rag: OK（命中 {len(hits)} 句，来源={hits[0]['source']}）")

        status, practice = http("POST", "/api/practice/next", {"direction": "zh2en", "difficulty": "cet6"})
        assert status == 200 and practice["source"], practice
        print("practice/next: OK（AI 生成题目）")

        status, llama = http("GET", "/api/models/llama/status")
        assert status == 200 and llama["running"] is False, llama
        status, ollama = http("GET", "/api/models/ollama")
        assert status == 200 and isinstance(ollama.get("models"), list), ollama
        status, ollama_bad = http("GET", "/api/models/ollama?base_url=http://127.0.0.1:1")
        assert status == 200 and ollama_bad["ok"] is False and ollama_bad.get("error"), ollama_bad
        print(f"llama/ollama: OK（llama 未启动；ollama 可达={ollama['ok']} 模型={len(ollama.get('models') or [])}，不可达降级正常）")
        print("ALL S3 API CHECKS PASSED")
    finally:
        fake.shutdown()
        fake.server_close()
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
        CONFIG.write_text(backup, encoding="utf-8")
        print("config.json 已恢复原内容，服务已停止")


if __name__ == "__main__":
    main()
