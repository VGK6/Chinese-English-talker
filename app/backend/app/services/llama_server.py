"""llama.cpp 本地服务管理（S3 · T3.11）：一键启动/停止 llama-server，PID 管理，退出清理。

- spawn 隐藏窗口（Windows CREATE_NO_WINDOW），日志写 backend/logs/llama-server.log；
- 状态：运行中（PID/端口） / 未启动；退出 lifespan 与软件退出时停止，避免孤儿进程；
- 模型路径 = resources.llm_model（绝对路径或相对 resources.llm_model_dir）。
"""
from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Optional

from ..config import DATA_DIR, LOG_DIR, resources
from ..security import exe_name_ok, lan_mode, path_allowed

_PID_FILE = DATA_DIR / "llama-server.pid"
_LOG_FILE = LOG_DIR / "llama-server.log"
_PROC: Optional[subprocess.Popen] = None
_PORT = 8080


def _creation_flags() -> int:
    return 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW


def _pid_alive(pid: int) -> bool:
    if sys.platform == "win32":
        try:
            out = subprocess.run(
                ["tasklist", "/FI", f"PID eq {pid}", "/FO", "CSV", "/NH"],
                capture_output=True,
                text=True,
                creationflags=_creation_flags(),
                timeout=5,
            )
            return str(pid) in out.stdout
        except Exception:  # noqa: BLE001
            return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _read_pid() -> Optional[int]:
    try:
        return int(_PID_FILE.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return None


def _write_pid(pid: int) -> None:
    try:
        _PID_FILE.parent.mkdir(parents=True, exist_ok=True)
        _PID_FILE.write_text(str(pid), encoding="utf-8")
    except OSError:
        pass


def _clear_pid() -> None:
    try:
        _PID_FILE.unlink(missing_ok=True)
    except OSError:
        pass


def _port_free(port: int) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return False
    except OSError:
        return True


def _http_ok(url: str, timeout: float = 1.5) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:  # noqa: S310
            return 200 <= resp.status < 500
    except Exception:  # noqa: BLE001
        return False


def auto_detect_llama_server() -> list[str]:
    """自动探测 llama-server.exe 常见位置（D:\\llamacpp\\bin、PATH、%LOCALAPPDATA%）。"""
    candidates: list[str] = []
    for root in (Path("D:/llamacpp/bin"), Path(os.environ.get("LOCALAPPDATA", "")) / "llamacpp"):
        if root.is_dir():
            try:
                for p in root.rglob("llama-server.exe"):
                    candidates.append(str(p))
            except OSError:
                pass
    which = None
    for exe in ("llama-server.exe", "llama-server"):
        from shutil import which as _which

        which = _which(exe)
        if which:
            candidates.append(which)
    # 去重保序
    seen: set[str] = set()
    out: list[str] = []
    for c in candidates:
        if c not in seen:
            seen.add(c)
            out.append(c)
    return out


def _resolve_model_path(cfg: dict[str, Any]) -> Path:
    res = resources(cfg)
    model = str(res.get("llm_model") or "").strip()
    model_dir = str(res.get("llm_model_dir") or "").strip()
    p = Path(model)
    if not p.is_absolute() and model_dir:
        p = Path(model_dir) / model
    return p


def status(cfg: dict[str, Any]) -> dict[str, Any]:
    """返回 {running, pid, port, ready, error}；PID 文件存在但进程已退出 → 自动清理。"""
    global _PROC, _PORT
    res = resources(cfg)
    port = int(res.get("llama_server_port") or 8080)
    _PORT = port
    pid: Optional[int] = None
    if _PROC is not None and _PROC.poll() is None:
        pid = _PROC.pid
    else:
        _PROC = None
        file_pid = _read_pid()
        if file_pid and _pid_alive(file_pid):
            pid = file_pid
        elif file_pid:
            _clear_pid()
    if pid is None:
        return {"running": False, "pid": None, "port": port, "ready": False}
    ready = _http_ok(f"http://127.0.0.1:{port}/health")
    return {"running": True, "pid": pid, "port": port, "ready": ready}


def start(cfg: dict[str, Any]) -> dict[str, Any]:
    """启动 llama-server（隐藏窗口）；返回状态；失败抛 RuntimeError。"""
    global _PROC, _PORT
    current = status(cfg)
    if current["running"]:
        return {**current, "message": "服务已在运行"}
    res = resources(cfg)
    exe = str(res.get("llama_cpp_path") or "").strip()
    if not exe:
        found = auto_detect_llama_server()
        exe = found[0] if found else ""
    if not exe or not Path(exe).is_file():
        raise RuntimeError("未找到 llama-server.exe：请在 设置→模型 选择引擎路径或点[自动探测]")
    # S6.6（SEC-03）：只允许 llama-server 本体，禁止借该接口拉起任意可执行文件
    if not exe_name_ok(exe):
        raise RuntimeError("引擎路径必须是 llama-server（llama-server.exe），已拒绝启动其他可执行文件")
    # S6.6（SEC-03）：lan 模式下引擎必须位于允许目录（D:\llamacpp / %LOCALAPPDATA%\llamacpp / 模型目录 / backend）
    if lan_mode(cfg) and not path_allowed(cfg, exe):
        raise RuntimeError(
            "局域网(lan)模式限制：引擎路径必须位于允许目录（D:\\llamacpp、%LOCALAPPDATA%\\llamacpp、模型目录或程序目录）"
        )
    model = _resolve_model_path(cfg)
    if not model.is_file():
        raise RuntimeError(f"未找到模型文件：{model}（请在 设置→模型 扫描模型目录并选择模型）")
    port = int(res.get("llama_server_port") or 8080)
    if not _port_free(port):
        raise RuntimeError(f"端口 {port} 已被占用，请修改端口或先停止占用进程")
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    log = open(_LOG_FILE, "ab")  # noqa: SIM115
    args = [exe, "-m", str(model), "--host", "127.0.0.1", "--port", str(port), "-c", "4096", "--jinja"]
    try:
        proc = subprocess.Popen(
            args,
            cwd=str(Path(exe).parent),
            stdout=log,
            stderr=subprocess.STDOUT,
            creationflags=_creation_flags(),
        )
    finally:
        log.close()
    _PROC = proc
    _PORT = port
    _write_pid(proc.pid)
    # 等待端口就绪（最多 20s；大模型加载可能更慢，前端可轮询状态）
    for _ in range(40):
        if proc.poll() is not None:
            _PROC = None
            _clear_pid()
            raise RuntimeError(f"llama-server 启动失败（退出码 {proc.returncode}），详见 {_LOG_FILE}")
        if not _port_free(port):
            break
        time.sleep(0.5)
    return status(cfg)


def stop(cfg: dict[str, Any]) -> dict[str, Any]:
    """停止 llama-server（含 PID 文件遗留进程），释放端口。"""
    global _PROC
    cfg_port = int(resources(cfg).get("llama_server_port") or _PORT)
    pid: Optional[int] = None
    if _PROC is not None and _PROC.poll() is None:
        pid = _PROC.pid
    if pid is None:
        file_pid = _read_pid()
        if file_pid and _pid_alive(file_pid):
            pid = file_pid
    if pid is not None:
        try:
            subprocess.run(
                ["taskkill", "/PID", str(pid), "/T", "/F"],
                capture_output=True,
                creationflags=_creation_flags(),
                timeout=10,
            )
        except Exception:  # noqa: BLE001
            try:
                os.kill(pid, 9)  # type: ignore[attr-defined]
            except OSError:
                pass
    try:
        if _PROC is not None:
            _PROC.wait(timeout=8)
    except Exception:  # noqa: BLE001
        pass
    _PROC = None
    _clear_pid()
    return {"running": False, "pid": None, "port": cfg_port, "ready": False}


def cleanup_on_exit() -> None:
    """lifespan 关闭时兜底停止，避免孤儿进程。"""
    try:
        stop({})
    except Exception:  # noqa: BLE001
        pass
