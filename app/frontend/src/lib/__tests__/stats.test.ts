import { describe, expect, it } from "vitest";
import type { Card, Deck, ReviewLog } from "@contracts";
import { newCardRow } from "../srs";
import { computeStats } from "../stats";

describe("统计口径（蓝图 §4.4）", () => {
  it("累计/今日/正确率/连续天数/词书进度", () => {
    const now = new Date("2026-11-02T12:00:00+08:00");
    const cards: Card[] = [newCardRow("a@cet4", "cet4", "a"), newCardRow("b@cet4", "cet4", "b")];
    cards[0].reps = 2;
    cards[1].reps = 1;
    const logs: ReviewLog[] = [
      { cardKey: "a@cet4", rating: "good", reviewedAt: "2026-11-02T08:00:00+08:00", elapsedMs: 1000 },
      { cardKey: "a@cet4", rating: "easy", reviewedAt: "2026-11-02T09:00:00+08:00", elapsedMs: 1000 },
      { cardKey: "b@cet4", rating: "again", reviewedAt: "2026-11-01T08:00:00+08:00", elapsedMs: 1000 },
    ];
    const decks: Deck[] = [{ id: "cet4", name: "四级", type: "builtin", words: ["a", "b", "c"] }];

    const summary = computeStats(cards, logs, decks, [], now);
    expect(summary.learnedCount).toBe(2);
    expect(summary.todayReviews).toBe(2);
    expect(summary.accuracy).toBe(67); // (good+easy)/全部 = 2/3
    expect(summary.streakDays).toBe(2); // 今日 + 昨日连续
    expect(summary.deckProgress[0].percent).toBe(67); // 2/3 已学
    expect(summary.days.length).toBe(30);
  });

  it("无日志时正确率为 null、连续天数为 0", () => {
    const summary = computeStats([], [], [], [], new Date("2026-11-02T12:00:00+08:00"));
    expect(summary.accuracy).toBeNull();
    expect(summary.streakDays).toBe(0);
    expect(summary.todayReviews).toBe(0);
  });

  it("错题指标（S1.5）：错题本词数 + 答错 Top10（按 wrongCount 降序）", () => {
    const now = new Date("2026-11-02T12:00:00+08:00");
    const wrongWords = [
      { word: "abandon", deck: "cet4", wrongCount: 3, reviewCount: 2, addedAt: "", lastWrongAt: "", lastReviewAt: "" },
      { word: "accommodate", deck: "cet4", wrongCount: 5, reviewCount: 1, addedAt: "", lastWrongAt: "", lastReviewAt: "" },
      { word: "zebra", deck: "cet6", wrongCount: 1, reviewCount: 0, addedAt: "", lastWrongAt: "", lastReviewAt: "" },
    ];
    const summary = computeStats([], [], [], wrongWords, now);
    expect(summary.wrongCount).toBe(3);
    expect(summary.wrongTop.map((w) => w.word)).toEqual(["accommodate", "abandon", "zebra"]);
    expect(summary.wrongTop[0].count).toBe(5);
  });
});
