import { describe, expect, it } from "vitest";
import type { ReviewLog } from "@contracts";
import { newCardRow, rateCard, ratingToValue, rebuildCardFromLogs, splitCardKey, valueToRating } from "../srs";

const T0 = new Date("2026-11-02T08:00:00+08:00");

describe("SRS 引擎（ts-fsrs 封装）", () => {
  it("评分值 1~4 ↔ rating 字符串双向映射", () => {
    expect(valueToRating(1)).toBe("again");
    expect(valueToRating(2)).toBe("hard");
    expect(valueToRating(3)).toBe("good");
    expect(valueToRating(4)).toBe("easy");
    expect(ratingToValue("again")).toBe(1);
    expect(ratingToValue("easy")).toBe(4);
  });

  it("评分推进 reps、写入 lastReview、due 为合法 ISO 且不早于当前时间", () => {
    const card = newCardRow("abandon@cet4", "cet4", "abandon", false, T0);
    const next = rateCard(card, 3, T0);
    expect(next.reps).toBe(1);
    expect(next.lastReview).toBeTruthy();
    expect(new Date(next.due).getTime()).toBeGreaterThanOrEqual(T0.getTime());
    expect(next.state).toBeGreaterThanOrEqual(0);
  });

  it("日志重放与逐次评分结果一致（导入合并可信）", () => {
    let card = newCardRow("abandon@cet4", "cet4", "abandon", false, T0);
    const logs: ReviewLog[] = [];
    const ratings: Array<1 | 2 | 3 | 4> = [3, 4, 2];
    for (const r of ratings) {
      const at = new Date("2026-11-03T08:00:00+08:00");
      card = rateCard(card, r, at);
      logs.push({ cardKey: card.cardKey, rating: valueToRating(r), reviewedAt: at.toISOString(), elapsedMs: 1000 });
    }
    const rebuilt = rebuildCardFromLogs(card.cardKey, "cet4", "abandon", logs);
    expect(rebuilt.reps).toBe(card.reps);
    expect(rebuilt.lapses).toBe(card.lapses);
    expect(rebuilt.state).toBe(card.state);
    expect(rebuilt.stability).toBeCloseTo(card.stability, 5);
    expect(rebuilt.difficulty).toBeCloseTo(card.difficulty, 5);
    expect(rebuilt.due).toBe(card.due);
    expect(rebuilt.lastReview).toBe(card.lastReview);
  });

  it("cardKey = word@deck 解析（含自定义词书 id）", () => {
    expect(splitCardKey("abandon@cet4")).toEqual({ word: "abandon", deck: "cet4" });
    expect(splitCardKey("invoice@custom-a1b2c3d4")).toEqual({ word: "invoice", deck: "custom-a1b2c3d4" });
  });
});
