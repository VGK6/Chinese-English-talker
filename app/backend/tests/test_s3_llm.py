"""S3 后端自测：LLM 服务层（假 OpenAI 兼容服务）+ llama_server PID 管理 + resources 清洗。"""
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

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services import llm, llama_server  # noqa: E402
from app.routers import models as models_router  # noqa: E402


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
                chunk = json.dumps({"choices": [{"delta": {"content": piece}}]})
                self.wfile.write(f"data: {chunk}\n\n".encode("utf-8"))
                self.wfile.flush()
                time.sleep(0.01)
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
            return
        if "JSON" in prompt or '"items"' in prompt or "score" in prompt:
            content = json.dumps(
                {"items": [{"type": "语法", "original": "he go", "suggestion": "he goes", "explanation": "第三人称单数"}],
                 "score": 88, "errors": [{"type": "词汇", "span": "big", "suggestion": "significant", "explanation": "更正式"}],
                 "reference": "ref", "keyPoints": ["development"]},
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


class FakeLLMServer:
    def __init__(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeLLMHandler)
        self.port = self.server.server_address[1]
        self.thread: threading.Thread | None = None

    def __enter__(self):
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()


def cfg_with(base_url: str, model: str = "fake", source: str = "cloud", api_key: str = "test-key") -> dict:
    return {
        "resources": {
            "llm_source": source,
            "cloud": {"base_url": base_url, "api_key": api_key, "model": model},
            "ollama_model": model,
        }
    }


def check_llm():
    with FakeLLMServer() as fake:
        base = f"http://127.0.0.1:{fake.port}/v1"
        cfg = cfg_with(base)
        assert llm.is_configured(cfg) is True
        chunks = list(llm.stream_chat(cfg, [{"role": "user", "content": "hi"}]))
        assert "".join(chunks) == "Hello world", chunks
        text = llm.chat_once(cfg, [{"role": "user", "content": "say ok"}])
        assert text == "OK", text

        bad = cfg_with("http://127.0.0.1:1/v1")
        try:
            llm.chat_once(bad, [{"role": "user", "content": "x"}])
        except llm.LlmError:
            pass
        else:
            raise AssertionError("不可达地址应抛 LlmError")

        unset = {"resources": {"llm_source": "cloud", "cloud": {"base_url": "", "api_key": "", "model": ""}}}
        assert llm.is_configured(unset) is False
        try:
            list(llm.stream_chat(unset, [{"role": "user", "content": "x"}]))
        except llm.LlmError:
            pass
        else:
            raise AssertionError("未配置应抛 LlmError")
    print("llm: OK（流式 2 段 / 非流式 / 错误路径 / 未配置）")


def check_resources_clean():
    current = {
        "llm_source": "cloud",
        "cloud": {"base_url": "https://api.deepseek.com/v1", "api_key": "secret", "model": "deepseek-chat"},
        "llama_cpp_path": "",
        "llm_model_dir": "",
        "llm_model": "",
        "llama_server_port": 8080,
        "ollama_base_url": "http://127.0.0.1:11434",
        "ollama_model": "",
        "asr_model_dir": "",
        "asr_model": "small",
    }
    # 掩码值 → 保留原 key
    masked = {"cloud": {"api_key": "••••••••"}, "llm_source": "ollama", "llama_server_port": 1234}
    out = models_router._clean_resources(masked, current)
    assert out["cloud"]["api_key"] == "secret"
    assert out["llm_source"] == "ollama"
    assert out["llama_server_port"] == 1234
    # 填新 key → 覆盖；非法来源/端口 → 回落
    out2 = models_router._clean_resources({"cloud": {"api_key": "new-key"}, "llm_source": "bad", "llama_server_port": 99999}, current)
    assert out2["cloud"]["api_key"] == "new-key"
    assert out2["llm_source"] == "cloud"
    assert out2["llama_server_port"] == 8080
    print("resources 清洗: OK（掩码保留/新值覆盖/非法回落）")


def check_llama_pid():
    import tempfile

    tmp = Path(tempfile.mkdtemp())
    llama_server._PID_FILE = tmp / "llama-server.pid"  # type: ignore[assignment]
    proc = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"], creationflags=llama_server._creation_flags())
    try:
        llama_server._write_pid(proc.pid)
        status = llama_server.status({})
        assert status["running"] is True and status["pid"] == proc.pid, status
        stop = llama_server.stop({})
        assert stop["running"] is False
        assert not llama_server._pid_alive(proc.pid)
        assert not llama_server._PID_FILE.exists()
    finally:
        try:
            proc.kill()
        except Exception:  # noqa: BLE001
            pass
    paths = llama_server.auto_detect_llama_server()
    assert isinstance(paths, list)
    print(f"llama_server: OK（PID 文件识别/停止/清理；自动探测 {len(paths)} 个候选）")


if __name__ == "__main__":
    check_llm()
    check_resources_clean()
    check_llama_pid()
    print("all S3 llm checks done")
