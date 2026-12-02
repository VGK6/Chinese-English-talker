import Dexie, { type Table } from "dexie";
import type { Card, Deck, ReviewLog, Transcript, WordRecord, WrongWord } from "@contracts";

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

/** 本地听力素材（S6.5 · FIX-M7/E3'）：元数据入 IndexedDB，音频文件存 Filesystem（原生）或 Blob（Web）
 *
 * - 手机端「下载页」直连公网下载的素材存这里，不依赖 PC 后端；
 * - 不进入 S5 导出文件（学习数据导出仅含词卡/日志/错题本）；
 * - 字幕可选：`.srt/.json` 导入后 `transcript` 非空 → 精听逐句/听写可用（离线）。
 */
export interface LocalMaterialRow {
  /** `local-<ts><rand>`；与 PC 素材 id 空间隔离 */
  id: string;
  title: string;
  /** 来源站点（如 archive.org） */
  source: string;
  /** 来源标签（cet4/cet6/kaoyan/other） */
  sourceTag: string;
  /** 原始下载/来源页 URL */
  sourceUrl: string;
  durationMs: number;
  sizeBytes: number;
  mimeType: string;
  /** 原生：Documents 下的相对路径（`Materials/<id>.mp3`） */
  audioPath?: string;
  /** Web/PWA：音频 Blob（原生端不写，节省 IDB 空间） */
  audioBlob?: Blob;
  /** 本地字幕（可选） */
  transcript?: Transcript;
  createdAt: string;
}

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
  /** 本地听力素材（S6.5）：音频文件在 Filesystem，元数据在此 */
  materialsLocal!: Table<LocalMaterialRow, string>;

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
    // S6.5：本地素材库（手机独立下载/离线精听）；只增表，旧表数据保留
    this.version(4).stores({
      words: "word",
      cards: "cardKey, deck, due, state",
      reviewLogs: "++id, cardKey, reviewedAt",
      decks: "id",
      inbox: "word",
      settings: "key",
      snapshots: "id",
      dictationProgress: "materialId",
      wrongWords: "[deck+word], word, deck",
      materialsLocal: "id, createdAt",
    });
  }
}

export const db = new AppDB();
