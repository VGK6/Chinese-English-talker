import { describe, expect, it } from "vitest";
import type { Card, Deck, ReviewLog, WrongWord } from "@contracts";
import { newCardRow } from "../srs";
import {
  EXPORT_FORMAT,
  logKey,
  mergeDecks,
  mergeLogs,
  mergeWrongWords,
  parseExportFile,
  planMerge,
  rebuildCardsFromLogs,
} from "../merge";

function log(cardKey: string, rating: ReviewLog["rating"], reviewedAt: string): ReviewLog {
  return { cardKey, rating, reviewedAt, elapsedMs: 1500 };
}

describe("导入合并（蓝图 §4.5）", () => {
  it("日志去重：相同 (cardKey, 秒级 reviewedAt) 仅保留一条", () => {
    const local = [log("a@cet4", "good", "2026-11-02T08:00:00.100Z")];
    const incoming = [
      log("a@cet4", "good", "2026-11-02T08:00:00.900Z"), // 与本地同秒 → 去重
      log("a@cet4", "good", "2026-11-02T08:00:05.000Z"), // 新日志
      log("b@cet4", "good", "2026-11-02T08:00:00.000Z"),
    ];
    const result = mergeLogs(local, incoming);
    expect(result.added).toBe(2);
    expect(result.skipped).toBe(1);
    expect(result.merged.length).toBe(3);
  });

  it("logKey 以秒级为单位", () => {
    expect(logKey(log("a@cet4", "good", "2026-11-02T08:00:00.100Z"))).toBe(
      logKey(log("a@cet4", "good", "2026-11-02T08:00:00.900Z"))
    );
  });

  it("词书合并：内置忽略；自定义创建与词表并集去重", () => {
    const local: Deck[] = [
      { id: "cet4", name: "四级", type: "builtin", words: [] },
      { id: "custom-00000001", name: "我的", type: "custom", words: ["a"] },
    ];
    const incoming = [
      { id: "cet4", name: "四级", type: "builtin" as const },
      { id: "custom-00000001", name: "我的", type: "custom" as const, words: ["b", "A"] },
      { id: "custom-00000002", name: "新书", type: "custom" as const, words: ["c", "c"] },
    ];
    const result = mergeDecks(local, incoming);
    expect(result.created).toEqual(["custom-00000002"]);
    expect(result.wordAdds).toEqual([{ deckId: "custom-00000001", added: 1 }]);
    expect(result.decks.find((d) => d.id === "custom-00000001")?.words).toEqual(["a", "b"]);
    expect(result.decks.find((d) => d.id === "custom-00000002")?.words).toEqual(["c"]);
    expect(result.decks.find((d) => d.id === "cet4")?.words).toEqual([]);
  });

  it("由合并日志重建卡片：保留收藏、补建新卡、未复习卡保持原样", () => {
    const local: Card[] = [newCardRow("a@cet4", "cet4", "a", true), newCardRow("b@cet4", "cet4", "b", false)];
    const logs = [log("a@cet4", "good", "2026-11-02T08:00:00Z"), log("c@custom-00000001", "easy", "2026-11-02T08:00:01Z")];
    const cards = rebuildCardsFromLogs(local, logs);
    const a = cards.find((c) => c.cardKey === "a@cet4");
    expect(a?.favorite).toBe(true);
    expect(a?.reps).toBe(1);
    expect(cards.find((c) => c.cardKey === "b@cet4")?.reps).toBe(0);
    const c = cards.find((c) => c.cardKey === "c@custom-00000001");
    expect(c?.deck).toBe("custom-00000001");
    expect(c?.favorite).toBe(false);
    expect(c?.reps).toBe(1);
  });

  it("导入文件校验：合法通过；format 不匹配 / 缺 logs / 非法 rating 拒绝", () => {
    const valid = {
      format: EXPORT_FORMAT,
      version: "0.1.0",
      exportedAt: "2026-11-02T08:00:00Z",
      source: { device: "pc" as const },
      decks: [{ id: "custom-00000001", name: "我的", type: "custom" as const, words: ["a"] }],
      logs: [log("a@custom-00000001", "good", "2026-11-02T08:00:00Z")],
      settings: { dailyNewTarget: 20, dailyReviewLimit: 100 },
    };
    const parsed = parseExportFile(valid);
    expect(parsed.logs.length).toBe(1);
    expect(parsed.settings?.dailyNewTarget).toBe(20);

    expect(() => parseExportFile({ ...valid, format: "other" })).toThrow();
    expect(() => parseExportFile({ ...valid, logs: undefined })).toThrow();
    expect(() =>
      parseExportFile({
        ...valid,
        logs: [{ cardKey: "a", rating: "bad", reviewedAt: "2026-11-02T08:00:00Z", elapsedMs: 1 }],
      })
    ).toThrow();
    expect(() => parseExportFile({ ...valid, decks: undefined })).toThrow();
  });

  it("导入预览统计：新增日志 / 去重 / 新卡 / 新建词书", () => {
    const file = parseExportFile({
      format: EXPORT_FORMAT,
      version: "0.1.0",
      exportedAt: "",
      source: { device: "pc" as const },
      decks: [{ id: "custom-00000002", name: "n", type: "custom" as const, words: [] }],
      logs: [log("z@cet4", "good", "2026-11-02T08:00:00Z")],
    });
    const plan = planMerge(file, [], [], []);
    expect(plan.newLogCount).toBe(1);
    expect(plan.duplicateLogCount).toBe(0);
    expect(plan.newCardKeys).toEqual(["z@cet4"]);
    expect(plan.createdDeckIds).toEqual(["custom-00000002"]);
    expect(plan.newWrongWordCount).toBe(0);
  });

  it("错题本校验与合并（V0.2.0）：按 word@deck 去重、计数取 max、时间取较新/较早", () => {
    const wrong = (word: string, deck: string, wrongCount: number, reviewCount: number, lastWrongAt: string): WrongWord => ({
      word,
      deck,
      wrongCount,
      reviewCount,
      addedAt: "2026-11-01T08:00:00Z",
      lastWrongAt,
      lastReviewAt: lastWrongAt,
    });
    const local = [wrong("abandon", "cet4", 1, 2, "2026-11-02T08:00:00Z")];
    const incoming = [
      wrong("abandon", "cet4", 3, 1, "2026-11-03T08:00:00Z"),
      wrong("zebra", "cet6", 2, 0, "2026-11-03T09:00:00Z"),
    ];
    const result = mergeWrongWords(local, incoming);
    expect(result.added).toBe(1);
    expect(result.merged.length).toBe(2);
    const abandon = result.merged.find((w) => w.word === "abandon");
    expect(abandon?.wrongCount).toBe(3); // max
    expect(abandon?.reviewCount).toBe(2); // max
    expect(abandon?.lastWrongAt).toBe("2026-11-03T08:00:00Z"); // 较新
    expect(abandon?.addedAt).toBe("2026-11-01T08:00:00Z"); // 较早
  });

  it("导出文件缺 wrongWords（旧版 0.1.0）可正常解析；非法 wrongWords 拒绝", () => {
    const base = {
      format: EXPORT_FORMAT,
      version: "0.1.0",
      exportedAt: "",
      source: { device: "pc" as const },
      decks: [],
      logs: [],
    };
    expect(parseExportFile(base).wrongWords).toBeUndefined();
    const withWrong = parseExportFile({
      ...base,
      wrongWords: [{ word: "a", deck: "cet4", wrongCount: 1, reviewCount: 0, addedAt: "", lastWrongAt: "", lastReviewAt: "" }],
    });
    expect(withWrong.wrongWords?.length).toBe(1);
    expect(() => parseExportFile({ ...base, wrongWords: "bad" })).toThrow();
    expect(() => parseExportFile({ ...base, wrongWords: [{ word: "" , deck: "cet4" }] })).toThrow();
  });
});
