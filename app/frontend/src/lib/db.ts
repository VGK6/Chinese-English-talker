import Dexie, { type Table } from "dexie";
import type { Card, Deck, ReviewLog, WordRecord } from "@contracts";

export interface SettingsRow {
  key: string;
  value: unknown;
}

/** 生词本条目（蓝图 §九 基础版：词/来源/时间） */
export interface InboxRow {
  word: string;
  source: string;
  createdAt: string;
}

/** 导入前快照（蓝图 §4.5：导入失败可一键恢复） */
export interface SnapshotRow {
  id: string;
  data: string;
  createdAt: string;
}

export type ReviewLogRow = ReviewLog & { id?: number };

export class AppDB extends Dexie {
  words!: Table<WordRecord, string>;
  cards!: Table<Card, string>;
  reviewLogs!: Table<ReviewLogRow, number>;
  decks!: Table<Deck, string>;
  inbox!: Table<InboxRow, string>;
  settings!: Table<SettingsRow, string>;
  snapshots!: Table<SnapshotRow, string>;

  constructor() {
    super("cet-talker");
    this.version(1).stores({
      words: "word",
      cards: "cardKey, deck, due, state",
      reviewLogs: "++id, cardKey, reviewedAt",
      decks: "id",
      inbox: "word",
      settings: "key",
      snapshots: "id",
    });
  }
}

export const db = new AppDB();
