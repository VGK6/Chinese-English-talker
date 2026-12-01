"""S3.5 翻译评分修复自测：sanity 兜底规则 + 提示词 + 归一化。"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.routers import correct as C  # noqa: E402


def norm(data):
    return C._normalize_translation(data)


def apply(**kwargs):
    data = {"score": 88, "errors": [], "reference": "ref", "keyPoints": ["p"]}
    data.update(kwargs.pop("data", {}))
    return C._apply_sanity(data, kwargs.pop("text"), kwargs.pop("source"), kwargs.pop("reference", ""))


def check_refusal():
    # 拒答（保守判定：整句或很短的前缀）
    for text in ["i don't know", "I do not know.", "我不知道", "不会", " sorry ", "I'm not sure."]:
        res = apply(text=text, source="随着科技的发展，人们的生活发生了巨大变化。", reference="With the development of technology, life has changed.")
        assert res["score"] <= 5, (text, res)
        assert res["incomplete"] is True, (text, res)
        assert any("未完成翻译" in (e.get("explanation") or "") for e in res["errors"]), res

    # 正常译文里包含 "I don't know" 短语 → 不误判（保守判定）
    res = apply(
        text="I don't know why he left so suddenly, but life goes on.",
        source="他为什么突然离开，我不知道，但生活还要继续。",
        reference="I don't know why he left so suddenly, but life goes on.",
    )
    assert res["incomplete"] is False and res["score"] == 88, res
    print("refusal: OK（拒答→≤5+incomplete；含短语的正常译文不误伤）")


def check_copy_source():
    res = apply(text="随着科技的发展，人们的生活发生了巨大变化。", source="随着科技的发展，人们的生活发生了巨大变化。", reference="")
    assert res["score"] <= 5 and res["incomplete"] is True, res
    print("copy-source: OK（复制原句→≤5+incomplete）")


def check_unrelated():
    res = apply(text="zzz", source="随着科技的发展，人们的生活发生了巨大变化。", reference="With the development of technology, life has changed greatly.")
    assert res["score"] <= 20 and res["incomplete"] is True, res
    print("unrelated: OK（无关/过短→≤20+incomplete）")


def check_high_with_errors():
    res = apply(
        text="With the development of technology, people's lives have changed greatly.",
        source="随着科技的发展，人们的生活发生了巨大变化。",
        reference="With the development of technology, people's lives have changed dramatically.",
        data={"score": 95, "errors": [{"type": "用词", "span": "greatly", "suggestion": "dramatically", "explanation": "更贴切"}]},
    )
    assert res["score"] <= 60, res
    assert res["incomplete"] is False, res
    print("high+errors: OK（≥90 且有错误点→≤60）")


def check_normal_and_missing():
    res = apply(
        text="With the development of technology, people's lives have changed greatly.",
        source="随着科技的发展，人们的生活发生了巨大变化。",
        reference="With the development of technology, people's lives have changed greatly.",
    )
    assert res["score"] == 88 and res["incomplete"] is False, res

    missing = C._normalize_translation({"reference": "r"})
    assert missing["score"] == 0, missing
    bad = C._normalize_translation({"score": "abc"})
    assert bad["score"] == 0, bad
    clamp = C._normalize_translation({"score": 120})
    assert clamp["score"] == 100, clamp
    print("normal/missing: OK（正常 88；score 缺失→0；120→100）")


def check_prompt():
    prompt = C._translation_prompt(
        "随着科技的发展，人们的生活发生了巨大变化。",
        "Life has changed a lot because of technology.",
        "With the development of technology, people's lives have changed greatly.",
        "zh2en",
        "cet6",
    )
    assert "原句：" in prompt and "用户译文：" in prompt and "参考译文" in prompt
    assert "未完成翻译" in prompt and "不得" in prompt and "拒答" in prompt
    chat_prompt = C._chat_prompt("he go to school")
    assert "JSON" in chat_prompt and "he go to school" in chat_prompt
    print("prompt: OK（原句+译文+参考、硬规则、纠错 prompt 正常）")


if __name__ == "__main__":
    check_refusal()
    check_copy_source()
    check_unrelated()
    check_high_with_errors()
    check_normal_and_missing()
    check_prompt()
    print("all S3.5 correct checks done")
