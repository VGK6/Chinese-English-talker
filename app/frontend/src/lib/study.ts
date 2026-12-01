import type { Card } from "@contracts";
import { db } from "./db";
import { endOfDay, isYesterday } from "./ids";
import {
  getLearningSettings,
  getSelectedDeckIds,
  getWrongQueueBuiltAt,
  setWrongQueueBuiltAt,
  type StudyQueue,
  type StudyQueueItem,
} from "./settings";
import { markWrongInjected, planWrongInjection, wrongKey } from "./wrongbook";

export type StudyMode = "learn" | "review";

/**
 * 待复习判定（S5 蓝图 §九.3）：到期卡（reps>0 且 due ≤ 今日）∪ 昨日新卡（reps>0 且 lastReview 为昨天）。
 * 昨日新卡即使 FSRS 把到期日排到更晚，也纳入当日复习（巩固昨日所学）。
 */
export function cardIsDue(card: Card, now: Date = new Date()): boolean {
  if (card.reps <= 0) return false;
  if (new Date(card.due).getTime() <= endOfDay(now).getTime()) return true;
  return isYesterday(card.lastReview, now);
}

/**
 * 构建学习队列（蓝图 §4.2 / §4.8）：
 * 错题注入（必现 + 加权随机 min5）→ 到期复习优先（due 升序，受复习上限约束）→ 新词按词书顺序补足每日目标。
 */
export async function buildSession(mode: StudyMode, now: Date = new Date()): Promise<StudyQueue> {
  const deckIds = await getSelectedDeckIds();
  if (deckIds.length === 0) throw new Error("请先勾选词书");

  const settings = await getLearningSettings();
  const decksRaw = await db.decks.bulkGet(deckIds);
  const decks = decksRaw.filter((d): d is NonNullable<typeof d> => Boolean(d));

  const allCards = (await db.cards.toArray()).filter((c) => deckIds.includes(c.deck));
  const byKey = new Map(allCards.map((c) => [c.cardKey, c]));

  // 错题注入：上一轮出错 → 必现；其余每轮随机抽 min(候选数,5)（按 wrongCount 加权）
  const lastBuiltAt = await getWrongQueueBuiltAt();
  const wrongRows = (await db.wrongWords.toArray()).filter((w) => deckIds.includes(w.deck));
  const plan = planWrongInjection(wrongRows, lastBuiltAt);
  const injectedRows = [...plan.mandatory, ...plan.sampled].filter((row) => byKey.has(wrongKey(row.word, row.deck)));
  const injectedItems: StudyQueueItem[] = injectedRows.map((row) => ({ cardKey: wrongKey(row.word, row.deck), isNew: false }));

  const dueCards = allCards
    .filter((c) => cardIsDue(c, now))
    .sort((a, b) => new Date(a.due).getTime() - new Date(b.due).getTime());
  const dueItems: StudyQueueItem[] = dueCards
    .slice(0, settings.dailyReviewLimit)
    .map((c) => ({ cardKey: c.cardKey, isNew: false }));

  const newItems: StudyQueueItem[] = [];
  if (mode === "learn") {
    outer: for (const deck of decks) {
      for (const word of deck.words) {
        const card = byKey.get(`${word}@${deck.id}`);
        if (!card || card.state !== 0 || card.reps !== 0) continue;
        newItems.push({ cardKey: card.cardKey, isNew: true });
        if (newItems.length >= settings.dailyNewTarget) break outer;
      }
    }
  }

  // 去重合并：注入最前 → 到期 → 新词
  const seen = new Set<string>();
  const items: StudyQueueItem[] = [];
  for (const item of [...injectedItems, ...dueItems, ...newItems]) {
    if (seen.has(item.cardKey)) continue;
    seen.add(item.cardKey);
    items.push(item);
  }

  if (injectedRows.length > 0) {
    await markWrongInjected(injectedRows, now);
  }
  await setWrongQueueBuiltAt(now.getTime());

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
