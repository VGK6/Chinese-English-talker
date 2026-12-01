import type { Card, Deck, ReviewLog, WrongWord } from "@contracts";
import { CONTRACT_VERSION } from "@contracts";
import { db, type ReviewLogRow, type SnapshotRow } from "./db";
import { invalidateWordLookup } from "./dict";
import { markLastExport } from "./data-guard";
import { getLearningSettings, saveLearningSettings } from "./settings";
import { localDateKey } from "./ids";
import {
  EXPORT_FORMAT,
  mergeDecks,
  mergeLogs,
  mergeWrongWords,
  parseExportFile,
  planMerge,
  rebuildCardsFromLogs,
  type ExportFile,
  type MergePlan,
} from "./merge";
import { newCardRow } from "./srs";

const SNAPSHOT_ID = "pre-import";
const APP_VERSION = "0.5.0";

/** S5：导出文件名带日期（蓝图 §4.5/验收 §8.3）——learning-export-YYYY-MM-DD.json */
export function exportFileName(date: Date = new Date()): string {
  return `learning-export-${localDateKey(date)}.json`;
}

function isMobileViewport(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
}

/** 导出 learning-export.json（蓝图 §4.5；V0.2.0 含 wrongWords） */
export async function buildExportFile(): Promise<ExportFile> {
  const decks = await db.decks.toArray();
  const cards = await db.cards.toArray();
  const logs = (await db.reviewLogs.toArray()).map(({ id, ...rest }) => rest as ReviewLog);
  const wrongWords = await db.wrongWords.toArray();
  const settings = await getLearningSettings();
  markLastExport();
  return {
    format: EXPORT_FORMAT,
    version: CONTRACT_VERSION,
    exportedAt: new Date().toISOString(),
    source: { device: isMobileViewport() ? "phone" : "pc", appVersion: APP_VERSION },
    decks: decks.map((d) =>
      d.type === "builtin"
        ? { id: d.id, name: d.name, type: "builtin" as const }
        : { id: d.id, name: d.name, type: "custom" as const, words: [...d.words] }
    ),
    cards,
    logs,
    wrongWords,
    settings: { ...settings, studyMode: "flashcard" },
  };
}

export function downloadExport(file: ExportFile, filename = exportFileName()): void {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface SnapshotData {
  words: unknown[];
  cards: Card[];
  logs: ReviewLogRow[];
  decks: Deck[];
  inbox: unknown[];
  settings: unknown[];
  wrongWords: WrongWord[];
}

/** 导入前快照（蓝图 §4.5：导入失败可一键恢复；含错题本） */
export async function snapshotAll(): Promise<void> {
  const [words, cards, logs, decks, inbox, settings, wrongWords] = await Promise.all([
    db.words.toArray(),
    db.cards.toArray(),
    db.reviewLogs.toArray(),
    db.decks.toArray(),
    db.inbox.toArray(),
    db.settings.toArray(),
    db.wrongWords.toArray(),
  ]);
  const data: SnapshotData = { words, cards, logs, decks, inbox, settings, wrongWords };
  await db.snapshots.put({ id: SNAPSHOT_ID, createdAt: new Date().toISOString(), data: JSON.stringify(data) });
}

export async function hasSnapshot(): Promise<boolean> {
  return Boolean(await db.snapshots.get(SNAPSHOT_ID));
}

export async function restoreSnapshot(): Promise<boolean> {
  const snap = await db.snapshots.get(SNAPSHOT_ID);
  if (!snap) return false;
  const data = JSON.parse(snap.data) as SnapshotData;
  await db.transaction(
    "rw",
    [db.words, db.cards, db.reviewLogs, db.decks, db.inbox, db.settings, db.wrongWords],
    async () => {
      await db.words.clear();
      await db.cards.clear();
      await db.reviewLogs.clear();
      await db.decks.clear();
      await db.inbox.clear();
      await db.settings.clear();
      await db.wrongWords.clear();
      for (let i = 0; i < data.words.length; i += 1000) await db.words.bulkPut(data.words.slice(i, i + 1000) as never[]);
      for (let i = 0; i < data.cards.length; i += 1000) await db.cards.bulkPut(data.cards.slice(i, i + 1000));
      for (let i = 0; i < data.logs.length; i += 2000) await db.reviewLogs.bulkPut(data.logs.slice(i, i + 2000) as ReviewLogRow[]);
      await db.decks.bulkPut(data.decks);
      for (let i = 0; i < data.inbox.length; i += 500) await db.inbox.bulkPut(data.inbox.slice(i, i + 500) as never[]);
      await db.settings.bulkPut(data.settings as never[]);
      if (Array.isArray(data.wrongWords) && data.wrongWords.length > 0) await db.wrongWords.bulkPut(data.wrongWords);
    }
  );
  invalidateWordLookup();
  return true;
}

/** 导入预览（校验 → 合并计划统计，蓝图 §4.5 导入流程） */
export async function previewImport(raw: unknown): Promise<{ file: ExportFile; plan: MergePlan }> {
  const file = parseExportFile(raw);
  const [localLogs, localCards, localDecks, localWrongWords] = await Promise.all([
    db.reviewLogs.toArray().then((rows) => rows.map(({ id, ...rest }) => rest as ReviewLog)),
    db.cards.toArray(),
    db.decks.toArray(),
    db.wrongWords.toArray(),
  ]);
  return { file, plan: planMerge(file, localLogs, localCards, localDecks, localWrongWords) };
}

/** 应用导入：快照 → 合并日志/词书/错题本 → 由日志重算卡片 → 写库；失败自动回滚 */
export async function applyImport(file: ExportFile, useFileSettings: boolean): Promise<{ logsAdded: number; skipped: number; wrongAdded: number }> {
  await snapshotAll();
  try {
    const [localLogs, localCards, localDecks, localWrongWords] = await Promise.all([
      db.reviewLogs.toArray().then((rows) => rows.map(({ id, ...rest }) => rest as ReviewLog)),
      db.cards.toArray(),
      db.decks.toArray(),
      db.wrongWords.toArray(),
    ]);
    const merged = mergeLogs(localLogs, file.logs);
    const deckMerged = mergeDecks(localDecks, file.decks);
    const wrongMerged = mergeWrongWords(localWrongWords, file.wrongWords ?? []);
    const rebuilt = rebuildCardsFromLogs(localCards, merged.merged);

    // 合并后词书词表新增词若无卡片 → 补建（保证词表与卡片一致）
    const byKey = new Map(rebuilt.map((c) => [c.cardKey, c]));
    for (const deck of deckMerged.decks) {
      for (const word of deck.words) {
        const key = `${word}@${deck.id}`;
        if (!byKey.has(key)) {
          const card = newCardRow(key, deck.id, word);
          rebuilt.push(card);
          byKey.set(key, card);
        }
      }
    }

    await db.transaction("rw", db.cards, db.reviewLogs, db.decks, db.wrongWords, async () => {
      await db.reviewLogs.clear();
      for (let i = 0; i < merged.merged.length; i += 2000) {
        await db.reviewLogs.bulkAdd(merged.merged.slice(i, i + 2000) as ReviewLogRow[]);
      }
      await db.cards.clear();
      for (let i = 0; i < rebuilt.length; i += 1000) {
        await db.cards.bulkPut(rebuilt.slice(i, i + 1000));
      }
      await db.decks.bulkPut(deckMerged.decks);
      await db.wrongWords.clear();
      if (wrongMerged.merged.length > 0) await db.wrongWords.bulkPut(wrongMerged.merged);
    });

    if (useFileSettings && file.settings) {
      await saveLearningSettings({
        dailyNewTarget: file.settings.dailyNewTarget,
        dailyReviewLimit: file.settings.dailyReviewLimit,
      });
    }
    return { logsAdded: merged.added, skipped: merged.skipped, wrongAdded: wrongMerged.added };
  } catch (error) {
    await restoreSnapshot();
    throw error;
  }
}
