import type { Card, Deck, WordRecord } from "@contracts";
import { db } from "./db";
import { DEFAULT_LEARNING_SETTINGS } from "./settings";
import { newCardRow } from "./srs";

export interface DictManifest {
  version: string;
  generatedAt: string;
  source: { dicts: string[]; ecdict: string };
  decks: { id: string; name: string; file: string; count: number }[];
}

export const BUILTIN_DECK_NAMES: Record<string, string> = {
  cet4: "四级",
  cet6: "六级",
  kaoyan: "考研",
};

const INIT_VERSION_KEY = "db-init-version";

let wordLookupCache: Map<string, WordRecord> | null = null;

/** 词条查找（批量添加/加入词书用；数据来自首启导入的 words 表） */
export async function getWordLookup(): Promise<Map<string, WordRecord>> {
  if (!wordLookupCache) {
    const rows = await db.words.toArray();
    wordLookupCache = new Map(rows.map((w) => [w.word.toLowerCase(), w]));
  }
  return wordLookupCache;
}

export function invalidateWordLookup(): void {
  wordLookupCache = null;
}

export async function findWordRecord(word: string): Promise<WordRecord | null> {
  const map = await getWordLookup();
  return map.get(word.trim().toLowerCase()) ?? null;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`加载失败：${url}（HTTP ${res.status}）`);
  return (await res.json()) as T;
}

/** 首启初始化：导入词库 → 内置词书 → 全部新卡（分块写库，幂等） */
export async function initDatabaseIfNeeded(onProgress?: (step: string) => void): Promise<void> {
  const done = await db.settings.get(INIT_VERSION_KEY);
  if (done) return;

  const base = import.meta.env.BASE_URL.endsWith("/") ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
  onProgress?.("加载词库清单…");
  const manifest = await fetchJson<DictManifest>(`${base}dicts/manifest.json`);

  const deckRecords = new Map<string, WordRecord[]>();
  for (const d of manifest.decks) {
    onProgress?.(`加载词库：${d.name}（${d.count} 词）…`);
    const records = await fetchJson<WordRecord[]>(`${base}dicts/${d.file}`);
    deckRecords.set(d.id, records);
  }

  const wordMap = new Map<string, WordRecord>();
  for (const records of deckRecords.values()) {
    for (const r of records) wordMap.set(r.word.toLowerCase(), r);
  }

  onProgress?.("写入词库与卡片…");
  const cards: Card[] = [];
  const decks: Deck[] = [];
  for (const d of manifest.decks) {
    const records = deckRecords.get(d.id) ?? [];
    decks.push({ id: d.id, name: d.name, type: "builtin", words: records.map((r) => r.word) });
    for (const r of records) cards.push(newCardRow(`${r.word}@${d.id}`, d.id, r.word));
  }

  await db.transaction("rw", db.words, db.decks, db.cards, db.settings, async () => {
    const words = [...wordMap.values()];
    for (let i = 0; i < words.length; i += 1000) {
      await db.words.bulkPut(words.slice(i, i + 1000));
    }
    await db.decks.bulkPut(decks);
    for (let i = 0; i < cards.length; i += 1000) {
      await db.cards.bulkPut(cards.slice(i, i + 1000));
    }
    await db.settings.put({ key: "learningSettings", value: { ...DEFAULT_LEARNING_SETTINGS } });
    await db.settings.put({ key: "selectedDeckIds", value: manifest.decks.map((d) => d.id) });
    await db.settings.put({ key: INIT_VERSION_KEY, value: manifest.version });
  });
  invalidateWordLookup();
  onProgress?.("初始化完成");
}
