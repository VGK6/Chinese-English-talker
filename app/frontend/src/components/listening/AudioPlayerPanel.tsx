import { AlertTriangle, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { Link } from "react-router-dom";
import { formatTime } from "../../lib/transcript";
import { usePlayer, type LoopMode } from "../../hooks/usePlayer";

const RATES = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5];
const LOOP_LABELS: Record<LoopMode, string> = {
  off: "关闭循环",
  sentence: "单句循环",
  ab: "区间循环 A-B",
  whole: "整篇循环",
};

interface AudioPlayerPanelProps {
  compact?: boolean;
  showLoop?: boolean;
  showAB?: boolean;
}

/** 播放器面板：精听页内嵌 / 全局底栏共用（S2 蓝图 §5.2） */
export default function AudioPlayerPanel({ compact = false, showLoop = true, showAB = true }: AudioPlayerPanelProps) {
  const player = usePlayer();
  const { track, playing, timeMs, durationMs, rate, loopMode, abStart, abEnd, playbackError } = player;
  const percent = durationMs > 0 ? Math.min(100, (timeMs / durationMs) * 100) : 0;

  return (
    <div className="flex flex-col gap-2">
      {!compact && (
        <div className="truncate text-sm font-medium text-muted">{track?.title ?? "未选择素材"}</div>
      )}
      {playbackError && (
        <div className="flex items-start gap-1.5 rounded-btn border border-danger/40 bg-danger/10 px-2 py-1.5 text-[11px] text-danger">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span className="min-w-0 flex-1">{playbackError}</span>
          {!track?.local && (
            <Link to="/settings" className="shrink-0 underline">
              去设置
            </Link>
          )}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => player.prevLine()}
          aria-label="上一句"
          className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text"
        >
          <SkipBack className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => player.toggle()}
          disabled={!track}
          aria-label={playing ? "暂停" : "播放"}
          className="rounded-full bg-primary p-2 text-primary-fg hover:opacity-90 disabled:opacity-50"
        >
          {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => player.nextLine()}
          aria-label="下一句"
          className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text"
        >
          <SkipForward className="h-4 w-4" />
        </button>
        <span className="shrink-0 text-xs tabular-nums text-muted">
          {formatTime(timeMs)} / {formatTime(durationMs)}
        </span>
        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={Math.max(1, durationMs)}
            value={Math.min(timeMs, Math.max(1, durationMs))}
            onChange={(e) => player.seek(Number(e.target.value))}
            className="w-full accent-[rgb(var(--color-primary))]"
            aria-label="播放进度"
            style={{ backgroundSize: `${percent}% 100%` }}
          />
        </div>
        <select
          aria-label="倍速"
          value={String(rate)}
          onChange={(e) => player.setRate(Number(e.target.value))}
          className="rounded-btn border border-border bg-surface px-2 py-1 text-xs text-text"
        >
          {RATES.map((r) => (
            <option key={r} value={String(r)}>
              {r.toFixed(1)}x
            </option>
          ))}
        </select>
      </div>
      {showLoop && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="循环模式"
            value={loopMode}
            onChange={(e) => player.setLoopMode(e.target.value as LoopMode)}
            className="rounded-btn border border-border bg-surface px-2 py-1 text-xs text-text"
          >
            {(Object.keys(LOOP_LABELS) as LoopMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {LOOP_LABELS[mode]}
              </option>
            ))}
          </select>
          {showAB && (
            <button
              type="button"
              onClick={() => player.setAB(abStart === null ? Math.round(timeMs) : null, undefined)}
              className={`rounded-btn border px-2 py-1 ${abStart !== null ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted hover:text-text"}`}
            >
              A{abStart !== null ? `（${formatTime(abStart)}）` : ""}
            </button>
          )}
          {showAB && (
            <button
              type="button"
              onClick={() => {
                if (abStart !== null && abEnd === null && timeMs > abStart) {
                  player.setAB(abStart, Math.round(timeMs));
                  player.setLoopMode("ab");
                }
              }}
              className={`rounded-btn border px-2 py-1 ${abEnd !== null ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted hover:text-text"}`}
            >
              B{abEnd !== null ? `（${formatTime(abEnd)}）` : ""}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
