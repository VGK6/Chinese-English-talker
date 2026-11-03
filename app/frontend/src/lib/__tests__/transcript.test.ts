import { describe, expect, it } from "vitest";
import type { Line } from "@contracts";
import { formatTime, lineIndexAt, normalizeWord, textInRange, wordIndexAt } from "../transcript";

function line(text: string, start: number, end: number, words: { t: string; s: number; e: number }[] = []): Line {
  return {
    text,
    start_ms: start,
    end_ms: end,
    translation: "",
    words: words.map((w) => ({ text: w.t, start_ms: w.s, end_ms: w.e })),
  };
}

const LINES: Line[] = [
  line("Hello world.", 0, 1000, [
    { t: "Hello", s: 0, e: 500 },
    { t: "world.", s: 500, e: 1000 },
  ]),
  line("Second line.", 1000, 2000, [
    { t: "Second", s: 1000, e: 1500 },
    { t: "line.", s: 1500, e: 2000 },
  ]),
];

describe("音文同步计算", () => {
  it("行定位（含边界）", () => {
    expect(lineIndexAt(LINES, 0)).toBe(0);
    expect(lineIndexAt(LINES, 999)).toBe(0);
    expect(lineIndexAt(LINES, 1000)).toBe(1);
    expect(lineIndexAt(LINES, 2000)).toBe(-1);
    expect(lineIndexAt(LINES, -1)).toBe(-1);
  });

  it("词级定位", () => {
    expect(wordIndexAt(LINES[0], 100)).toBe(0);
    expect(wordIndexAt(LINES[0], 700)).toBe(1);
    expect(wordIndexAt(LINES[0], 1200)).toBe(-1);
  });

  it("时间格式化", () => {
    expect(formatTime(0)).toBe("00:00");
    expect(formatTime(61000)).toBe("01:01");
    expect(formatTime(-5)).toBe("00:00");
  });

  it("区间文本提取", () => {
    expect(textInRange(LINES, 0, 1000)).toBe("Hello world.");
    expect(textInRange(LINES, 0, 2000)).toBe("Hello world. Second line.");
    expect(textInRange(LINES, 1200, 1300)).toBe("Second line.");
  });

  it("单词归一化（与听写一致）", () => {
    expect(normalizeWord("World,")).toBe("world");
    expect(normalizeWord("can't")).toBe("can't");
  });
});
