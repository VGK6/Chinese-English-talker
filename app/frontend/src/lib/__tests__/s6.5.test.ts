import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 非原生环境（浏览器/PC）：materials-local 的音频以 Blob 存 IDB
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => false,
    convertFileSrc: (uri: string) => uri,
  },
}));

import { apiUrl, hasApiBase, joinApiUrl, pcHint, pcMissing } from "../api-base";
import { api } from "../listening-api";
import { currentHistoryIdx, isRootPath, resolveBackAction, sectionRoot } from "../back-nav";
import { parseSrt, parseSubtitleFile, parseTranscriptJson, wordsFor } from "../srt";
import { db } from "../db";
import { formatBytes, isLocalId, listLocalMaterials, localMaterialsUsage, newLocalId, saveLocalMaterial, getLocalMaterial, deleteLocalMaterial } from "../materials-local";

const SRT_SAMPLE = `1
00:00:01,000 --> 00:00:03,500
Hello world, this is a test.

2
00:00:04,000 --> 00:00:06,200
<i>Second</i> line here.
`;

describe("S6.5 返回键动作（back-nav）", () => {
  it("一级页按返回 = 退出 App", () => {
    for (const path of ["/", "/words", "/listening", "/settings", "/settings/"]) {
      expect(isRootPath(path)).toBe(true);
      expect(resolveBackAction(path, 3)).toEqual({ type: "exit" });
    }
  });

  it("子页面按返回 = 上一页；无历史 = 回所属一级页", () => {
    expect(resolveBackAction("/words/study", 2)).toEqual({ type: "back" });
    expect(resolveBackAction("/listening/player/abc", 1)).toEqual({ type: "back" });
    expect(resolveBackAction("/listening/player/abc", 0)).toEqual({ type: "root", to: "/listening" });
    expect(resolveBackAction("/words/wrongbook", 0)).toEqual({ type: "root", to: "/words" });
    expect(resolveBackAction("/settings", 0)).toEqual({ type: "exit" });
  });

  it("sectionRoot / currentHistoryIdx 兜底", () => {
    expect(sectionRoot("/listening/dictation/x")).toBe("/listening");
    expect(sectionRoot("/anything")).toBe("/words");
    expect(currentHistoryIdx()).toBe(0);
  });
});

describe("S6.5 字幕解析（srt.ts）", () => {
  it("SRT：解析时间轴/文本/词级时间戳，去 HTML 标签", () => {
    const lines = parseSrt(SRT_SAMPLE);
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe("Hello world, this is a test.");
    expect(lines[0].start_ms).toBe(1000);
    expect(lines[0].end_ms).toBe(3500);
    expect(lines[0].words.length).toBe(6);
    expect(lines[0].words[0].text).toBe("Hello");
    expect(lines[0].words[0].start_ms).toBe(1000);
    expect(lines[1].text).toBe("Second line here.");
    expect(lines[1].start_ms).toBe(4000);
  });

  it("WebVTT 风格（点号毫秒 + 头）可解析", () => {
    const lines = parseSrt("WEBVTT\n\n00:00:00.500 --> 00:00:02.000\nGood morning\n");
    expect(lines).toHaveLength(1);
    expect(lines[0].start_ms).toBe(500);
    expect(lines[0].end_ms).toBe(2000);
  });

  it("JSON：契约 Transcript / 纯数组；缺时间轴的行跳过", () => {
    const payload = JSON.stringify({
      lines: [
        { text: "Hi there", start_ms: 0, end_ms: 1200, translation: "你好" },
        { text: "no timing" },
      ],
      source_path: "a.json",
    });
    const transcript = parseTranscriptJson(payload, "a.json");
    expect(transcript.lines).toHaveLength(1);
    expect(transcript.lines[0].words[0].text).toBe("Hi");
    expect(transcript.lines[0].translation).toBe("你好");
    expect(transcript.source_path).toBe("a.json");

    const arrayBased = parseSubtitleFile(JSON.stringify([{ text: "One two", start_ms: 0, end_ms: 800 }]), "x.json");
    expect(arrayBased.lines[0].text).toBe("One two");
  });

  it("无法识别的字幕 → 抛错；wordsFor 均分时间戳", () => {
    expect(() => parseSubtitleFile("not a subtitle", "x.srt")).toThrow();
    const words = wordsFor("a b c d", 0, 400);
    expect(words.map((w) => w.start_ms)).toEqual([0, 100, 200, 300]);
  });
});

describe("S6.5 音频 URL 绝对化（FIX-M1）", () => {
  it("未配置 base：保持相对（PC 同源）", () => {
    expect(api.materialAudioUrl("m1")).toBe("/api/materials/m1/audio");
    expect(api.clipAudioUrl("c1")).toBe("/api/clips/c1/audio");
    expect(hasApiBase()).toBe(false);
  });

  it("配置 base 后：<audio> 使用绝对 URL（原生 WebView 必需）", () => {
    const store = new Map<string, string>([["apiBase", "http://192.168.1.23:8000"]]);
    const stub = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    };
    vi.stubGlobal("localStorage", stub);
    try {
      expect(hasApiBase()).toBe(true);
      expect(apiUrl("/api/x")).toBe("http://192.168.1.23:8000/api/x");
      expect(api.materialAudioUrl("m1")).toBe("http://192.168.1.23:8000/api/materials/m1/audio");
      expect(api.clipAudioUrl("c1")).toBe("http://192.168.1.23:8000/api/clips/c1/audio");
      expect(joinApiUrl("", "/api/health")).toBe("/api/health");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("pcMissing/pcHint：非原生环境不算「未连接 PC」", () => {
    expect(pcMissing()).toBe(false);
    expect(pcHint()).toContain("未连接 PC");
  });
});

describe("S6.5 本地素材库（FIX-M7）", () => {
  beforeEach(async () => {
    await db.materialsLocal.clear();
    await db.dictationProgress.clear();
  });

  it("id 前缀判定与格式化", () => {
    expect(isLocalId("local-abc")).toBe(true);
    expect(isLocalId("mat-1")).toBe(false);
    const id = newLocalId();
    expect(isLocalId(id)).toBe(true);
    expect(formatBytes(0)).toBe("0B");
    expect(formatBytes(1536)).toBe("2KB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5MB");
  });

  it("保存 → 列表（按时间倒序）→ 统计 → 读取 → 删除（含听写进度）", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" });
    const first = {
      id: "local-a",
      title: "A",
      source: "archive.org",
      sourceTag: "other",
      sourceUrl: "https://archive.org/download/a/a.mp3",
      durationMs: 1000,
      sizeBytes: 3,
      mimeType: "audio/mpeg",
      audioBlob: blob,
      createdAt: "2026-12-02T00:00:00.000Z",
    };
    const second = { ...first, id: "local-b", title: "B", createdAt: "2026-12-02T01:00:00.000Z" };
    await saveLocalMaterial(first);
    await saveLocalMaterial(second);

    const rows = await listLocalMaterials();
    expect(rows.map((row) => row.id)).toEqual(["local-b", "local-a"]);
    expect(await getLocalMaterial("local-a")).toMatchObject({ title: "A" });
    expect(await localMaterialsUsage()).toEqual({ count: 2, bytes: 6 });

    await db.dictationProgress.put({ materialId: "local-a", doneLines: [0], totalLines: 2, updatedAt: "" });
    await deleteLocalMaterial("local-a");
    expect(await getLocalMaterial("local-a")).toBeNull();
    expect(await db.dictationProgress.get("local-a")).toBeUndefined();
    expect(await listLocalMaterials()).toHaveLength(1);
  });

  it("非本地 id 不读表", async () => {
    expect(await getLocalMaterial("mat-1")).toBeNull();
  });
});
