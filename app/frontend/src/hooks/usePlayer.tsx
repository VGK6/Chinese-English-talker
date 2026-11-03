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
import { lineIndexAt, wordIndexAt } from "../lib/transcript";

export type LoopMode = "off" | "sentence" | "ab" | "whole";

export interface PlayerTrack {
  kind: "material" | "clip";
  id: string;
  title: string;
  url: string;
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

  const [track, setTrack] = useState<PlayerTrack | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [playing, setPlaying] = useState(false);
  const [timeMs, setTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [rate, setRateState] = useState(1);
  const [loopMode, setLoopModeState] = useState<LoopMode>("off");
  const [abStart, setAbStart] = useState<number | null>(null);
  const [abEnd, setAbEnd] = useState<number | null>(null);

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
      const ls = linesRef.current;
      if (mode === "ab" && abRef.current.start !== null && abRef.current.end !== null && t >= abRef.current.end) {
        audio.currentTime = abRef.current.start / 1000;
      } else if (mode === "sentence" && ls) {
        const idx = lineIndexAt(ls, t);
        if (idx >= 0 && t >= ls[idx].end_ms - 40) {
          audio.currentTime = ls[idx].start_ms / 1000;
        }
      }
    });
    audio.addEventListener("loadedmetadata", () => setDurationMs((audio.duration || 0) * 1000));
    audio.addEventListener("ended", () => setPlaying(false));
    audio.addEventListener("play", () => setPlaying(true));
    audio.addEventListener("pause", () => setPlaying(false));
    audioRef.current = audio;
    return audio;
  }, []);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const playTrack = useCallback(
    (next: PlayerTrack, nextLines?: Line[] | null, autoplay = true) => {
      const audio = ensureAudio();
      guardRef.current = null;
      setTrack(next);
      setLines(nextLines ?? null);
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
