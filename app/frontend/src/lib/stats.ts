import type { Card, Deck, ReviewLog, WrongWord } from "@contracts";
import { localDateKey } from "./ids";

export interface DayStat {
  date: string;
  reviews: number;
  correct: number;
}

export interface DeckProgress {
  id: string;
  name: string;
  total: number;
  learned: number;
  percent: number;
}

export interface StatsSummary {
  learnedCount: number;
  streakDays: number;
  todayReviews: number;
  /** 总正确率（good+easy / 全部日志）；无日志为 null */
  accuracy: number | null;
  days: DayStat[];
  deckProgress: DeckProgress[];
  /** 错题本词数（S1.5） */
  wrongCount: number;
  /** 答错 Top10（按 wrongCount 降序） */
  wrongTop: { word: string; deck: string; count: number }[];
}

/** 统计口径（蓝图 §4.4）：累计=已学卡数(reps>0)；连续天数=截至今日连续有日志；今日=当日日志数；正确率=(good+easy)/总数；错题=错题本记录 */
export function computeStats(
  cards: Card[],
  logs: ReviewLog[],
  decks: Deck[],
  wrongWords: WrongWord[] = [],
  now: Date = new Date()
): StatsSummary {
  const dayMap = new Map<string, { reviews: number; correct: number }>();
  for (const log of logs) {
    const day = localDateKey(new Date(log.reviewedAt));
    const row = dayMap.get(day) ?? { reviews: 0, correct: 0 };
    row.reviews += 1;
    if (log.rating === "good" || log.rating === "easy") row.correct += 1;
    dayMap.set(day, row);
  }

  const days: DayStat[] = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    const row = dayMap.get(key) ?? { reviews: 0, correct: 0 };
    days.push({ date: key, reviews: row.reviews, correct: row.correct });
  }

  const totalReviews = logs.length;
  const correctTotal = [...dayMap.values()].reduce((sum, row) => sum + row.correct, 0);
  const accuracy = totalReviews > 0 ? Math.round((correctTotal / totalReviews) * 100) : null;

  let streakDays = 0;
  const cursor = new Date(now);
  while (streakDays < 3650) {
    const key = localDateKey(cursor);
    if ((dayMap.get(key)?.reviews ?? 0) === 0) break;
    streakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const deckProgress = decks.map((d) => {
    const total = d.words.length;
    const learned = cards.filter((c) => c.deck === d.id && c.reps > 0).length;
    return { id: d.id, name: d.name, total, learned, percent: total > 0 ? Math.round((learned / total) * 100) : 0 };
  });

  return {
    learnedCount: cards.filter((c) => c.reps > 0).length,
    streakDays,
    todayReviews: dayMap.get(localDateKey(now))?.reviews ?? 0,
    accuracy,
    days,
    deckProgress,
    wrongCount: wrongWords.length,
    wrongTop: [...wrongWords]
      .sort((a, b) => b.wrongCount - a.wrongCount || a.word.localeCompare(b.word))
      .slice(0, 10)
      .map((w) => ({ word: w.word, deck: w.deck, count: w.wrongCount })),
  };
}
