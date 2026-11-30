import type { Card, Deck } from "@contracts";
import { db } from "./db";
import { markCleared } from "./data-guard";
import { getWordLookup } from "./dict";
import { genCustomDeckId } from "./ids";
import { saveStudyQueue } from "./settings";
import { newCardRow } from "./srs";

export function cardKeyFor(word: string, deckId: string): string {
  return `${word}@${deckId}`;
}

/** 新建自定义词书（可选复制现有词书词表；不复制复习进度，蓝图 §4.7） */
export async function createCustomDeck(name: string, copyFromDeckId?: string): Promise<Deck> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("词书名称不能为空");
  if (trimmed.length > 20) throw new Error("词书名称不能超过 20 字");
  const decks = await db.decks.toArray();
  if (decks.some((d) => d.name === trimmed)) throw new Error(`已存在同名词书：${trimmed}`);

  const deck: Deck = { id: genCustomDeckId(), name: trimmed, type: "custom", words: [] };
  if (copyFromDeckId) {
    const src = decks.find((d) => d.id === copyFromDeckId);
    if (src) deck.words = [...src.words];
  }
  const cards = deck.words.map((w) => newCardRow(cardKeyFor(w, deck.id), deck.id, w));
  await db.transaction("rw", db.decks, db.cards, async () => {
    await db.decks.put(deck);
    for (let i = 0; i < cards.length; i += 1000) await db.cards.bulkPut(cards.slice(i, i + 1000));
  });
  return deck;
}

/** 添加词（单条/批量）：自定义词书去重追加 + 建卡；返回新增/已存在数量 */
export async function addWordsToDeck(deckId: string, words: string[]): Promise<{ added: number; skipped: number }> {
  const deck = await db.decks.get(deckId);
  if (!deck) throw new Error("词书不存在");
  if (deck.type === "builtin") throw new Error("内置词书词表不可修改");

  const existSet = new Set(deck.words.map((w) => w.toLowerCase()));
  const cards: Card[] = [];
  let added = 0;
  let skipped = 0;
  for (const raw of words) {
    const word = raw.trim();
    if (!word) continue;
    const key = word.toLowerCase();
    if (existSet.has(key)) {
      skipped += 1;
      continue;
    }
    existSet.add(key);
    deck.words.push(word);
    cards.push(newCardRow(cardKeyFor(word, deckId), deckId, word));
    added += 1;
  }
  await db.transaction("rw", db.decks, db.cards, async () => {
    await db.decks.put(deck);
    for (let i = 0; i < cards.length; i += 1000) await db.cards.bulkPut(cards.slice(i, i + 1000));
  });
  return { added, skipped };
}

/** 批量添加预览：逐词匹配 ECDICT（数据来自首启导入的 words 表；未匹配仅存原文，蓝图 §4.7） */
export async function previewBatchWords(words: string[]): Promise<{ word: string; matched: boolean }[]> {
  const lookup = await getWordLookup();
  return words
    .map((w) => w.trim())
    .filter(Boolean)
    .map((word) => ({ word, matched: lookup.has(word.toLowerCase()) }));
}

export async function renameDeck(deckId: string, name: string): Promise<void> {
  const deck = await db.decks.get(deckId);
  if (!deck) throw new Error("词书不存在");
  if (deck.type === "builtin") throw new Error("内置词书不可重命名");
  const trimmed = name.trim();
  if (!trimmed) throw new Error("词书名称不能为空");
  if (trimmed.length > 20) throw new Error("词书名称不能超过 20 字");
  const decks = await db.decks.toArray();
  if (decks.some((d) => d.id !== deckId && d.name === trimmed)) throw new Error(`已存在同名词书：${trimmed}`);
  await db.decks.update(deckId, { name: trimmed });
}

/** 删除词书：连带删除该词书卡片与复习记录、错题本记录与学习队列快照（T1.5-9b） */
export async function deleteDeck(deckId: string): Promise<void> {
  const deck = await db.decks.get(deckId);
  if (!deck) return;
  if (deck.type === "builtin") throw new Error("内置词书不可删除");
  const keys = deck.words.map((w) => cardKeyFor(w, deck.id));
  await db.transaction("rw", db.decks, db.cards, db.reviewLogs, db.wrongWords, async () => {
    await db.decks.delete(deckId);
    await db.cards.bulkDelete(keys);
    for (const key of keys) {
      const ids = await db.reviewLogs.where("cardKey").equals(key).primaryKeys();
      if (ids.length) await db.reviewLogs.bulkDelete(ids);
    }
    const wrongPairs = await db.wrongWords.where("deck").equals(deckId).primaryKeys();
    if (wrongPairs.length) await db.wrongWords.bulkDelete(wrongPairs);
  });
  await saveStudyQueue(null);
  markCleared();
}

async function resetCardsAndLogs(keys: string[], deckId: string): Promise<void> {
  const cards = await db.cards.bulkGet(keys);
  const reset = cards
    .filter((c): c is NonNullable<typeof c> => Boolean(c))
    .map((c) => newCardRow(c.cardKey, c.deck, c.word, c.favorite));
  await db.transaction("rw", db.cards, db.reviewLogs, db.wrongWords, async () => {
    for (let i = 0; i < reset.length; i += 1000) await db.cards.bulkPut(reset.slice(i, i + 1000));
    for (const key of keys) {
      const ids = await db.reviewLogs.where("cardKey").equals(key).primaryKeys();
      if (ids.length) await db.reviewLogs.bulkDelete(ids);
    }
    const wrongPairs = await db.wrongWords.where("deck").equals(deckId).primaryKeys();
    if (wrongPairs.length) await db.wrongWords.bulkDelete(wrongPairs);
  });
  await saveStudyQueue(null);
  markCleared();
}

/** 清除学习记录：重置该词书卡片与日志，词表与收藏保留（蓝图 §4.7） */
export async function clearDeckLearning(deckId: string): Promise<void> {
  const deck = await db.decks.get(deckId);
  if (!deck) return;
  await resetCardsAndLogs(deck.words.map((w) => cardKeyFor(w, deck.id)), deckId);
  markCleared();
}

/** 清除全部学习数据：所有词书卡片/日志重置 + 错题本清空 + 队列快照清空，词表与收藏保留（设置→数据） */
export async function clearAllLearning(): Promise<void> {
  const cards = await db.cards.toArray();
  const reset = cards.map((c) => newCardRow(c.cardKey, c.deck, c.word, c.favorite));
  await db.transaction("rw", db.cards, db.reviewLogs, db.wrongWords, async () => {
    await db.reviewLogs.clear();
    await db.cards.clear();
    await db.wrongWords.clear();
    for (let i = 0; i < reset.length; i += 1000) await db.cards.bulkPut(reset.slice(i, i + 1000));
  });
  await saveStudyQueue(null);
  markCleared();
}

/** 收藏切换（收藏为卡属性，不改进度，蓝图 §4.1） */
export async function toggleFavorite(cardKey: string, favorite: boolean): Promise<void> {
  await db.cards.update(cardKey, { favorite });
}

/** 某词书已学词数（首页卡片进度） */
export function learnedCountOf(cards: Card[], deckId: string): number {
  return cards.filter((c) => c.deck === deckId && c.reps > 0).length;
}
