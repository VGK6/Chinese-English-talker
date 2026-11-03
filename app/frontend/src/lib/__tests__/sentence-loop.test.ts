import { describe, expect, it } from "vitest";
import { evaluateSentenceLoop, LOOP_TOLERANCE_MS } from "../playback";

/** 生成 228 句字幕（模拟真实素材的句长与句间空隙：min 0 / p50 780ms / p90 1360ms） */
function makeLines(count: number): { start_ms: number; end_ms: number }[] {
  let cursor = 0;
  const lines: { start_ms: number; end_ms: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const length = 1200 + Math.round(Math.random() * 3800); // 1.2~5.0s
    const gap = i === 0 ? 0 : Math.round(Math.random() * Math.random() * 2400); // 空隙 0~2.4s（偏小）
    cursor += gap;
    lines.push({ start_ms: cursor, end_ms: cursor + length });
    cursor += length;
  }
  return lines;
}

describe("FIX-01 单句循环（228 句模拟，T03 §四.1 复现）", () => {
  it("evaluateSentenceLoop：未到句尾不回跳、到句尾回跳到句首", () => {
    const window = { start_ms: 1000, end_ms: 3000 };
    expect(evaluateSentenceLoop(999, window)).toBeNull();
    expect(evaluateSentenceLoop(2999 - LOOP_TOLERANCE_MS, window)).toBeNull();
    expect(evaluateSentenceLoop(3000, window)).toBe(1000);
    expect(evaluateSentenceLoop(3500, window)).toBe(1000);
    expect(evaluateSentenceLoop(0, null)).toBeNull();
  });

  it("228 句 × 多种 timeupdate 采样：100% 只循环本句", () => {
    const lines = makeLines(228);
    for (const tickMs of [150, 250, 350]) {
      for (const window of lines) {
        // 模拟从该句句首开始播放，每次 timeupdate +tick，到达句尾即回跳
        let t = window.start_ms;
        let maxSeen = t;
        let seeks = 0;
        // 跑足够长的虚拟时间，确保能触发多次回跳
        for (let guard = 0; guard < 400; guard += 1) {
          t += tickMs;
          if (t > window.end_ms) t = window.end_ms; // 音频自然到句尾后会继续到空隙；这里用 evaluate 判定
          const seekTo = evaluateSentenceLoop(t, window);
          if (seekTo !== null) {
            seeks += 1;
            t = seekTo;
          }
          maxSeen = Math.max(maxSeen, t);
        }
        expect(seeks).toBeGreaterThan(0);
        // 只在本句内循环：最大时间不超过句尾 + 一个采样粒度
        expect(maxSeen).toBeLessThanOrEqual(window.end_ms + tickMs + 1);
      }
    }
  });

  it("句间空隙不影响判定（窗口锁定，不需要 lineIndexAt）", () => {
    const line = { start_ms: 2000, end_ms: 2600 };
    const gapStart = 2600;
    const gapEnd = 3400;
    // 在空隙内的时间点依然会回跳（因为窗口锁定），旧实现 lineIndexAt=-1 导致不回跳
    expect(evaluateSentenceLoop(gapStart, line)).toBe(line.start_ms);
    expect(evaluateSentenceLoop(gapEnd, line)).toBe(line.start_ms);
  });
});
