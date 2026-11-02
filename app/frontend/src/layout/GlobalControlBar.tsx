import { Play } from "lucide-react";

const SPEEDS = ["0.5x", "0.75x", "1.0x", "1.25x", "1.5x"];

/**
 * 底部全局控制条：仅 /listening 下显示（蓝图 §2.1）。
 * F00 为禁用占位，F02 启用播放/进度/倍速。
 */
export default function GlobalControlBar() {
  return (
    <div className="mx-auto mt-4 flex w-full max-w-5xl items-center gap-3 rounded-card border border-border bg-surface px-4 py-2.5 opacity-60">
      <button type="button" disabled aria-label="播放" className="rounded-btn p-1.5">
        <Play className="h-4 w-4" />
      </button>
      <span className="shrink-0 text-xs tabular-nums text-muted">00:00 / 00:00</span>
      <div className="h-1.5 min-w-0 flex-1 rounded-full bg-border">
        <div className="h-full w-0 rounded-full bg-primary" />
      </div>
      <select
        disabled
        aria-label="倍速"
        className="rounded-btn border border-border bg-surface px-2 py-1 text-xs text-text"
      >
        {SPEEDS.map((speed) => (
          <option key={speed}>{speed}</option>
        ))}
      </select>
      <span className="shrink-0 text-[11px] text-muted">全局控制条（F02 启用）</span>
    </div>
  );
}
