import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  native: true,
  languages: ["en-US", "zh-CN"] as string[],
  speak: vi.fn(async (_options: { text: string; lang?: string; rate?: number }) => undefined),
  stop: vi.fn(async () => undefined),
  toast: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => h.native,
    convertFileSrc: (uri: string) => uri,
  },
}));

vi.mock("@capacitor-community/text-to-speech", () => ({
  TextToSpeech: {
    speak: h.speak,
    stop: h.stop,
    getSupportedLanguages: async () => ({ languages: h.languages }),
    getSupportedVoices: async () => ({ voices: [] }),
    isLanguageSupported: async ({ lang }: { lang: string }) => ({ supported: h.languages.includes(lang) }),
    openInstall: async () => undefined,
    addListener: async () => ({ remove: async () => undefined }),
  },
}));

vi.mock("../../components/Toast", () => ({ toast: h.toast }));

import { __resetNativeCache } from "../native";
import { clampTtsRate, __resetTtsForTest } from "../tts-native";
import {
  englishVoiceReady,
  initSpeech,
  speak,
  speechSupported,
  stopSpeaking,
  voiceAvailable,
  __resetSpeakerForTest,
} from "../speaker";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("S6.5 原生 TTS（FIX-M4 · A1）", () => {
  beforeEach(() => {
    h.native = true;
    h.speak.mockClear();
    h.stop.mockClear();
    h.toast.mockClear();
    h.languages = ["en-US", "zh-CN"];
    __resetNativeCache();
    __resetSpeakerForTest();
    __resetTtsForTest();
  });

  it("clampTtsRate：限制 0.5~2.0，非法值回 1.0", () => {
    expect(clampTtsRate(1)).toBe(1);
    expect(clampTtsRate(0.1)).toBe(0.5);
    expect(clampTtsRate(5)).toBe(2);
    expect(clampTtsRate(Number.NaN)).toBe(1);
  });

  it("原生环境：支持发音、默认有英文语音、学习页②③不跳过", async () => {
    expect(speechSupported()).toBe(true);
    initSpeech();
    await flush();
    expect(englishVoiceReady()).toBe(true);
    expect(voiceAvailable()).toBe(true);
  });

  it("speak 走系统 TTS：语言 en-US、语速 clamp 生效", async () => {
    expect(speak("apple", 5)).toBe(true);
    await flush();
    expect(h.speak).toHaveBeenCalledTimes(1);
    const options = h.speak.mock.calls[0][0];
    expect(options.text).toBe("apple");
    expect(options.lang).toBe("en-US");
    expect(options.rate).toBe(2);
  });

  it("系统无英文语音 → englishVoiceReady=false（探测后）", async () => {
    h.languages = ["zh-CN"];
    initSpeech();
    await flush();
    expect(englishVoiceReady()).toBe(false);
    expect(voiceAvailable()).toBe(false);
  });

  it("发音失败 → 只提示一次「系统未安装英文语音」，不抛异常", async () => {
    h.speak.mockRejectedValueOnce(new Error("no engine"));
    expect(speak("apple")).toBe(true);
    await flush();
    expect(h.toast).toHaveBeenCalledTimes(1);
    expect(String(h.toast.mock.calls[0][0])).toContain("英文语音");
    h.speak.mockRejectedValueOnce(new Error("no engine"));
    speak("banana");
    await flush();
    expect(h.toast).toHaveBeenCalledTimes(1);
  });

  it("stopSpeaking 调原生 stop", async () => {
    stopSpeaking();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.stop).toHaveBeenCalledTimes(1);
  });
});

describe("S6.5 Web 分支不回归（PC 仍是 Web Speech）", () => {
  beforeEach(() => {
    h.native = false;
    __resetNativeCache();
    __resetSpeakerForTest();
    __resetTtsForTest();
  });

  it("node 环境无 window.speechSynthesis → 不支持发音（返回 false，不发原生请求）", () => {
    expect(speechSupported()).toBe(false);
    expect(englishVoiceReady()).toBe(false);
    expect(voiceAvailable()).toBe(false);
    expect(speak("apple")).toBe(false);
    expect(h.speak).not.toHaveBeenCalled();
  });
});
