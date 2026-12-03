/** S6.7（FIX-Q6）：学习页数据门面（store）。
 *
 * 目的：StudyPage 不再直接 `import { db }` 做多表操作；「三环节齐全 → 统一结算」的原子事务在此集中，
 * 页面只负责 UI 与阶段推进。纯逻辑（阶段定位/加权/错题判定）仍在 `lib/stages.ts`。
 */
import type { Card, Deck } from "@contracts";
import { db } from "./db";
import { markLastStudy } from "./data-guard";
import { rateCard, valueToRating } from "./srs";
import { canSettle, computeRating, needsWrongEntry } from "./stages";
import type { StageScores } from "./settings";
import { recordWrong } from "./wrongbook";

/** 词书列表（学习页顶部展示当前词书名） */
export async function getDecks(): Promise<Deck[]> {
  return db.decks.toArray();
}

export async function getCard(cardKey: string): Promise<Card | null> {
  return (await db.cards.get(cardKey)) ?? null;
}

export interface SettleInput {
  cardKey: string;
  scores: StageScores;
  /** 本词从出现到结算的耗时（ms，写日志用） */
  elapsedMs: number;
  now?: Date;
}

export interface SettleOutcome {
  /** 是否真正写入（不满足结算条件时为 false） */
  settled: boolean;
  /** 结算后的卡片（卡片已不存在 → null） */
  card: Card | null;
  /** 本次是否进错题本 */
  isWrong: boolean;
}

/**
 * 三环节齐全且未结算 → 一次事务写「卡片 + 复习日志 +（可能）错题本」，并记录"上次学习"。
 * 与 S1.5 T1.5-9a 行为一致（加权评分、一次复习只结算一次）。
 */
export async function settleCard(input: SettleInput): Promise<SettleOutcome> {
  const { cardKey, scores, elapsedMs, now = new Date() } = input;
  const current = await getCard(cardKey);
  if (!canSettle(scores)) return { settled: false, card: current, isWrong: false };
  if (!current) return { settled: true, card: null, isWrong: false };

  const rating = computeRating(scores);
  const next = rateCard(current, rating, now);
  const isWrong = needsWrongEntry(scores);
  await db.transaction("rw", db.cards, db.reviewLogs, db.wrongWords, async () => {
    await db.cards.put(next);
    await db.reviewLogs.add({
      cardKey,
      rating: valueToRating(rating),
      reviewedAt: now.toISOString(),
      elapsedMs: Math.max(0, Math.round(elapsedMs)),
    });
    if (isWrong) await recordWrong(next.word, next.deck, now);
  });
  markLastStudy(now);
  return { settled: true, card: next, isWrong };
}
