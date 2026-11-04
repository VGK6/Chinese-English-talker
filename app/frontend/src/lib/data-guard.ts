/**
 * 学习数据防护（S2.5b · T04b-01~05）
 *
 * 职责：
 * 1. 请求浏览器持久化存储（navigator.storage.persist）并缓存状态；
 * 2. 在 localStorage 记录"已初始化 / 上次学习 / 上次导出 / 上次清除"标记；
 * 3. 启动时检测"学习库为空但存在学习标记"→ 供顶部横幅告警（带恢复引导）。
 *
 * 说明：标记为前端本地状态，不属于共享契约（不修改 types/contracts）。
 * 局限：浏览器手动"清除 Cookie 及其他站点数据"会同时清掉 IndexedDB 与 localStorage，
 * 此时无标记可比对、无法区分"首启"与"被清除"，故不告警（README 已说明）。
 */
import { db } from "./db";

export const MARKER_KEYS = {
  init: "cet-init-at",
  lastStudy: "cet-last-study-at",
  lastExport: "cet-last-export-at",
  lastClear: "cet-last-clear-at",
} as const;

export type MarkerKey = (typeof MARKER_KEYS)[keyof typeof MARKER_KEYS];

export interface LossMarkers {
  initAt: string | null;
  lastStudy: string | null;
  lastExport: string | null;
  lastClear: string | null;
}

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function readMarker(key: MarkerKey): string | null {
  try {
    return safeStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeMarker(key: MarkerKey, value: string): void {
  try {
    safeStorage()?.setItem(key, value);
  } catch {
    // 隐私模式/配额满：静默忽略，不影响主流程
  }
}

/** 首次初始化时间：仅在缺失时写入（保留最早记录） */
export function markInitialized(at: Date = new Date()): void {
  if (!readMarker(MARKER_KEYS.init)) writeMarker(MARKER_KEYS.init, at.toISOString());
}

/** 最近一次学习动作（单词评分写入成功后 / 听写判分保存成功后） */
export function markLastStudy(at: Date = new Date()): void {
  writeMarker(MARKER_KEYS.lastStudy, at.toISOString());
}

/** 最近一次导出 learning-export.json */
export function markLastExport(at: Date = new Date()): void {
  writeMarker(MARKER_KEYS.lastExport, at.toISOString());
}

/** 最近一次用户主动"清除学习数据"（避免启动时误报告警） */
export function markCleared(at: Date = new Date()): void {
  writeMarker(MARKER_KEYS.lastClear, at.toISOString());
}

export function getMarkers(): LossMarkers {
  return {
    initAt: readMarker(MARKER_KEYS.init),
    lastStudy: readMarker(MARKER_KEYS.lastStudy),
    lastExport: readMarker(MARKER_KEYS.lastExport),
    lastClear: readMarker(MARKER_KEYS.lastClear),
  };
}

export interface PersistStatus {
  /** 浏览器是否支持 navigator.storage.persist（不支持时为 null） */
  supported: boolean;
  /** 当前是否已持久化（未知/失败时为 null） */
  persisted: boolean | null;
}

let persistCache: PersistStatus | null = null;
let persistInflight: Promise<PersistStatus> | null = null;

/** 请求持久化存储（启动时调用一次；不支持/失败不抛错，如实返回状态） */
export async function requestPersistentStorage(): Promise<PersistStatus> {
  const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
  if (!storage || typeof storage.persist !== "function") {
    const status: PersistStatus = { supported: false, persisted: null };
    persistCache = status;
    return status;
  }
  if (persistInflight) return persistInflight;
  persistInflight = (async () => {
    let persisted: boolean | null = null;
    try {
      const granted = await storage.persist();
      persisted = Boolean(granted);
    } catch {
      persisted = null;
    }
    try {
      persisted = await storage.persisted();
    } catch {
      // 保留 persist() 结果
    }
    const status: PersistStatus = { supported: true, persisted };
    persistCache = status;
    persistInflight = null;
    return status;
  })();
  return persistInflight;
}

/** 读取持久化状态：已有缓存直接返回，否则发起一次请求（设置页/横幅可复用） */
export function getPersistStatus(): PersistStatus | Promise<PersistStatus> {
  if (persistInflight) return persistInflight;
  if (persistCache) return persistCache;
  return requestPersistentStorage();
}

export interface LossCounts {
  reviewLogs: number;
  dictationProgress: number;
}

/** 纯判定：学习库为空但存在"学习过"标记 → 疑似数据丢失（首启/主动清除不告警） */
export function evaluateLearningDataLoss(counts: LossCounts, markers: LossMarkers): boolean {
  if (counts.reviewLogs > 0 || counts.dictationProgress > 0) return false;
  if (!markers.lastStudy) return false;
  if (markers.lastClear && markers.lastClear >= markers.lastStudy) return false;
  return true;
}

export interface DataLossReport {
  lost: boolean;
  markers: LossMarkers;
  counts: LossCounts;
}

let detection: Promise<DataLossReport> | null = null;

/** 启动时检测一次（模块级缓存，避免 StrictMode 重复执行） */
export function detectLearningDataLoss(force = false): Promise<DataLossReport> {
  if (detection && !force) return detection;
  detection = (async () => {
    const counts: LossCounts = { reviewLogs: 0, dictationProgress: 0 };
    try {
      counts.reviewLogs = await db.reviewLogs.count();
    } catch {
      counts.reviewLogs = 0;
    }
    try {
      counts.dictationProgress = await db.dictationProgress.count();
    } catch {
      counts.dictationProgress = 0;
    }
    const markers = getMarkers();
    return { lost: evaluateLearningDataLoss(counts, markers), markers, counts };
  })();
  return detection;
}

/** 标记时间展示（本地时区，yyyy-MM-dd HH:mm） */
export function formatMarkerTime(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
