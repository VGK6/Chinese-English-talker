import { describe, expect, it, vi, afterEach } from "vitest";
import { msToClock, percentFromVoiceRate, pickRecorderMime, voiceRateFromPercent } from "../voice";

describe("语音工具（S4）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("msToClock 格式化 mm:ss", () => {
    expect(msToClock(0)).toBe("00:00");
    expect(msToClock(7_400)).toBe("00:07");
    expect(msToClock(65_000)).toBe("01:05");
    expect(msToClock(-5)).toBe("00:00");
  });

  it("语速百分比与倍速互转", () => {
    expect(voiceRateFromPercent(0)).toBe(1);
    expect(voiceRateFromPercent(10)).toBe(1.1);
    expect(voiceRateFromPercent(-20)).toBe(0.8);
    expect(voiceRateFromPercent(80)).toBe(1.5); // 上限 +50%
    expect(voiceRateFromPercent(-80)).toBe(0.5); // 下限 -50%
    expect(percentFromVoiceRate(1.2)).toBe(20);
    expect(percentFromVoiceRate(0.7)).toBe(-30);
    expect(percentFromVoiceRate(1)).toBe(0);
  });
});
