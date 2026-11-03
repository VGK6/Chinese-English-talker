import { Pause, Play } from "lucide-react";
import { usePlayer } from "../hooks/usePlayer";
import { formatTime } from "../lib/transcript";

const RATES = [0.5, 0.75, 1.0, 1.25, 1.5];

/**
 * 底部全局控制条：仅 /listening 下显示（蓝图 §2.1；S2 启用真实播放控制）。
 * 与精听页共用 PlayerContext（同一音频实例）。
 */
export default function GlobalControlBar() {
  const player = usePlayer();
  const { track, playing, timeMs, durationMs, rate } = player;
  const percent = durationMs > 0 ? Math.min(100, (timeMs / durationMs) * 100) : 0;

  return (
    <div className="mx-auto mt-4 flex w-full max-w-5xl items-center gap-3 rounded-card border border-border bg-surface px-4 py-2">
      <button
        type="button"
        onClick={() => player.toggle()}
        disabled={!track}
        aria-label={playing ? "暂停" : "播放"}
        className="rounded-full bg-primary p-1.5 text-primary-fg hover:opacity-90 disabled:opacity-50"
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
      </button>
      <span className="min-w-0 flex-1 truncate text-xs text-muted">{track?.title ?? "未在播放（在素材/片段中选择播放）"}</span>
      <span className="shrink-0 text-xs tabular-nums text-muted">
        {formatTime(timeMs)} / {formatTime(durationMs)}
      </span>
      <div className="w-40 shrink-0">
        <input
          type="range"
          min={0}
          max={Math.max(1, durationMs)}
          value={Math.min(timeMs, Math.max(1, durationMs))}
          onChange={(e) => player.seek(Number(e.target.value))}
          disabled={!track}
          className="w-full accent-[rgb(var(--color-primary))]"
          aria-label="全局播放进度"
          style={{ backgroundSize: `${percent}% 100%` }}
        />
      </div>
      <select
        aria-label="全局倍速"
        value={String(rate)}
        onChange={(e) => player.setRate(Number(e.target.value))}
        disabled={!track}
        className="rounded-btn border border-border bg-surface px-2 py-1 text-xs text-text disabled:opacity-50"
      >
        {RATES.map((r) => (
          <option key={r} value={String(r)}>
            {r.toFixed(2)}x
          </option>
        ))}
      </select>
    </div>
  );
}
