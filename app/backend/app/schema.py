"""共享契约（V0.2.0）的后端入口：通过 importlib 加载 app/shared/contracts/models.py。

单一事实源：Transcript/Line/Word/WrongWord 等 Pydantic 模型与前端 types.ts 保持一致，
后端不在本地重复定义字段（避免契约漂移）。
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

_CONTRACT_PATH = Path(__file__).resolve().parent.parent.parent / "shared" / "contracts" / "models.py"


def _load_contract():
    spec = importlib.util.spec_from_file_location("shared_contract_models", _CONTRACT_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"无法加载共享契约：{_CONTRACT_PATH}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_contract = _load_contract()

Transcript = _contract.Transcript
Line = _contract.Line
Word = _contract.Word
CONTRACT_VERSION = _contract.CONTRACT_VERSION

__all__ = ["Transcript", "Line", "Word", "CONTRACT_VERSION"]
