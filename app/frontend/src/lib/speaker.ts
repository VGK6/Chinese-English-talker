/** S1 发音：Web=Web Speech API；S6.5（FIX-M4 · A1）原生 App=系统 TTS（离线可用）。
 *
 * - 对外 API 保持不变（speak/speakSequential/stopSpeaking/speechSupported/englishVoiceReady/initSpeech），
 *   PC 端行为零变化；
 * - 新增 `voiceAvailable()`：学习页②③判读用（原生设备不因 Web Speech 缺失被跳过）。
 */
import { isNativeApp } from "./native";
import {
  clampTtsRate,
  nativeProbeEnglish,
  nativeSpeak,
  nativeSpeakSequential,
  nativeStop,
} from "./tts-native";

const voicesCache: SpeechSynthesisVoice[] = [];
let initialized = false;
/** 原生端英文语音探测结果：null=未知（乐观可用）/true/false */
let nativeEnglish: boolean | null = null;

function webSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** 当前环境是否支持发音（原生=系统 TTS；Web=Web Speech） */
export function speechSupported(): boolean {
  if (isNativeApp()) return true;
  return webSpeechSupported();
}

function loadVoices(): void {
  if (!webSpeechSupported()) return;
  const english = window.speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
  if (english.length > 0) {
    voicesCache.splice(0, voicesCache.length, ...english);
  }
}

export function initSpeech(): void {
  if (initialized) return;
  initialized = true;
  if (isNativeApp()) {
    void nativeProbeEnglish().then((supported) => {
      nativeEnglish = supported;
    });
    return;
  }
  if (!webSpeechSupported()) return;
  loadVoices();
  window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
}

/** 是否有可用的英文发音（原生：探测失败按可用处理；Web：voices 缓存非空） */
export function englishVoiceReady(): boolean {
  if (isNativeApp()) return nativeEnglish !== false;
  return voicesCache.length > 0;
}

/** 学习页②③判读：设备具备发音能力且有英文语音 */
export function voiceAvailable(): boolean {
  return speechSupported() && englishVoiceReady();
}

/** 播放单词发音；返回是否已发起（不支持 → false，供 UI 置灰提示） */
export function speak(word: string, rate = 1): boolean {
  if (!speechSupported()) return false;
  if (isNativeApp()) {
    nativeSpeak(word, clampTtsRate(rate));
    return true;
  }
  const utterance = new SpeechSynthesisUtterance(word);
  if (voicesCache.length > 0) {
    utterance.voice = voicesCache[0];
    utterance.lang = voicesCache[0].lang;
  } else {
    utterance.lang = "en-US";
  }
  utterance.rate = rate;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return true;
}

/** 收藏夹"全部播放"：顺序朗读（间隔 900ms，可被取消） */
export function speakSequential(words: string[], rate = 1): void {
  if (!speechSupported()) return;
  if (isNativeApp()) {
    nativeSpeakSequential(words, clampTtsRate(rate));
    return;
  }
  window.speechSynthesis.cancel();
  words.forEach((word, index) => {
    window.setTimeout(() => speak(word, rate), index * 900);
  });
}

export function stopSpeaking(): void {
  if (isNativeApp()) {
    nativeStop();
    return;
  }
  if (webSpeechSupported()) window.speechSynthesis.cancel();
}

/** 仅测试使用：重置模块状态 */
export function __resetSpeakerForTest(): void {
  voicesCache.splice(0, voicesCache.length);
  initialized = false;
  nativeEnglish = null;
}
