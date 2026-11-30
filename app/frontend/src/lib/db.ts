import Dexie, { type Table } from "dexie";
import type { Card, Deck, ReviewLog, WordRecord, WrongWord } from "@contracts";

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

/** 听写进度（S2：每素材已完成句数与总句数，本机 IndexedDB） */
export interface DictationProgressRow {
  materialId: string;
  doneLines: number[];
  totalLines: number;
  updatedAt: string;
  /** 当次成绩摘要（S1.5 T1.5-9c：刷新后可复盘） */
  scores?: Record<number, { score: number; wrong: string[] }>;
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
  dictationProgress!: Table<DictationProgressRow, string>;
  /** 错题本（S1.5 / 契约 0.2.0）：复合主键 [deck, word] */
  wrongWords!: Table<WrongWord, [string, string]>;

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
    this.version(2).stores({
      words: "word",
      cards: "cardKey, deck, due, state",
      reviewLogs: "++id, cardKey, reviewedAt",
      decks: "id",
      inbox: "word",
      settings: "key",
      snapshots: "id",
      dictationProgress: "materialId",
    });
    // S1.5（契约 0.2.0）：新增错题本表；Dexie 增量升级，旧表数据保留
    this.version(3).stores({
      words: "word",
      cards: "cardKey, deck, due, state",
      reviewLogs: "++id, cardKey, reviewedAt",
      decks: "id",
      inbox: "word",
      settings: "key",
      snapshots: "id",
      dictationProgress: "materialId",
      wrongWords: "[deck+word], word, deck",
    });
  }
}

export const db = new AppDB();
