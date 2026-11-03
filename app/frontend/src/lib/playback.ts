/** 单句循环判定（纯函数，usePlayer 与 228 句模拟测试共享；T03-01/FIX-01）。 */

export interface LoopWindow {
  start_ms: number;
  end_ms: number;
}

/** 回跳容差：与 timeupdate ~250ms 粒度配合，必须明显小于常见句间空隙 */
export const LOOP_TOLERANCE_MS = 20;

/**
 * 判断当前时间是否需要回跳：
 * - 单句循环窗口锁定后，t 到达窗口末尾（容差内）即回跳到窗口起点；
 * - 返回 null 表示不回跳。
 */
export function evaluateSentenceLoop(t: number, window: LoopWindow | null): number | null {
  if (!window) return null;
  if (window.end_ms <= window.start_ms) return null;
  if (t >= window.end_ms - LOOP_TOLERANCE_MS) return window.start_ms;
  return null;
}
