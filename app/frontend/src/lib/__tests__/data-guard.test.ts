import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { initDatabaseIfNeeded } from "../dict";
import { clearAllLearning } from "../decks";
import { rateCard, valueToRating } from "../srs";
import {
  detectLearningDataLoss,
  evaluateLearningDataLoss,
  formatMarkerTime,
  getMarkers,
  markCleared,
  markInitialized,
  markLastExport,
  markLastStudy,
  type LossMarkers,
} from "../data-guard";

// 静态词库（与 db.test.ts 相同方式，保持纯前端环境）
const dictFiles = import.meta.glob("/public/dicts/*.json", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;

async function mockFetch(url: string): Promise<Response> {
  const name = url.replace(/^.*\/dicts\//, "");
  const key = Object.keys(dictFiles).find((k) => k.endsWith(`/${name}`));
  if (!key) throw new Error(`未找到 mock 词库文件：${name}`);
  return new Response(dictFiles[key], { status: 200, headers: { "Content-Type": "application/json" } });
}

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

const EMPTY: LossMarkers = { initAt: null, lastStudy: null, lastExport: null, lastClear: null };

beforeAll(async () => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("fetch", vi.fn(mockFetch));
  await db.delete();
  await db.open();
  await initDatabaseIfNeeded();
});

afterAll(async () => {
  await db.delete();
  vi.unstubAllGlobals();
});

describe("学习数据丢失判定（T04b-03）", () => {
  it("首启/无学习标记不告警；有日志不告警", () => {
    expect(evaluateLearningDataLoss({ reviewLogs: 0, dictationProgress: 0 }, EMPTY)).toBe(false);
    expect(evaluateLearningDataLoss({ reviewLogs: 3, dictationProgress: 0 }, { ...EMPTY, lastStudy: "2026-11-03T10:00:00.000Z" })).toBe(false);
    expect(evaluateLearningDataLoss({ reviewLogs: 0, dictationProgress: 1 }, { ...EMPTY, lastStudy: "2026-11-03T10:00:00.000Z" })).toBe(false);
  });

  it("库为空但存在上次学习标记 → 告警", () => {
    expect(evaluateLearningDataLoss({ reviewLogs: 0, dictationProgress: 0 }, { ...EMPTY, lastStudy: "2026-11-03T10:00:00.000Z" })).toBe(true);
  });

  it("用户主动清除学习数据（清除时间晚于学习）不告警；清除后又学习过则告警", () => {
    const study = "2026-11-03T10:00:00.000Z";
    expect(evaluateLearningDataLoss({ reviewLogs: 0, dictationProgress: 0 }, { ...EMPTY, lastStudy: study, lastClear: "2026-11-03T12:00:00.000Z" })).toBe(false);
    expect(evaluateLearningDataLoss({ reviewLogs: 0, dictationProgress: 0 }, { ...EMPTY, lastStudy: study, lastClear: "2026-11-03T09:00:00.000Z" })).toBe(true);
  });

  it("标记读写：初始化只记录首次时间，学习/导出/清除可更新", () => {
    localStorage.clear();
    markInitialized(new Date("2026-11-01T08:00:00.000Z"));
    markInitialized(new Date("2026-11-02T08:00:00.000Z"));
    expect(getMarkers().initAt).toBe("2026-11-01T08:00:00.000Z");

    markLastStudy(new Date("2026-11-03T10:00:00.000Z"));
    expect(getMarkers().lastStudy).toBe("2026-11-03T10:00:00.000Z");
    markLastExport(new Date("2026-11-03T11:00:00.000Z"));
    expect(getMarkers().lastExport).toBe("2026-11-03T11:00:00.000Z");
    markCleared(new Date("2026-11-03T12:00:00.000Z"));
    expect(getMarkers().lastClear).toBe("2026-11-03T12:00:00.000Z");
  });

  it("标记时间格式化", () => {
    expect(formatMarkerTime(null)).toBe("—");
    expect(formatMarkerTime("not-a-date")).toBe("—");
    expect(formatMarkerTime("2026-11-03T02:05:00.000Z")).toMatch(/^2026-11-03 \d{2}:05$/);
  });

  it("集成：有日志时检测结果为未丢失", async () => {
    const card = await db.cards.get("abandon@cet4");
    expect(card).toBeTruthy();
    const now = new Date();
    await db.cards.put(rateCard(card!, 3, now));
    await db.reviewLogs.add({ cardKey: card!.cardKey, rating: valueToRating(3), reviewedAt: now.toISOString(), elapsedMs: 1000 });
    markLastStudy(now);
    const report = await detectLearningDataLoss(true);
    expect(report.lost).toBe(false);
    expect(report.counts.reviewLogs).toBe(1);
  });
});

describe("初始化加固（T04b-02）：已有日志不覆盖卡进度", () => {
  it("init 键缺失但日志存在 → 重跑初始化后卡进度保留（按日志重放）", async () => {
    expect(await db.reviewLogs.count()).toBe(1);
    const before = await db.cards.get("abandon@cet4");
    expect(before && before.reps).toBeGreaterThan(0);

    // 模拟 T04b-02 场景：init 键缺失而学习库仍在
    await db.settings.delete("db-init-version");

    await initDatabaseIfNeeded();

    const after = await db.cards.get("abandon@cet4");
    expect(after && after.reps).toBeGreaterThan(0);
    expect(after && after.cardKey).toBe("abandon@cet4");
    expect(await db.reviewLogs.count()).toBe(1);
    expect(await db.cards.count()).toBe(8683);
    // init 键已重新写入，正常重启不再重复初始化
    const initRow = await db.settings.get("db-init-version");
    expect(initRow).toBeTruthy();
  });
});

describe("清除学习数据不误报告警（T04b-03 误报防护）", () => {
  it("清除全部学习数据写入清除标记 → 启动检测不判定为丢失", async () => {
    expect(await db.reviewLogs.count()).toBe(1);
    await clearAllLearning();
    expect(await db.reviewLogs.count()).toBe(0);
    expect(getMarkers().lastClear).toBeTruthy();
    const report = await detectLearningDataLoss(true);
    expect(report.lost).toBe(false);
  });
});
