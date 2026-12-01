/** S4 语音基础（录音/播放/计时/语速映射）：浏览器 MediaRecorder + Audio。
 *
 * - 录音：点击开关式（非按住），webm/opus 优先；权限拒绝/不支持返回中文错误；
 * - 播放：全局单例 Audio，新播报/停止即打断；
 * - 纯函数（msToClock/voiceRateFromPercent/percentFromVoiceRate/pickRecorderMime）可单测。
 */

export type RecorderStatus = "idle" | "recording" | "stopping";

interface ActiveRecorder {
  rec: MediaRecorder;
  stream: MediaStream;
  chunks: Blob[];
  mime: string;
  startedAt: number;
}

let active: ActiveRecorder | null = null;
let lastBlob: Blob | null = null;

/** 选择浏览器支持的录音 mime（webm/opus → webm → mp4 → 默认） */
export function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", ""];
  for (const mime of candidates) {
    try {
      if (mime === "" || MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* noop */
    }
  }
  return "";
}

/** 录音/识别耗时格式：mm:ss（>59 分钟仍显示分钟数） */
export function msToClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const mm = Math.floor(total / 60)
    .toString()
    .padStart(2, "0");
  const ss = (total % 60).toString().padStart(2, "0");
  return `${mm}:${ss}`;
}

/** 设置页语速百分比（-50~+50）→ 倍速（0.5~1.5） */
export function voiceRateFromPercent(percent: number): number {
  const pct = Math.max(-50, Math.min(50, Math.round(Number(percent) || 0)));
  return Math.round((1 + pct / 100) * 100) / 100;
}

/** 倍速（0.5~2.0）→ 设置页语速百分比（-50~+50），显示用 */
export function percentFromVoiceRate(rate: number): number {
  const value = Math.max(0.5, Math.min(2.0, Number(rate) || 1));
  return Math.round((value - 1) * 100);
}

function mediaSupported(): boolean {
  return typeof window !== "undefined" && typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined";
}

export async function startRecording(): Promise<{ ok: true } | { ok: false; error: string }> {
  if (active) return { ok: true };
  if (!mediaSupported()) {
    return { ok: false, error: "当前浏览器不支持录音（需 Chrome/Edge 等现代浏览器）" };
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "SecurityError") {
      return { ok: false, error: "请在浏览器设置中允许麦克风后重试" };
    }
    if (name === "NotFoundError") {
      return { ok: false, error: "未检测到麦克风设备" };
    }
    return { ok: false, error: "无法打开麦克风，请检查设备与权限" };
  }
  const mime = pickRecorderMime();
  let rec: MediaRecorder;
  try {
    rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
  } catch {
    stream.getTracks().forEach((track) => track.stop());
    return { ok: false, error: "当前浏览器不支持该录音格式" };
  }
  const chunks: Blob[] = [];
  rec.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };
  rec.start(250);
  active = { rec, stream, chunks, mime: mime || rec.mimeType || "audio/webm", startedAt: Date.now() };
  return { ok: true };
}

export function isRecording(): boolean {
  return active !== null && active.rec.state !== "inactive";
}

/** 录音已进行毫秒数（UI 计时） */
export function recordingElapsedMs(): number {
  return active ? Date.now() - active.startedAt : 0;
}

function stopStream(entry: ActiveRecorder): void {
  entry.stream.getTracks().forEach((track) => track.stop());
}

/** 结束录音并返回音频 Blob（无数据返回 null） */
export async function stopRecording(): Promise<Blob | null> {
  const entry = active;
  if (!entry) return null;
  active = null;
  const done = new Promise<void>((resolve) => {
    entry.rec.onstop = () => resolve();
  });
  try {
    entry.rec.stop();
  } catch {
    /* noop */
  }
  await done;
  stopStream(entry);
  if (entry.chunks.length === 0) {
    lastBlob = null;
    return null;
  }
  lastBlob = new Blob(entry.chunks, { type: entry.mime.split(";")[0] });
  return lastBlob;
}

/** 取消录音：丢弃数据并释放麦克风 */
export function cancelRecording(): void {
  const entry = active;
  active = null;
  lastBlob = null;
  if (!entry) return;
  try {
    entry.rec.onstop = null;
    entry.rec.stop();
  } catch {
    /* noop */
  }
  stopStream(entry);
}

/** 取消后最近一次录音（测试/兜底用） */
export function lastRecordedBlob(): Blob | null {
  return lastBlob;
}

// —— 播放（单例，打断式）——

let currentAudio: HTMLAudioElement | null = null;
let currentUrl: string | null = null;
let currentResolve: (() => void) | null = null;

export function isSpeaking(): boolean {
  return currentAudio !== null;
}

/** 播放音频 Blob；返回 Promise：播放结束/被停止时 resolve */
export function playSpeech(blob: Blob): Promise<void> {
  stopSpeech();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  currentAudio = audio;
  currentUrl = url;
  return new Promise((resolve) => {
    currentResolve = resolve;
    const cleanup = () => {
      if (currentAudio === audio) {
        currentAudio = null;
        currentResolve = null;
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        currentUrl = null;
      }
      resolve();
    };
    audio.onended = cleanup;
    audio.onerror = cleanup;
    audio.play().catch(cleanup);
  });
}

/** 停止当前播放（打断；等待中的 playSpeech 正常 resolve） */
export function stopSpeech(): void {
  const audio = currentAudio;
  if (!audio) return;
  const resolve = currentResolve;
  currentAudio = null;
  currentResolve = null;
  try {
    audio.pause();
    audio.currentTime = 0;
  } catch {
    /* noop */
  }
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = null;
  resolve?.();
}
