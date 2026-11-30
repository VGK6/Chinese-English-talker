/**
 * 错题本（S1.5 / 契约 0.2.0 · 蓝图 §4.8）
 * - 结算时记录答错（wrongCount+1，一次复习只计一次）
 * - 队列注入：上一轮答错的词"下一次复习必现"；其余每轮按 wrongCount 加权随机抽 min(错题数,5)
 */
import type { WrongWord } from "@contracts";
import { db } from "./db";

export function wrongKey(word: string, deck: string): string {
  return `${word}@${deck}`;
}

export async function listWrongWords(deckIds?: string[]): Promise<WrongWord[]> {
  const rows = await db.wrongWords.toArray();
  return deckIds && deckIds.length > 0 ? rows.filter((w) => deckIds.includes(w.deck)) : rows;
}

/** 结算时调用：该词任一环节 0 分 → 入错题本（已存在则 wrongCount+1，一次复习只计一次由调用方保证） */
export async function recordWrong(word: string, deck: string, now: Date = new Date()): Promise<WrongWord> {
  const key: [string, string] = [deck, word];
  const existing = await db.wrongWords.get(key);
  const at = now.toISOString();
  const row: WrongWord = existing
    ? { ...existing, wrongCount: existing.wrongCount + 1, lastWrongAt: at }
    : { word, deck, wrongCount: 1, reviewCount: 0, addedAt: at, lastWrongAt: at, lastReviewAt: "" };
  await db.wrongWords.put(row);
  return row;
}

/** 注入队列后调用：作为错题出现的复习次数 +1，记录出现时间 */
export async function markWrongInjected(rows: WrongWord[], now: Date = new Date()): Promise<void> {
  if (rows.length === 0) return;
  const at = now.toISOString();
  await db.wrongWords.bulkPut(rows.map((row) => ({ ...row, reviewCount: row.reviewCount + 1, lastReviewAt: at })));
}

export async function removeWrongWord(word: string, deck: string): Promise<void> {
  await db.wrongWords.delete([deck, word]);
}

/** 加权随机抽样（Efraimidis-Spirakis：key = u^(1/w)，等价 log(u)/w，取前 n 大）：纯函数便于单测 */
export function weightedSample<T>(items: T[], n: number, weightOf: (item: T) => number, random: () => number = Math.random): T[] {
  const count = Math.max(0, Math.min(n, items.length));
  if (count === 0) return [];
  const scored = items.map((item) => {
    const w = Math.max(1, weightOf(item));
    const u = Math.min(Math.max(random(), Number.EPSILON), 1 - Number.EPSILON);
    // u^(1/w) 单调等价于 log(u)/w；w 越大 key 越接近 0（越大）→ 越容易被抽中
    return { item, key: Math.log(u) / w };
  });
  scored.sort((a, b) => b.key - a.key);
  return scored.slice(0, count).map((s) => s.item);
}

export interface WrongInjectionPlan {
  /** 上一轮答错的词：下一次复习必现 */
  mandatory: WrongWord[];
  /** 其余错题：每轮随机抽取 min(候选数, 5)，按 wrongCount 加权 */
  sampled: WrongWord[];
}

/**
 * 计算本轮错题注入计划（纯函数）：
 * - lastWrongAt 晚于上一轮队列构建时间 → 必现；
 * - 其余按 wrongCount 加权随机抽 min(候选, 5)。
 */
export function planWrongInjection(
  wrongRows: WrongWord[],
  lastQueueBuiltAt: number | null,
  random: () => number = Math.random
): WrongInjectionPlan {
  const mandatory: WrongWord[] = [];
  const candidates: WrongWord[] = [];
  for (const row of wrongRows) {
    const wrongAt = new Date(row.lastWrongAt || row.addedAt || 0).getTime();
    if (lastQueueBuiltAt === null || wrongAt > lastQueueBuiltAt) mandatory.push(row);
    else candidates.push(row);
  }
  const sampled = weightedSample(candidates, Math.min(candidates.length, 5), (row) => Math.max(1, row.wrongCount), random);
  return { mandatory, sampled };
}
