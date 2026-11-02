import type { Card } from "@contracts";
import { db } from "./db";
import { endOfDay } from "./ids";
import { getLearningSettings, getSelectedDeckIds, type StudyQueue, type StudyQueueItem } from "./settings";

export type StudyMode = "learn" | "review";

/** 到期判定：已复习过（reps>0）且 due ≤ 今日（蓝图 §4.2 队列规则） */
export function cardIsDue(card: Card, now: Date = new Date()): boolean {
  return card.reps > 0 && new Date(card.due).getTime() <= endOfDay(now).getTime();
}

/** 构建学习队列：到期复习优先（due 升序，受复习上限约束）→ 新词按词书顺序补足每日目标 */
export async function buildSession(mode: StudyMode, now: Date = new Date()): Promise<StudyQueue> {
  const deckIds = await getSelectedDeckIds();
  if (deckIds.length === 0) throw new Error("请先勾选词书");

  const settings = await getLearningSettings();
  const decksRaw = await db.decks.bulkGet(deckIds);
  const decks = decksRaw.filter((d): d is NonNullable<typeof d> => Boolean(d));

  const allCards = (await db.cards.toArray()).filter((c) => deckIds.includes(c.deck));
  const byKey = new Map(allCards.map((c) => [c.cardKey, c]));

  const dueCards = allCards
    .filter((c) => cardIsDue(c, now))
    .sort((a, b) => new Date(a.due).getTime() - new Date(b.due).getTime());
  const dueItems: StudyQueueItem[] = dueCards
    .slice(0, settings.dailyReviewLimit)
    .map((c) => ({ cardKey: c.cardKey, isNew: false }));

  const items: StudyQueueItem[] = [...dueItems];
  if (mode === "learn") {
    outer: for (const deck of decks) {
      for (const word of deck.words) {
        const card = byKey.get(`${word}@${deck.id}`);
        if (!card || card.state !== 0 || card.reps !== 0) continue;
        items.push({ cardKey: card.cardKey, isNew: true });
        if (items.length - dueItems.length >= settings.dailyNewTarget) break outer;
      }
    }
  }

  return {
    items,
    decks: deckIds,
    retried: [],
    skipped: [],
    createdAt: now.toISOString(),
  };
}

/** 某卡是否还有待复习（用于首页"开始复习"按钮禁用判断） */
export async function hasDueCards(now: Date = new Date()): Promise<boolean> {
  const deckIds = await getSelectedDeckIds();
  if (deckIds.length === 0) return false;
  const cards = await db.cards.toArray();
  return cards.some((c) => deckIds.includes(c.deck) && cardIsDue(c, now));
}

export async function getNewWordsLeft(now: Date = new Date()): Promise<number> {
  const deckIds = await getSelectedDeckIds();
  if (deckIds.length === 0) return 0;
  const cards = await db.cards.toArray();
  return cards.filter((c) => deckIds.includes(c.deck) && c.state === 0 && c.reps === 0).length;
}
