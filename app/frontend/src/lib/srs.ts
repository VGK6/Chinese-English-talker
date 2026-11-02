import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  type Card as FsrsCard,
  type Grade,
} from "ts-fsrs";
import type { Card, ReviewLog } from "@contracts";

export type RatingValue = 1 | 2 | 3 | 4;

/** 关闭 fuzz：日志重放（导入合并/清除学习记录重算）需要确定性（蓝图 §4.5） */
const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

const GRADE_BY_VALUE: Record<RatingValue, Grade> = {
  1: Rating.Again,
  2: Rating.Hard,
  3: Rating.Good,
  4: Rating.Easy,
};

export function ratingToValue(rating: ReviewLog["rating"]): RatingValue {
  switch (rating) {
    case "again":
      return 1;
    case "hard":
      return 2;
    case "good":
      return 3;
    case "easy":
      return 4;
  }
}

export function valueToRating(value: RatingValue): ReviewLog["rating"] {
  return value === 1 ? "again" : value === 2 ? "hard" : value === 3 ? "good" : "easy";
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** 新卡（state=0，due=now，无复习记录） */
export function newCardRow(
  cardKey: string,
  deck: string,
  word: string,
  favorite = false,
  now: Date = new Date()
): Card {
  const c = createEmptyCard(now);
  return {
    cardKey,
    deck,
    word,
    state: c.state,
    stability: c.stability,
    difficulty: c.difficulty,
    due: c.due.toISOString(),
    reps: c.reps,
    lapses: c.lapses,
    lastReview: "",
    favorite,
  };
}

function toFsrsCard(card: Card, now: Date): FsrsCard {
  const last = card.lastReview ? new Date(card.lastReview) : undefined;
  const due = new Date(card.due);
  const ref = last ? last.getTime() : now.getTime();
  return {
    due,
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: Math.max(0, Math.floor((now.getTime() - ref) / 86_400_000)),
    scheduled_days: Math.max(0, Math.floor((due.getTime() - ref) / 86_400_000)),
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: last,
    learning_steps: 0,
  };
}

function fromFsrsCard(c: FsrsCard, base: Card): Card {
  return {
    ...base,
    state: c.state,
    stability: round(c.stability),
    difficulty: round(c.difficulty),
    due: c.due.toISOString(),
    reps: c.reps,
    lapses: c.lapses,
    lastReview: c.last_review ? c.last_review.toISOString() : "",
  };
}

/** 评分（1~4）→ 新卡片状态（ts-fsrs 调度） */
export function rateCard(card: Card, value: RatingValue, now: Date = new Date()): Card {
  const { card: next } = scheduler.next(toFsrsCard(card, now), now, GRADE_BY_VALUE[value]);
  return fromFsrsCard(next, card);
}

/** cardKey 规则：word@deck（契约 §5） */
export function splitCardKey(cardKey: string): { word: string; deck: string } {
  const idx = cardKey.lastIndexOf("@");
  return idx === -1 ? { word: cardKey, deck: "" } : { word: cardKey.slice(0, idx), deck: cardKey.slice(idx + 1) };
}

/** 由 ReviewLog 重放重算卡片状态（唯一事实：状态永远由日志重算，蓝图 §4.5） */
export function rebuildCardFromLogs(
  cardKey: string,
  deck: string,
  word: string,
  logs: ReviewLog[],
  favorite = false
): Card {
  const sorted = [...logs].sort((a, b) => new Date(a.reviewedAt).getTime() - new Date(b.reviewedAt).getTime());
  const firstTime = sorted.length ? new Date(sorted[0].reviewedAt) : new Date();
  let card = newCardRow(cardKey, deck, word, favorite, firstTime);
  for (const log of sorted) {
    card = rateCard(card, ratingToValue(log.rating), new Date(log.reviewedAt));
  }
  return card;
}
