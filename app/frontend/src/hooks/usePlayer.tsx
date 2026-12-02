import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Line } from "@contracts";
import { evaluateSentenceLoop, type LoopWindow } from "../lib/playback";
import { lineIndexAt, wordIndexAt } from "../lib/transcript";
import { pcHint, pcMissing } from "../lib/api-base";

export type LoopMode = "off" | "sentence" | "ab" | "whole";

export interface PlayerTrack {
  kind: "material" | "clip";
  id: string;
  title: string;
  url: string;
  /** S6.5：本地素材（手机本地库）→ 播放失败不提示「未连接 PC」 */
  local?: boolean;
}

export interface PlayerContextValue {
  track: PlayerTrack | null;
  lines: Line[] | null;
  playing: boolean;
  timeMs: number;
  durationMs: number;
  rate: number;
  loopMode: LoopMode;
  abStart: number | null;
  abEnd: number | null;
  currentLine: number;
  currentWord: number;
  /** S6.5：音频加载失败原因（未连接 PC / 格式不支持）；null=正常 */
  playbackError: string | null;
  playTrack: (track: PlayerTrack, lines?: Line[] | null, autoplay?: boolean) => void;
  playSegment: (startMs: number, endMs: number) => void;
  toggle: () => void;
  seek: (ms: number) => void;
  setRate: (rate: number) => void;
  setLoopMode: (mode: LoopMode) => void;
  setAB: (startMs: number | null, endMs?: number | null) => void;
  jumpToLine: (index: number, alsoPlay?: boolean) => void;
  nextLine: () => void;
  prevLine: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const guardRef = useRef<{ start: number; end: number } | null>(null);
  const loopModeRef = useRef<LoopMode>("off");
  const linesRef = useRef<Line[] | null>(null);
  const abRef = useRef<{ start: number | null; end: number | null }>({ start: null, end: null });
  /** FIX-01：单句循环锁定当前行（不受句间空隙影响） */
  const sentenceWindowRef = useRef<LoopWindow | null>(null);
  /** S6.5：音频加载失败提示（区分「未连接 PC」与本地文件缺失） */
  const trackRef = useRef<PlayerTrack | null>(null);

  const [track, setTrack] = useState<PlayerTrack | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const [timeMs, setTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [rate, setRateState] = useState(1);
  const [loopMode, setLoopModeState] = useState<LoopMode>("off");
  const [abStart, setAbStart] = useState<number | null>(null);
  const [abEnd, setAbEnd] = useState<number | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const describePlaybackError = useCallback((current: PlayerTrack | null): string => {
    if (!current) return "音频未加载";
    if (current.local) return "本地音频不可用（文件可能已被删除，请重新下载）";
    if (pcMissing()) return pcHint();
    return "音频加载失败：请确认 PC 后端已启动，或检查网络连接";
  }, []);

  useEffect(() => {
    loopModeRef.current = loopMode;
  }, [loopMode]);
  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);
  useEffect(() => {
    abRef.current = { start: abStart, end: abEnd };
  }, [abStart, abEnd]);

  const ensureAudio = useCallback((): HTMLAudioElement => {
    if (audioRef.current) return audioRef.current;
    const audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("timeupdate", () => {
      const t = audio.currentTime * 1000;
      setTimeMs(t);
      const guard = guardRef.current;
      if (guard && t >= guard.end - 20) {
        audio.pause();
        guardRef.current = null;
        return;
      }
      const mode = loopModeRef.current;
      if (mode === "ab" && abRef.current.start !== null && abRef.current.end !== null && t >= abRef.current.end) {
        audio.currentTime = abRef.current.start / 1000;
      } else if (mode === "sentence") {
        // FIX-01：窗口锁定，t 到达句尾（容差内）即回跳到句首，不依赖 lineIndexAt 的空隙行为
        const seekTo = evaluateSentenceLoop(t, sentenceWindowRef.current);
        if (seekTo !== null) {
          audio.currentTime = seekTo / 1000;
          setTimeMs(seekTo);
        }
      }
    });
    audio.addEventListener("loadedmetadata", () => setDurationMs((audio.duration || 0) * 1000));
    audio.addEventListener("ended", () => {
      // 单句/区间循环兜底：ended 时回到窗口起点继续
      const mode = loopModeRef.current;
      if (mode === "sentence" && sentenceWindowRef.current) {
        audio.currentTime = sentenceWindowRef.current.start_ms / 1000;
        void audio.play().catch(() => setPlaying(false));
        return;
      }
      if (mode === "ab" && abRef.current.start !== null && abRef.current.end !== null) {
        audio.currentTime = abRef.current.start / 1000;
        void audio.play().catch(() => setPlaying(false));
        return;
      }
      setPlaying(false);
    });
    audio.addEventListener("play", () => setPlaying(true));
    audio.addEventListener("pause", () => setPlaying(false));
    audio.addEventListener("canplay", () => setPlaybackError(null));
    audio.addEventListener("playing", () => setPlaybackError(null));
    audio.addEventListener("error", () => {
      setPlaying(false);
      setPlaybackError(describePlaybackError(trackRef.current));
    });
    audioRef.current = audio;
    return audio;
  }, [describePlaybackError]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const playTrack = useCallback(
    (next: PlayerTrack, nextLines?: Line[] | null, autoplay = true) => {
      const audio = ensureAudio();
      guardRef.current = null;
      trackRef.current = next;
      setPlaybackError(null);
      setTrack(next);
      setLines(nextLines ?? null);
      sentenceWindowRef.current = nextLines && nextLines.length > 0 ? nextLines[0] : null;
      setTimeMs(0);
      setDurationMs(0);
      audio.src = next.url;
      audio.load();
      if (autoplay) {
        void audio.play().catch(() => setPlaying(false));
      }
    },
    [ensureAudio]
  );

  const playSegment = useCallback(
    (startMs: number, endMs: number) => {
      const audio = ensureAudio();
      guardRef.current = { start: startMs, end: endMs };
      audio.currentTime = Math.max(0, startMs) / 1000;
      void audio.play().catch(() => setPlaying(false));
    },
    [ensureAudio]
  );

  const toggle = useCallback(() => {
    const audio = ensureAudio();
    if (audio.paused) void audio.play().catch(() => setPlaying(false));
    else audio.pause();
  }, [ensureAudio]);

  const seek = useCallback(
    (ms: number) => {
      const audio = ensureAudio();
      audio.currentTime = Math.max(0, ms) / 1000;
      setTimeMs(Math.max(0, ms));
    },
    [ensureAudio]
  );

  const setRate = useCallback(
    (value: number) => {
      const audio = ensureAudio();
      audio.playbackRate = value;
      setRateState(value);
    },
    [ensureAudio]
  );

  const setLoopMode = useCallback(
    (mode: LoopMode) => {
      const audio = ensureAudio();
      audio.loop = mode === "whole";
      if (mode === "sentence") {
        // FIX-01：进入单句循环时锁定当前行
        const ls = linesRef.current;
        const t = (audioRef.current?.currentTime ?? 0) * 1000;
        const idx = ls ? lineIndexAt(ls, t) : -1;
        sentenceWindowRef.current = ls && idx >= 0 ? ls[idx] : null;
      } else {
        sentenceWindowRef.current = null;
      }
      if (mode !== "ab") {
        setAbStart(null);
        setAbEnd(null);
      }
      setLoopModeState(mode);
    },
    [ensureAudio]
  );

  const setAB = useCallback(
    (start: number | null, end?: number | null) => {
      setAbStart(start);
      setAbEnd(end ?? null);
    },
    []
  );

  const jumpToLine = useCallback(
    (index: number, alsoPlay = false) => {
      const list = linesRef.current;
      if (!list || index < 0 || index >= list.length) return;
      const audio = ensureAudio();
      audio.currentTime = list[index].start_ms / 1000;
      setTimeMs(list[index].start_ms);
      // FIX-01：跳句时同步锁定单句循环窗口
      sentenceWindowRef.current = list[index];
      if (alsoPlay) void audio.play().catch(() => setPlaying(false));
    },
    [ensureAudio]
  );

  const nextLine = useCallback(() => {
    const list = linesRef.current;
    if (!list) return;
    const current = lineIndexAt(list, audioRef.current?.currentTime ? audioRef.current.currentTime * 1000 : timeMs);
    const target = current < 0 ? 0 : Math.min(list.length - 1, current + 1);
    jumpToLine(target);
  }, [jumpToLine, timeMs]);

  const prevLine = useCallback(() => {
    const list = linesRef.current;
    if (!list) return;
    const current = lineIndexAt(list, audioRef.current?.currentTime ? audioRef.current.currentTime * 1000 : timeMs);
    const target = current <= 0 ? 0 : current - 1;
    jumpToLine(target);
  }, [jumpToLine, timeMs]);

  const currentLine = useMemo(() => (lines ? lineIndexAt(lines, timeMs) : -1), [lines, timeMs]);
  const currentWord = useMemo(
    () => (lines && currentLine >= 0 ? wordIndexAt(lines[currentLine], timeMs) : -1),
    [lines, currentLine, timeMs]
  );

  const value: PlayerContextValue = {
    track,
    lines,
    playing,
    timeMs,
    durationMs,
    rate,
    loopMode,
    abStart,
    abEnd,
    currentLine,
    currentWord,
    playbackError,
    playTrack,
    playSegment,
    toggle,
    seek,
    setRate,
    setLoopMode,
    setAB,
    jumpToLine,
    nextLine,
    prevLine,
  };

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used within PlayerProvider");
  return ctx;
}
