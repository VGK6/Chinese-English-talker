import { db } from "./db";
import { endOfDay, isYesterday } from "./ids";

export interface LearningSettings {
  /** 每日新词 1~100，默认 20（蓝图 §4.1） */
  dailyNewTarget: number;
  /** 每日复习上限 10~500，默认 100（蓝图 §4.1） */
  dailyReviewLimit: number;
}

export const DEFAULT_LEARNING_SETTINGS: LearningSettings = {
  dailyNewTarget: 20,
  dailyReviewLimit: 100,
};

export interface StudyQueueItem {
  cardKey: string;
  isNew: boolean;
}

/** 三环节单词语义（S1.5）：r1 自评 1~4；r2/r3 正确=4 错误=0；skip 表示该环节被跳过（不计加权） */
export interface StageScores {
  r1?: number;
  r2?: number;
  r3?: number;
  skip1?: boolean;
  skip2?: boolean;
  skip3?: boolean;
  /** 已结算（写 ReviewLog + 错题本判定完成） */
  settled?: boolean;
}

/** 学习页队列持久化（退出重进可续，蓝图 §4.2；S1.5 扩展 stageDone 断点） */
export interface StudyQueue {
  items: StudyQueueItem[];
  decks: string[];
  retried: string[];
  skipped: string[];
  createdAt: string;
  /** 三环节断点（本地快照，不导出） */
  stageDone?: Record<string, StageScores>;
}

const SELECTED_DECKS_KEY = "selectedDeckIds";
const LEARNING_SETTINGS_KEY = "learningSettings";
const STUDY_QUEUE_KEY = "studyQueue";
const WRONG_QUEUE_BUILT_KEY = "wrongQueueBuiltAt";

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.settings.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value });
}

export async function getLearningSettings(): Promise<LearningSettings> {
  const stored = await getSetting<Partial<LearningSettings>>(LEARNING_SETTINGS_KEY, {});
  return {
    dailyNewTarget: clampTarget(stored.dailyNewTarget, 1, 100, DEFAULT_LEARNING_SETTINGS.dailyNewTarget),
    dailyReviewLimit: clampTarget(stored.dailyReviewLimit, 10, 500, DEFAULT_LEARNING_SETTINGS.dailyReviewLimit),
  };
}

export async function saveLearningSettings(settings: LearningSettings): Promise<LearningSettings> {
  const normalized: LearningSettings = {
    dailyNewTarget: clampTarget(settings.dailyNewTarget, 1, 100, DEFAULT_LEARNING_SETTINGS.dailyNewTarget),
    dailyReviewLimit: clampTarget(settings.dailyReviewLimit, 10, 500, DEFAULT_LEARNING_SETTINGS.dailyReviewLimit),
  };
  await setSetting(LEARNING_SETTINGS_KEY, normalized);
  return normalized;
}

function clampTarget(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** 已选词书（默认全选内置词书；记忆上次选择，蓝图 §4.1） */
export async function getSelectedDeckIds(): Promise<string[]> {
  return getSetting<string[]>(SELECTED_DECKS_KEY, []);
}

export async function setSelectedDeckIds(ids: string[]): Promise<void> {
  await setSetting(SELECTED_DECKS_KEY, ids);
}

export async function getStudyQueue(): Promise<StudyQueue | null> {
  const q = await getSetting<StudyQueue | null>(STUDY_QUEUE_KEY, null);
  return q && Array.isArray(q.items) ? q : null;
}

export async function saveStudyQueue(queue: StudyQueue | null): Promise<void> {
  await setSetting(STUDY_QUEUE_KEY, queue);
}

/** 错题本注入时间点（S1.5：上轮构建时间，用于"下一次复习必现"判定；本地设置不导出） */
export async function getWrongQueueBuiltAt(): Promise<number | null> {
  return getSetting<number | null>(WRONG_QUEUE_BUILT_KEY, null);
}

export async function setWrongQueueBuiltAt(at: number): Promise<void> {
  await setSetting(WRONG_QUEUE_BUILT_KEY, at);
}

/** 学习队列中的复习卡统计（首页"待复习"数字；S5 蓝图 §九.3：到期卡 + 昨日新卡） */
export function countDueNow(cards: { due: string; reps: number; lastReview?: string }[], now: Date = new Date()): number {
  const end = endOfDay(now).getTime();
  return cards.filter((c) => {
    if (c.reps <= 0) return false;
    if (new Date(c.due).getTime() <= end) return true;
    return isYesterday(c.lastReview, now);
  }).length;
}
