import type { Card, Deck, ReviewLog, WrongWord } from "@contracts";
import { rebuildCardFromLogs, splitCardKey } from "./srs";
import { wrongKey } from "./wrongbook";

export const EXPORT_FORMAT = "cet-vocab-export";

export interface ExportSource {
  device: "pc" | "phone";
  appVersion?: string;
}

export interface ExportDeck {
  id: string;
  name: string;
  type: "builtin" | "custom";
  /** 仅自定义词书携带词表（内置词表来自数据文件，蓝图 §4.5） */
  words?: string[];
}

export interface ExportSettings {
  dailyNewTarget: number;
  dailyReviewLimit: number;
  studyMode?: string;
}

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: string;
  exportedAt: string;
  source: ExportSource;
  decks: ExportDeck[];
  cards?: Card[];
  logs: ReviewLog[];
  /** V0.2.0（S1.5）：错题本记录，旧文件可能缺失 */
  wrongWords?: WrongWord[];
  settings?: ExportSettings;
}

const RATINGS = new Set(["again", "hard", "good", "easy"]);

export function logKey(log: ReviewLog): string {
  // 蓝图 §4.5：按 (cardKey, reviewedAt) 去重，相同秒级保留一条
  return `${log.cardKey}@${Math.floor(new Date(log.reviewedAt).getTime() / 1000)}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseDeck(raw: unknown, index: number): ExportDeck {
  if (!isRecord(raw)) throw new Error(`decks[${index}] 不是对象`);
  const id = raw.id;
  const name = raw.name;
  const type = raw.type;
  if (typeof id !== "string" || !id) throw new Error(`decks[${index}].id 缺失`);
  if (typeof name !== "string" || !name) throw new Error(`decks[${index}].name 缺失`);
  if (type !== "builtin" && type !== "custom") throw new Error(`decks[${index}].type 非法`);
  if (raw.words !== undefined && !Array.isArray(raw.words)) throw new Error(`decks[${index}].words 非法`);
  return { id, name, type, words: Array.isArray(raw.words) ? (raw.words as string[]) : undefined };
}

function parseLog(raw: unknown, index: number): ReviewLog {
  if (!isRecord(raw)) throw new Error(`logs[${index}] 不是对象`);
  const { cardKey, rating, reviewedAt, elapsedMs } = raw;
  if (typeof cardKey !== "string" || !cardKey) throw new Error(`logs[${index}].cardKey 缺失`);
  if (typeof rating !== "string" || !RATINGS.has(rating)) throw new Error(`logs[${index}].rating 非法`);
  if (typeof reviewedAt !== "string" || Number.isNaN(new Date(reviewedAt).getTime())) {
    throw new Error(`logs[${index}].reviewedAt 非法`);
  }
  if (typeof elapsedMs !== "number") throw new Error(`logs[${index}].elapsedMs 缺失`);
  return { cardKey, rating: rating as ReviewLog["rating"], reviewedAt, elapsedMs };
}

function parseSettings(raw: unknown): ExportSettings | undefined {
  if (!isRecord(raw)) return undefined;
  const dailyNewTarget = Number(raw.dailyNewTarget);
  const dailyReviewLimit = Number(raw.dailyReviewLimit);
  if (!Number.isFinite(dailyNewTarget) || !Number.isFinite(dailyReviewLimit)) return undefined;
  return { dailyNewTarget, dailyReviewLimit, studyMode: typeof raw.studyMode === "string" ? raw.studyMode : undefined };
}

function parseWrongWord(raw: unknown, index: number): WrongWord {
  if (!isRecord(raw)) throw new Error(`wrongWords[${index}] 不是对象`);
  const word = raw.word;
  const deck = raw.deck;
  if (typeof word !== "string" || !word) throw new Error(`wrongWords[${index}].word 缺失`);
  if (typeof deck !== "string" || !deck) throw new Error(`wrongWords[${index}].deck 缺失`);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    word,
    deck,
    wrongCount: num(raw.wrongCount),
    reviewCount: num(raw.reviewCount),
    addedAt: str(raw.addedAt),
    lastWrongAt: str(raw.lastWrongAt),
    lastReviewAt: str(raw.lastReviewAt),
  };
}

/** 校验导入文件（蓝图 §4.5：format 不匹配或字段缺失 → 拒绝导入） */
export function parseExportFile(raw: unknown): ExportFile {
  if (!isRecord(raw)) throw new Error("导入内容不是有效的 JSON 对象");
  if (raw.format !== EXPORT_FORMAT) throw new Error("format 不匹配：需要 cet-vocab-export");
  if (typeof raw.version !== "string") throw new Error("version 缺失");
  if (!Array.isArray(raw.decks)) throw new Error("decks 缺失");
  if (!Array.isArray(raw.logs)) throw new Error("logs 缺失");
  if (raw.wrongWords !== undefined && !Array.isArray(raw.wrongWords)) throw new Error("wrongWords 非法");
  const decks = raw.decks.map(parseDeck);
  const logs = raw.logs.map(parseLog);
  const wrongWords = Array.isArray(raw.wrongWords) ? (raw.wrongWords as unknown[]).map(parseWrongWord) : undefined;
  const source: ExportSource =
    isRecord(raw.source) && (raw.source.device === "pc" || raw.source.device === "phone")
      ? { device: raw.source.device, appVersion: typeof raw.source.appVersion === "string" ? raw.source.appVersion : undefined }
      : { device: "pc" };
  return {
    format: EXPORT_FORMAT,
    version: raw.version,
    exportedAt: typeof raw.exportedAt === "string" ? raw.exportedAt : new Date().toISOString(),
    source,
    decks,
    cards: Array.isArray(raw.cards) ? (raw.cards as Card[]) : undefined,
    logs,
    wrongWords,
    settings: parseSettings(raw.settings),
  };
}

/** 日志合并：按 (cardKey, 秒级 reviewedAt) 去重 */
export function mergeLogs(local: ReviewLog[], incoming: ReviewLog[]): { merged: ReviewLog[]; added: number; skipped: number } {
  const seen = new Set(local.map(logKey));
  const merged = [...local];
  let added = 0;
  let skipped = 0;
  for (const log of incoming) {
    const key = logKey(log);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    merged.push(log);
    added += 1;
  }
  return { merged, added, skipped };
}

function dedupeWords(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const k = w.trim().toLowerCase();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(w.trim());
  }
  return out;
}

/** 词书合并：内置忽略；自定义按 id（本地无 → 创建含词表；本地有 → 词表取并集去重） */
export function mergeDecks(
  local: Deck[],
  incoming: ExportDeck[]
): { decks: Deck[]; created: string[]; wordAdds: { deckId: string; added: number }[] } {
  const result: Deck[] = local.map((d) => ({ ...d, words: [...d.words] }));
  const created: string[] = [];
  const wordAdds: { deckId: string; added: number }[] = [];
  for (const inc of incoming) {
    if (inc.type === "builtin") continue;
    const existing = result.find((d) => d.id === inc.id);
    if (!existing) {
      result.push({ id: inc.id, name: inc.name, type: "custom", words: dedupeWords(inc.words ?? []) });
      created.push(inc.id);
      continue;
    }
    const before = existing.words.length;
    existing.words = dedupeWords([...existing.words, ...(inc.words ?? [])]);
    if (existing.words.length > before) wordAdds.push({ deckId: inc.id, added: existing.words.length - before });
  }
  return { decks: result, created, wordAdds };
}

/** 由合并后的日志重算全部卡片（保留收藏标记；日志引用的新卡补建） */
export function rebuildCardsFromLogs(localCards: Card[], mergedLogs: ReviewLog[]): Card[] {
  const logsByCard = new Map<string, ReviewLog[]>();
  for (const log of mergedLogs) {
    const arr = logsByCard.get(log.cardKey) ?? [];
    arr.push(log);
    logsByCard.set(log.cardKey, arr);
  }
  const localByKey = new Map(localCards.map((c) => [c.cardKey, c]));
  const out: Card[] = [];
  for (const card of localCards) {
    const logs = logsByCard.get(card.cardKey);
    if (!logs || logs.length === 0) {
      out.push(card);
      continue;
    }
    const { word, deck } = splitKey(card.cardKey);
    out.push(rebuildOne(card.cardKey, deck, word, logs, card.favorite));
  }
  for (const [key, logs] of logsByCard) {
    if (localByKey.has(key)) continue;
    const { word, deck } = splitKey(key);
    out.push(rebuildOne(key, deck, word, logs, false));
  }
  return out;
}

function splitKey(cardKey: string): { word: string; deck: string } {
  return splitCardKey(cardKey);
}

function rebuildOne(cardKey: string, deck: string, word: string, logs: ReviewLog[], favorite: boolean): Card {
  return rebuildCardFromLogs(cardKey, deck, word, logs, favorite);
}

export interface MergePlan {
  newLogCount: number;
  duplicateLogCount: number;
  newCardKeys: string[];
  createdDeckIds: string[];
  deckWordAdds: { deckId: string; added: number }[];
  /** 错题本新增条数（V0.2.0） */
  newWrongWordCount: number;
}

/** 错题本合并（契约 §6.8）：按 word@deck 去重；计数取 max；lastWrongAt/lastReviewAt 取较新，addedAt 取较早 */
export function mergeWrongWords(
  local: WrongWord[],
  incoming: WrongWord[]
): { merged: WrongWord[]; added: number } {
  const map = new Map<string, WrongWord>();
  for (const row of local) map.set(wrongKey(row.word, row.deck), row);
  let added = 0;
  const later = (a: string, b: string) => (new Date(a).getTime() >= new Date(b).getTime() ? a || b : b || a);
  const earlier = (a: string, b: string) => {
    if (!a) return b;
    if (!b) return a;
    return new Date(a).getTime() <= new Date(b).getTime() ? a : b;
  };
  for (const inc of incoming) {
    const key = wrongKey(inc.word, inc.deck);
    const cur = map.get(key);
    if (!cur) {
      map.set(key, { ...inc });
      added += 1;
      continue;
    }
    map.set(key, {
      word: cur.word,
      deck: cur.deck,
      wrongCount: Math.max(cur.wrongCount, inc.wrongCount),
      reviewCount: Math.max(cur.reviewCount, inc.reviewCount),
      addedAt: earlier(cur.addedAt, inc.addedAt),
      lastWrongAt: later(cur.lastWrongAt, inc.lastWrongAt),
      lastReviewAt: later(cur.lastReviewAt, inc.lastReviewAt),
    });
  }
  return { merged: [...map.values()], added };
}

/** 导入预览统计（蓝图 §4.5 导入流程；V0.2.0 增加错题本新增条数） */
export function planMerge(
  file: ExportFile,
  localLogs: ReviewLog[],
  localCards: Card[],
  localDecks: Deck[],
  localWrongWords: WrongWord[] = []
): MergePlan {
  const { added, skipped } = mergeLogs(localLogs, file.logs);
  const localKeys = new Set(localCards.map((c) => c.cardKey));
  const newCardKeys = [...new Set(file.logs.map((l) => l.cardKey))].filter((k) => !localKeys.has(k));
  const localCustom = new Set(localDecks.filter((d) => d.type === "custom").map((d) => d.id));
  const createdDeckIds = file.decks.filter((d) => d.type === "custom" && !localCustom.has(d.id)).map((d) => d.id);
  const merged = mergeDecks(localDecks, file.decks);
  const localWrongKeysSet = new Set(localWrongWords.map((w) => wrongKey(w.word, w.deck)));
  const newWrongWordCount = (file.wrongWords ?? []).filter((w) => !localWrongKeysSet.has(wrongKey(w.word, w.deck))).length;
  return { newLogCount: added, duplicateLogCount: skipped, newCardKeys, createdDeckIds, deckWordAdds: merged.wordAdds, newWrongWordCount };
}
