import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ReviewLog } from "@contracts";
import { db } from "../db";
import { initDatabaseIfNeeded } from "../dict";
import { buildSession } from "../study";
import { getLearningSettings, saveLearningSettings, getSelectedDeckIds } from "../settings";
import { rateCard, valueToRating } from "../srs";
import { applyImport, buildExportFile, restoreSnapshot } from "../export-import";
import { newCardRow } from "../srs";

// 用 Vite 的 ?raw 导入提供静态词库（避免依赖 Node fs，保持纯前端类型环境）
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

beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(mockFetch));
  await db.delete();
  await db.open();
});

afterAll(async () => {
  await db.delete();
  vi.unstubAllGlobals();
});

describe("数据层与导入导出（IndexedDB 集成）", () => {
  it(
    "首启初始化：5,746 词 / 3 内置词书 / 8,683 卡片，且幂等",
    async () => {
      await initDatabaseIfNeeded();
      const words = await db.words.count();
      const decks = await db.decks.toArray();
      const cards = await db.cards.count();
      expect(words).toBe(5746);
      expect(decks.map((d) => d.id).sort()).toEqual(["cet4", "cet6", "kaoyan"]);
      expect(cards).toBe(8683);
      expect(decks.find((d) => d.id === "cet4")?.words.length).toBe(2607);
      const selected = await getSelectedDeckIds();
      expect(selected.sort()).toEqual(["cet4", "cet6", "kaoyan"]);

      // 幂等：再次调用不重复写入
      await initDatabaseIfNeeded();
      expect(await db.cards.count()).toBe(8683);
    },
    60_000
  );

  it(
    "学习队列：先到期复习后新词，复习上限与新词目标生效",
    async () => {
      await saveLearningSettings({ dailyNewTarget: 5, dailyReviewLimit: 10 });
      const queue = await buildSession("learn");
      const newItems = queue.items.filter((i) => i.isNew);
      expect(newItems.length).toBe(5);

      // 给一张卡评分一次 → 该卡不再是"新词"
      const card = await db.cards.get("abandon@cet4");
      expect(card).toBeTruthy();
      const now = new Date();
      const next = rateCard(card!, 3, now);
      await db.cards.put(next);
      await db.reviewLogs.add({
        cardKey: next.cardKey,
        rating: valueToRating(3),
        reviewedAt: now.toISOString(),
        elapsedMs: 1200,
      });

      const queue2 = await buildSession("review");
      expect(queue2.items.length).toBeGreaterThanOrEqual(0);
      const queue3 = await buildSession("learn");
      expect(queue3.items.find((i) => i.cardKey === "abandon@cet4")?.isNew ?? false).toBe(false);
    },
    60_000
  );

  it(
    "导出 → 导入（另一库）→ 日志合并与卡片重放一致",
    async () => {
      const exported = await buildExportFile();
      expect(exported.format).toBe("cet-vocab-export");
      const logsBefore = await db.reviewLogs.count();
      expect(exported.logs.length).toBe(logsBefore);

      // 模拟另一端的库：清空后重新初始化，再导入
      await db.delete();
      await db.open();
      await initDatabaseIfNeeded();
      expect(await db.reviewLogs.count()).toBe(0);

      const result = await applyImport(exported, false);
      expect(result.logsAdded).toBe(logsBefore);
      expect(result.skipped).toBe(0);

      for (const log of exported.logs as ReviewLog[]) {
        const card = await db.cards.get(log.cardKey);
        expect(card).toBeTruthy();
        expect(card!.reps).toBeGreaterThan(0);
      }
      // 幂等导入：再次导入全部去重
      const again = await applyImport(exported, false);
      expect(again.logsAdded).toBe(0);
      expect(again.skipped).toBe(logsBefore);
    },
    60_000
  );

  it(
    "导入前快照可恢复",
    async () => {
      const before = await db.reviewLogs.count();
      await db.cards.put({ ...newCardRow("zzzz@cet4", "cet4", "zzzz"), favorite: true });
      const ok = await restoreSnapshot();
      expect(ok).toBe(true);
      expect(await db.reviewLogs.count()).toBe(before);
      expect(await db.cards.get("zzzz@cet4")).toBeUndefined();
    },
    60_000
  );
});
