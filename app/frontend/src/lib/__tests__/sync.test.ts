import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import type { Card } from "@contracts";
import { newCardRow } from "../srs";
import { isYesterday } from "../ids";
import { countDueNow } from "../settings";
import { cardIsDue } from "../study";
import { exportFileName } from "../export-import";
import { chatSource, listeningSource, translateSource, addToInbox } from "../inbox";
import { db } from "../db";

function yesterday(now: Date): Date {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return d;
}

function daysLater(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

describe("S5 同步与计划口径", () => {
  it("导出文件名带本地日期（验收 §8.3）", () => {
    const name = exportFileName(new Date(2026, 11, 2));
    expect(name).toBe("learning-export-2026-12-02.json");
    expect(exportFileName()).toMatch(/^learning-export-\d{4}-\d{2}-\d{2}\.json$/);
  });

  it("isYesterday 按本地日期判定", () => {
    const now = new Date(2026, 11, 2, 10, 0, 0);
    expect(isYesterday(new Date(2026, 11, 1, 23, 59, 0).toISOString(), now)).toBe(true);
    expect(isYesterday(new Date(2026, 11, 2, 0, 1, 0).toISOString(), now)).toBe(false);
    expect(isYesterday(new Date(2026, 10, 30, 12, 0, 0).toISOString(), now)).toBe(false);
    expect(isYesterday(undefined, now)).toBe(false);
    expect(isYesterday("not-a-date", now)).toBe(false);
  });

  it("待复习口径 = 到期卡 + 昨日新卡（蓝图 §九.3）", () => {
    const now = new Date();
    const dueToday = newCardRow("a@cet4", "cet4", "a");
    const futureCard = newCardRow("b@cet4", "cet4", "b");
    const yesterdayNew = newCardRow("c@cet4", "cet4", "c");
    const freshNew = newCardRow("d@cet4", "cet4", "d");

    dueToday.reps = 1;
    dueToday.due = daysLater(0);
    dueToday.lastReview = new Date(now.getTime() - 3 * 86400000).toISOString();

    futureCard.reps = 1;
    futureCard.due = daysLater(10);
    futureCard.lastReview = new Date(now.getTime() - 10 * 86400000).toISOString();

    yesterdayNew.reps = 1;
    yesterdayNew.due = daysLater(5); // FSRS 排到更晚，但昨天学过 → 今日应复习
    yesterdayNew.lastReview = yesterday(now).toISOString();

    freshNew.reps = 0; // 新卡不参与待复习

    const cards: Card[] = [dueToday, futureCard, yesterdayNew, freshNew];
    expect(countDueNow(cards, now)).toBe(2); // a（到期）+ c（昨日新卡）
    expect(cardIsDue(dueToday, now)).toBe(true);
    expect(cardIsDue(futureCard, now)).toBe(false);
    expect(cardIsDue(yesterdayNew, now)).toBe(true);
    expect(cardIsDue(freshNew, now)).toBe(false);
  });

  it("生词本来源文本规范（蓝图 §九.2）", () => {
    expect(listeningSource("听力", "英语六级听力真题", 2)).toBe("听力 · 英语六级听力真题 · 第3句");
    expect(listeningSource("听写", "素材A")).toBe("听写 · 素材A");
    expect(chatSource("日常口语")).toBe("对话 · 日常口语");
    expect(translateSource("语法")).toBe("翻译练习 · 语法");
    expect(translateSource("")).toBe("翻译练习");
  });

  it("加入生词本去重：重复加入保留首次来源与时间", async () => {
    await db.inbox.clear();
    const first = await addToInbox("abandon", "对话 · 日常口语");
    expect(first).toEqual({ added: true, existed: false });
    const second = await addToInbox("Abandon ", "翻译练习 · 语法");
    expect(second).toEqual({ added: false, existed: true });
    const rows = await db.inbox.toArray();
    expect(rows.length).toBe(1);
    expect(rows[0].word).toBe("abandon");
    expect(rows[0].source).toBe("对话 · 日常口语"); // 首次来源保留
    await db.inbox.clear();
  });
});
