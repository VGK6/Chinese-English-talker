/**
 * 共享契约 A（V0.2.0）：前端 ↔ 后端 JSON 字段定义（蓝图 §4.5/§4.6/§4.8/§5.1/§6.2）。
 * 与同目录 models.py、contract.md 字段一致；变更须递增版本号并经用户批准（蓝图 §十一）。
 * V0.2.0（S1.5）：新增 WrongWord 错题本模型与导出 wrongWords 字段。
 * 注意：Transcript/Line/Word 沿用现有项目 models.py 的 JSON 结构，原样作为契约。
 */

export const CONTRACT_VERSION = "0.2.0";

/** 词级时间戳（毫秒，媒体时间坐标） */
export interface Word {
  text: string;
  start_ms: number;
  end_ms: number;
}

/** 句子（含词级明细与句译文） */
export interface Line {
  text: string;
  start_ms: number;
  end_ms: number;
  words: Word[];
  translation: string;
}

/** 听力转写结果 */
export interface Transcript {
  lines: Line[];
  source_path: string;
}

/** 单词内容记录（ECDICT 考纲子集 + Qwerty 词表）；收藏标记属于 Card，不在此 */
export interface WordRecord {
  word: string;
  phonetic_uk: string;
  phonetic_us: string;
  trans: string;
  pos: string;
  tags: string[];
  freq: number;
}

export type Rating = "again" | "hard" | "good" | "easy";

/** 学习卡片（ts-fsrs 派生状态） */
export interface Card {
  /** cardKey = `${word}@${deck}` */
  cardKey: string;
  /** 内置词书 id：cet4 / cet6 / kaoyan；或自定义词书 id：custom-<8位hex> */
  deck: string;
  word: string;
  /** 0 新 / 1 学习 / 2 复习 / 3 重学 */
  state: 0 | 1 | 2 | 3;
  stability: number;
  difficulty: number;
  /** ISO 日期 */
  due: string;
  reps: number;
  lapses: number;
  /** ISO 时间 */
  lastReview: string;
  favorite: boolean;
}

/** 复习日志（append-only，同步核心） */
export interface ReviewLog {
  cardKey: string;
  rating: Rating;
  /** ISO 时间 */
  reviewedAt: string;
  elapsedMs: number;
}

/** 词书定义（内置 / 自定义） */
export interface Deck {
  id: string;
  name: string;
  type: "builtin" | "custom";
  /** 仅 custom 生效；内置词表来自数据文件 */
  words: string[];
}

/** 错题本记录（V0.2.0 / S1.5，蓝图 §4.8）：按 word@deck 唯一 */
export interface WrongWord {
  word: string;
  deck: string;
  /** 答错次数（累计，一次复习只计一次） */
  wrongCount: number;
  /** 作为错题出现的复习次数（注入队列时 +1） */
  reviewCount: number;
  /** 首次进入错题本时间（ISO） */
  addedAt: string;
  /** 最近一次答错时间（ISO） */
  lastWrongAt: string;
  /** 最近一次作为错题出现的时间（ISO） */
  lastReviewAt: string;
}

/** 素材包 manifest 条目 */
export interface MaterialManifestItem {
  /** mat-<8位hex> */
  id: string;
  title: string;
  /** zip 内相对路径：audio/xxx.mp3 */
  audio: string;
  durationMs: number;
  /** cet4 / cet6 / kaoyan / other */
  sourceTag: string;
  tags: string[];
  /** zip 内相对路径：transcripts/xxx.json（Transcript 结构）；未转写为 null */
  transcript?: string | null;
  translated: boolean;
}

/** 素材包 manifest（zip：manifest.json + audio/* + transcripts/*） */
export interface MaterialManifest {
  format: "listen-material";
  /** 契约版本，如 "0.1.0" */
  version: string;
  /** ISO 时间 */
  exportedAt: string;
  materials: MaterialManifestItem[];
}

/** 对话消息（后端 SQLite messages 表） */
export interface Message {
  conversationId: string;
  role: "user" | "assistant";
  textEn: string;
  textZh: string;
  audioPath?: string | null;
  /** ISO 时间 */
  createdAt: string;
}

/*
 * 合并语义（F05 实现，蓝图 §4.5）：
 * 1) 日志按 (cardKey, reviewedAt) 去重；
 * 2) 卡片状态永远由合并后的日志按 ts-fsrs 重放得到，不信任导出文件里的 cards 字段；
 * 3) 日志引用本地不存在的 cardKey → 先建卡（state=0）再重放；
 * 4) settings 默认保留本地设置，导入时询问；
 * 5) format 不匹配或字段缺失 → 拒绝导入；导入前自动备份。
 */
