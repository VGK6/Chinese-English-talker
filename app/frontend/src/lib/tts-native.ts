/** S6.5（FIX-M4 · A1）：原生系统 TTS 封装（Android WebView 不实现 Web Speech）。
 *
 * - 插件按需动态加载（Web/PC 端不拉起插件代码）；
 * - 语速统一 clamp 0.5~2.0（蓝图 §6.4：手机端原生 TTS）；
 * - 失败（机型无英文语音包/引擎异常）→ 一次性 toast 提示，不阻塞背单词流程。
 */
import { toast } from "../components/Toast";

export const TTS_RATE_MIN = 0.5;
export const TTS_RATE_MAX = 2.0;

type TtsModule = typeof import("@capacitor-community/text-to-speech");

let modulePromise: Promise<TtsModule | null> | null = null;
let missingVoiceWarned = false;

/** 归一化语速到 0.5~2.0（非法值按 1.0） */
export function clampTtsRate(rate: number): number {
  const value = Number.isFinite(rate) ? rate : 1;
  return Math.min(TTS_RATE_MAX, Math.max(TTS_RATE_MIN, value));
}

async function loadTts(): Promise<TtsModule | null> {
  if (!modulePromise) {
    modulePromise = import("@capacitor-community/text-to-speech").catch(() => null);
  }
  return modulePromise;
}

function warnMissingVoice(): void {
  if (missingVoiceWarned) return;
  missingVoiceWarned = true;
  toast("系统未安装英文语音：请在系统设置→文字转语音中安装英文语音包");
}

/** 原生发音（异步执行；失败只提示一次） */
export function nativeSpeak(text: string, rate = 1): void {
  void (async () => {
    const mod = await loadTts();
    if (!mod) {
      warnMissingVoice();
      return;
    }
    try {
      await mod.TextToSpeech.speak({
        text,
        lang: "en-US",
        rate: clampTtsRate(rate),
        pitch: 1,
        volume: 1,
        category: "ambient",
      });
    } catch {
      warnMissingVoice();
    }
  })();
}

/** 原生顺序朗读（间隔 900ms，与 Web Speech 版一致） */
export function nativeSpeakSequential(words: string[], rate = 1): void {
  void (async () => {
    const mod = await loadTts();
    if (!mod) {
      warnMissingVoice();
      return;
    }
    for (const word of words) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await mod.TextToSpeech.speak({
          text: word,
          lang: "en-US",
          rate: clampTtsRate(rate),
          pitch: 1,
          volume: 1,
          category: "ambient",
        });
      } catch {
        warnMissingVoice();
        return;
      }
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => window.setTimeout(resolve, 900));
    }
  })();
}

/** 停止原生发音 */
export function nativeStop(): void {
  void (async () => {
    const mod = await loadTts();
    if (!mod) return;
    try {
      await mod.TextToSpeech.stop();
    } catch {
      /* noop */
    }
  })();
}

/**
 * 探测系统是否支持英文语音。
 * @returns true=支持；false=不支持；null=无法判定（探测失败/引擎不可用 → 调用方按乐观处理）
 */
export async function nativeProbeEnglish(): Promise<boolean | null> {
  const mod = await loadTts();
  if (!mod) return null;
  try {
    const { languages } = await mod.TextToSpeech.getSupportedLanguages();
    if (!Array.isArray(languages) || languages.length === 0) return null;
    return languages.some((lang) => /^en([-_]|$)/i.test(String(lang)));
  } catch {
    return null;
  }
}

/** 仅测试使用：重置一次性提示状态（插件模块缓存保留，避免测试间动态 import 竞态） */
export function __resetTtsForTest(): void {
  missingVoiceWarned = false;
}
