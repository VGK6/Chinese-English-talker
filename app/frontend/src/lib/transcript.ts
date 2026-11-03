/** 音文同步的纯计算工具（S2 精听/听写）。 */
import type { Line } from "@contracts";

/** 时间点所在行下标；-1 表示不在任何行 */
export function lineIndexAt(lines: Line[], timeMs: number): number {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (timeMs >= line.start_ms && timeMs < line.end_ms) return i;
  }
  return -1;
}

/** 行内当前词下标；无词级时间戳返回 -1 */
export function wordIndexAt(line: Line, timeMs: number): number {
  for (let i = 0; i < line.words.length; i += 1) {
    const word = line.words[i];
    if (timeMs >= word.start_ms && timeMs < word.end_ms) return i;
  }
  return -1;
}

export function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 选区/区间内文本（按行拼接） */
export function textInRange(lines: Line[], startMs: number, endMs: number): string {
  return lines
    .filter((line) => line.start_ms < endMs && line.end_ms > startMs)
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join(" ");
}

/** 正常化比对用的词（与听写判定一致：小写、去标点、保留缩写撇号） */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']/g, "");
}
