/** S6.5（Q1 方案 A）：本地素材字幕导入（.srt / .json → 契约 Transcript）。
 *
 * 手机直连下载的音频没有同步字幕，导入字幕后本地素材即可「逐句精听 + 听写」（离线）。
 * - 支持 SRT / WebVTT 时间轴（`,` 或 `.` 毫秒、可带 WEBVTT 头）；
 * - 支持 JSON：契约 Transcript（`{lines:[...]}`）、纯数组、或后端转写结果；
 * - 词级时间戳缺失时按句内均分生成（点词入词书/词级高亮可用）。
 */
import type { Line, Transcript, Word } from "@contracts";

const TIME_RE =
  /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;

function toMs(hours: string, minutes: string, seconds: string, millis: string): number {
  return (
    Number(hours) * 3600000 +
    Number(minutes) * 60000 +
    Number(seconds) * 1000 +
    Number(millis.padEnd(3, "0").slice(0, 3))
  );
}

function cleanSubtitleText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokensOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean);
}

/** 句内均分词级时间戳（无词级数据时的兜底） */
export function wordsFor(text: string, startMs: number, endMs: number): Word[] {
  const tokens = tokensOf(text);
  if (tokens.length === 0) return [];
  const start = Math.max(0, Math.round(startMs));
  const end = Math.max(start + tokens.length, Math.round(endMs));
  const span = end - start;
  return tokens.map((token, index) => ({
    text: token,
    start_ms: Math.round(start + (span * index) / tokens.length),
    end_ms: Math.round(start + (span * (index + 1)) / tokens.length),
  }));
}

function makeLine(text: string, startMs: number, endMs: number, translation = "", words?: Word[]): Line {
  return {
    text,
    start_ms: Math.max(0, Math.round(startMs)),
    end_ms: Math.max(0, Math.round(endMs)),
    words: words && words.length > 0 ? words : wordsFor(text, startMs, endMs),
    translation,
  };
}

/** 解析 SRT / WebVTT 文本 */
export function parseSrt(content: string): Line[] {
  const blocks = String(content || "")
    .replace(/\r\n?/g, "\n")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\n{2,}/);
  const lines: Line[] = [];
  for (const block of blocks) {
    const rows = block
      .split("\n")
      .map((row) => row.trim())
      .filter((row) => row.length > 0);
    if (rows.length === 0) continue;
    const timeIndex = rows.findIndex((row) => row.includes("-->"));
    if (timeIndex < 0) continue;
    const matched = rows[timeIndex].match(TIME_RE);
    if (!matched) continue;
    const startMs = toMs(matched[1], matched[2], matched[3], matched[4]);
    const endMs = toMs(matched[5], matched[6], matched[7], matched[8]);
    const text = cleanSubtitleText(rows.slice(timeIndex + 1).join(" "));
    if (!text || endMs <= startMs) continue;
    lines.push(makeLine(text, startMs, endMs));
  }
  return lines.sort((a, b) => a.start_ms - b.start_ms);
}

interface RawLineLike {
  text?: unknown;
  start_ms?: unknown;
  end_ms?: unknown;
  start?: unknown;
  end?: unknown;
  translation?: unknown;
  words?: Array<{ text?: unknown; start_ms?: unknown; end_ms?: unknown }>;
}

function normalizeJsonLine(raw: RawLineLike): Line | null {
  const text = cleanSubtitleText(String(raw?.text ?? ""));
  if (!text) return null;
  const startMs = Number(raw?.start_ms ?? raw?.start ?? 0);
  const endMs = Number(raw?.end_ms ?? raw?.end ?? 0);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    // 无有效时间轴的行直接跳过（避免生成无法定位的句子）
    return null;
  }
  const translation = typeof raw?.translation === "string" ? raw.translation : "";
  const words = Array.isArray(raw?.words)
    ? raw.words
        .map((word) => ({
          text: String(word?.text ?? "").trim(),
          start_ms: Number(word?.start_ms ?? 0),
          end_ms: Number(word?.end_ms ?? 0),
        }))
        .filter((word) => word.text.length > 0)
    : undefined;
  return makeLine(text, startMs, endMs, translation, words);
}

/** 解析 JSON 字幕（契约 Transcript / 纯数组 / 转写结果） */
export function parseTranscriptJson(payload: string, sourcePath = ""): Transcript {
  const raw = JSON.parse(payload) as { lines?: unknown; source_path?: unknown } | unknown[];
  const rows: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { lines?: unknown })?.lines)
      ? ((raw as { lines: unknown[] }).lines as unknown[])
      : [];
  const lines = rows
    .map((row) => normalizeJsonLine(row as RawLineLike))
    .filter((line): line is Line => Boolean(line))
    .sort((a, b) => a.start_ms - b.start_ms);
  const sourceFromFile = Array.isArray(raw) ? sourcePath : String((raw as { source_path?: unknown })?.source_path ?? sourcePath);
  return { lines, source_path: sourceFromFile };
}

/** 统一入口：按扩展名/内容判定 JSON 或 SRT */
export function parseSubtitleFile(content: string, filename = "subtitle.srt"): Transcript {
  const text = String(content || "");
  const isJson = /\.json$/i.test(filename) || /^\s*[[{]/.test(text);
  if (isJson) {
    const transcript = parseTranscriptJson(text, filename);
    if (transcript.lines.length === 0) {
      throw new Error("字幕解析失败：JSON 中没有可用的时间轴（需 start_ms/end_ms）");
    }
    return transcript;
  }
  const lines = parseSrt(text);
  if (lines.length === 0) {
    throw new Error("字幕解析失败：未识别到时间轴（支持 .srt / .json）");
  }
  return { lines, source_path: filename };
}
