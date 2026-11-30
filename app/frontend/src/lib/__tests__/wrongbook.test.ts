import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WrongWord } from "@contracts";
import { db } from "../db";
import { markWrongInjected, planWrongInjection, recordWrong, removeWrongWord, weightedSample, wrongKey } from "../wrongbook";

/** 固定序列随机数（可复现） */
function seededRandom(seed = 42): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function wrong(word: string, deck: string, wrongCount: number, lastWrongAt: string): WrongWord {
  return { word, deck, wrongCount, reviewCount: 0, addedAt: "2026-11-01T08:00:00Z", lastWrongAt, lastReviewAt: "" };
}

beforeAll(async () => {
  await db.delete();
  await db.open();
});

afterAll(async () => {
  await db.delete();
});

describe("错题本注入（蓝图 §4.8）", () => {
  it("加权抽样：返回 n 个且不重复；n 超过候选数时全取", () => {
    const rows = [wrong("a", "cet4", 1, ""), wrong("b", "cet4", 2, ""), wrong("c", "cet4", 3, "")];
    const picked = weightedSample(rows, 2, (r) => r.wrongCount, seededRandom(1));
    expect(picked.length).toBe(2);
    expect(new Set(picked.map((r) => r.word)).size).toBe(2);
    expect(weightedSample(rows, 10, (r) => r.wrongCount, seededRandom(1)).length).toBe(3);
    expect(weightedSample([], 5, () => 1).length).toBe(0);
  });

  it("加权：随机数相同时返回权重更高的词", () => {
    const rows = [wrong("a", "cet4", 1, ""), wrong("b", "cet4", 5, "")];
    const picked = weightedSample(rows, 1, (r) => r.wrongCount, () => 0.5);
    expect(picked[0].word).toBe("b");
  });

  it("planWrongInjection：上轮答错（lastWrongAt > 上轮构建时间）→ 必现；其余随机抽 min(候选,5)", () => {
    const rows = [
      wrong("fresh1", "cet4", 1, "2026-11-04T09:00:00Z"), // > 上轮构建 → 必现
      wrong("fresh2", "cet4", 2, "2026-11-04T09:30:00Z"), // 必现
      wrong("old1", "cet4", 1, "2026-11-01T09:00:00Z"),
      wrong("old2", "cet4", 8, "2026-11-02T09:00:00Z"),
      wrong("old3", "cet4", 3, "2026-11-03T09:00:00Z"),
    ];
    const builtAt = new Date("2026-11-04T08:00:00Z").getTime();
    const plan = planWrongInjection(rows, builtAt, seededRandom(7));
    expect(plan.mandatory.map((r) => r.word).sort()).toEqual(["fresh1", "fresh2"]);
    expect(plan.sampled.length).toBe(3); // 候选 3 个 < 5 → 全取
    expect(new Set([...plan.mandatory, ...plan.sampled].map((r) => r.word)).size).toBe(5);
  });

  it("首次构建（无上轮时间）→ 全部错题必现", () => {
    const rows = [wrong("a", "cet4", 1, "2026-11-01T09:00:00Z"), wrong("b", "cet6", 1, "2026-11-01T09:00:00Z")];
    const plan = planWrongInjection(rows, null, seededRandom(1));
    expect(plan.mandatory.length).toBe(2);
    expect(plan.sampled.length).toBe(0);
  });
});

describe("错题本落库（IndexedDB）", () => {
  it("recordWrong：首次入本 wrongCount=1；再次答错 +1；markWrongInjected 记录出现次数", async () => {
    const first = await recordWrong("abandon", "cet4", new Date("2026-11-04T10:00:00Z"));
    expect(first.wrongCount).toBe(1);
    expect(first.reviewCount).toBe(0);
    expect(first.addedAt).toBe("2026-11-04T10:00:00.000Z");

    const second = await recordWrong("abandon", "cet4", new Date("2026-11-04T11:00:00Z"));
    expect(second.wrongCount).toBe(2);
    expect(second.lastWrongAt).toBe("2026-11-04T11:00:00.000Z");

    await markWrongInjected([second], new Date("2026-11-05T09:00:00Z"));
    const rows = await db.wrongWords.toArray();
    expect(rows.length).toBe(1);
    expect(rows[0].reviewCount).toBe(1);
    expect(rows[0].lastReviewAt).toBe("2026-11-05T09:00:00.000Z");
    expect(wrongKey(rows[0].word, rows[0].deck)).toBe("abandon@cet4");
  });

  it("removeWrongWord：按 word@deck 移出", async () => {
    await recordWrong("zebra", "cet6", new Date("2026-11-04T10:00:00Z"));
    expect(await db.wrongWords.count()).toBe(2);
    await removeWrongWord("zebra", "cet6");
    expect(await db.wrongWords.count()).toBe(1);
    expect(await db.wrongWords.get(["cet6", "zebra"])).toBeUndefined();
  });
});
