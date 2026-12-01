"""S5 E2E 假 LLM（OpenAI 兼容）：流式对话 + 纠错/批改 JSON（端口 18099）。"""
from __future__ import annotations

import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Handler(BaseHTTPRequestHandler):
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
            for piece in ("Hello", ", nice", " to meet", " you."):
                data = json.dumps({"choices": [{"delta": {"content": piece}}]})
                self.wfile.write(("data: " + data + "\n\n").encode("utf-8"))
                self.wfile.flush()
                time.sleep(0.02)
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


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 18099), Handler)
    print("fake llm on 18099")
    server.serve_forever()