import { describe, expect, it } from "vitest";
import { judgeSentence, normalizeWords } from "../dictation";

describe("听写逐词判定（蓝图 §5.3）", () => {
  it("归一化：小写、去标点、保留缩写撇号", () => {
    expect(normalizeWords("Hello, World!")).toEqual(["hello", "world"]);
    expect(normalizeWords("Don't stop.")).toEqual(["don't", "stop"]);
    expect(normalizeWords("  a   b\tc ")).toEqual(["a", "b", "c"]);
  });

  it("完全正确：满分", () => {
    const r = judgeSentence("Hello world.", "hello world");
    expect(r.score).toBe(100);
    expect(r.correct).toBe(2);
    expect(r.total).toBe(2);
    expect(r.words.every((w) => w.kind === "correct")).toBe(true);
  });

  it("拼写错误：✗ 并保留正确拼写", () => {
    const r = judgeSentence("Hello world.", "hello wkord");
    expect(r.score).toBe(50);
    const wrong = r.words.find((w) => w.kind === "wrong");
    expect(wrong?.expected).toBe("world");
    expect(wrong?.actual).toBe("wkord");
  });

  it("漏词：~ 黄", () => {
    const r = judgeSentence("Hello big world.", "hello world");
    expect(r.words).toHaveLength(3);
    expect(r.words[1].kind).toBe("wrong"); // 位置错配
    expect(r.total).toBe(3);
  });

  it("缺词尾部：缺失标记为 missing", () => {
    const r = judgeSentence("one two three", "one two");
    expect(r.words[2].kind).toBe("missing");
    expect(r.score).toBe(67);
  });

  it("多余词：+ 灰", () => {
    const r = judgeSentence("hello world", "hello world extra");
    expect(r.words[2].kind).toBe("extra");
    expect(r.score).toBe(100); // 计分按原文词数
  });

  it("缩写不折衷：can't ≠ cant（视为错拼）", () => {
    const r = judgeSentence("I can't go", "I cant go");
    expect(r.words[1].kind).toBe("wrong");
    expect(r.score).toBe(67);
  });

  it("空输入：0 分", () => {
    const r = judgeSentence("Hello world", "");
    expect(r.score).toBe(0);
    expect(r.correct).toBe(0);
    expect(r.words.every((w) => w.kind === "missing")).toBe(true);
  });
});
