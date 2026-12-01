import { describe, expect, it, vi } from "vitest";
import { buildTranslationPayload, parseSseBlock } from "../chat-api";
import { SCENES, sceneById } from "../scenes";
import { PRACTICE_BANK, bankFor } from "../practice-bank";
import { getCachedTranslation, messageCacheKey, setCachedTranslation } from "../translate-cache";

describe("SSE 解析（S3 流式对话）", () => {
  it("解析 event + data（JSON）", () => {
    const block = parseSseBlock('event: delta\ndata: {"delta":"Hello"}');
    expect(block?.event).toBe("delta");
    expect((block?.data as { delta: string }).delta).toBe("Hello");
  });

  it("缺 event 时默认 message；多行 data 按 SSE 规范以换行拼接", () => {
    const block = parseSseBlock('data: {"a":1}\ndata: {"b":2}');
    expect(block?.event).toBe("message");
    expect(block?.data).toBe('{"a":1}\n{"b":2}');
  });

  it("非 JSON 数据保留原文；空块返回 null", () => {
    expect(parseSseBlock("data: hello")).toEqual({ event: "message", data: "hello" });
    expect(parseSseBlock("")).toBeNull();
    expect(parseSseBlock("event: ping")).toBeNull();
  });
});

describe("场景库（蓝图 §6.1）", () => {
  it("内置 6 个场景，id 唯一，均含 systemPrompt", () => {
    expect(SCENES.length).toBe(6);
    expect(new Set(SCENES.map((s) => s.id)).size).toBe(6);
    for (const s of SCENES) {
      expect(s.systemPrompt.length).toBeGreaterThan(20);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.tips.length).toBeGreaterThan(0);
    }
  });

  it("含单词复习场景；sceneById 可查", () => {
    expect(sceneById("review")?.name).toContain("单词复习");
    expect(sceneById("nope")).toBeUndefined();
  });
});

describe("翻译练习题库（蓝图 §6.3）", () => {
  it("题库 ≥30 题，字段完整，覆盖两方向与三难度", () => {
    expect(PRACTICE_BANK.length).toBeGreaterThanOrEqual(30);
    for (const q of PRACTICE_BANK) {
      expect(q.source.length).toBeGreaterThan(3);
      expect(q.reference.length).toBeGreaterThan(3);
      expect(q.keyPoints.length).toBeGreaterThan(0);
    }
    expect(bankFor("zh2en", "cet4").length).toBeGreaterThanOrEqual(4);
    expect(bankFor("zh2en", "cet6").length).toBeGreaterThanOrEqual(4);
    expect(bankFor("zh2en", "ky").length).toBeGreaterThanOrEqual(4);
    expect(bankFor("en2zh", "cet4").length).toBeGreaterThanOrEqual(2);
    expect(bankFor("en2zh", "ky").length).toBeGreaterThanOrEqual(2);
  });
});

describe("翻译缓存（按消息 id 缓存）", () => {
  it("消息 key：优先消息 id，回退内容哈希；写入可读回", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, String(v)),
      removeItem: (k: string) => storage.delete(k),
      clear: () => storage.clear(),
    });
    const k1 = messageCacheKey(7, "Hello");
    expect(k1).toBe("m:7");
    expect(messageCacheKey(null, "Hello")).toBe(messageCacheKey(undefined, "Hello"));
    setCachedTranslation(k1, "你好");
    expect(getCachedTranslation(k1)).toBe("你好");
    vi.unstubAllGlobals();
  });
});

describe("翻译批改载荷（S3.5：必须携带原句）", () => {
  it("包含 text/type/source/direction/difficulty；有参考时附带 reference", () => {
    const payload = buildTranslationPayload("Life has changed.", "生活发生了变化。", "Life has changed.", "zh2en", "cet6");
    expect(payload).toEqual({
      text: "Life has changed.",
      type: "translation",
      source: "生活发生了变化。",
      direction: "zh2en",
      difficulty: "cet6",
      reference: "Life has changed.",
    });
  });

  it("无参考时不带 reference 字段", () => {
    const payload = buildTranslationPayload("t", "s", undefined, "en2zh", "ky");
    expect(payload.reference).toBeUndefined();
    expect("reference" in payload).toBe(false);
    expect(payload.source).toBe("s");
  });
});
