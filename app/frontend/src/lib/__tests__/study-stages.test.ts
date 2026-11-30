import { describe, expect, it } from "vitest";
import type { StudyQueueItem } from "../settings";
import {
  canSettle,
  computeRating,
  needsWrongEntry,
  nextStagePosition,
  stageProgress,
  type StageNo,
} from "../stages";

const items: StudyQueueItem[] = [
  { cardKey: "a@cet4", isNew: false },
  { cardKey: "b@cet4", isNew: false },
  { cardKey: "c@cet4", isNew: true },
];

describe("三环节计分（蓝图 §4.2：3:4:3 加权 + 跳过归一化）", () => {
  it("三环节齐全：round((3r₁+4r₂+3r₃)/10)", () => {
    expect(computeRating({ r1: 4, r2: 4, r3: 4 })).toBe(4);
    expect(computeRating({ r1: 4, r2: 0, r3: 0 })).toBe(1); // 12/10=1.2 → 1
    expect(computeRating({ r1: 1, r2: 4, r3: 4 })).toBe(3); // (3+16+12)/10=3.1 → 3
    expect(computeRating({ r1: 2, r2: 4, r3: 0 })).toBe(2); // (6+16+0)/10=2.2 → 2
    expect(computeRating({ r1: 3, r2: 4, r3: 4 })).toBe(4); // (9+16+12)/10=3.7 → 4
  });

  it("跳过环节：按剩余有效权重归一化，不计 0 分", () => {
    expect(computeRating({ r1: 3, r2: 4, skip3: true })).toBe(4); // (9+16)/7=3.57 → 4
    expect(computeRating({ r1: 1, r2: 4, skip3: true })).toBe(3); // (3+16)/7=2.7 → 3
    expect(computeRating({ r1: 2, skip2: true, skip3: true })).toBe(2); // 仅 r₁ → 2
    expect(computeRating({ r1: 4, skip2: true, r3: 0 })).toBe(2); // (12+0)/6=2
  });

  it("仅剩一个有效环节时取该环节分数；无环节时兜底 1", () => {
    expect(computeRating({ r1: 1, skip2: true, skip3: true })).toBe(1);
    expect(computeRating({ skip2: true, skip3: true })).toBe(1);
  });

  it("0 分判定：仅阶段②/③答错记为错题；阶段①自评不会 0", () => {
    expect(needsWrongEntry({ r1: 2, r2: 0, r3: 4 })).toBe(true);
    expect(needsWrongEntry({ r1: 2, r2: 4, r3: 0 })).toBe(true);
    expect(needsWrongEntry({ r1: 1, r2: 4, r3: 4 })).toBe(false);
    expect(needsWrongEntry({ r1: 1, skip2: true, skip3: true })).toBe(false);
  });
});

describe("断点续做（stageDone）", () => {
  it("新队列从阶段①第一词开始", () => {
    const done = {};
    expect(nextStagePosition(items, done)).toEqual({ stage: 1, index: 0 });
  });

  it("阶段①进行中：定位到第一个未自评的词", () => {
    const done = { "a@cet4": { r1: 3 } };
    expect(nextStagePosition(items, done)).toEqual({ stage: 1, index: 1 });
  });

  it("阶段①完成后进入阶段②：定位第一个未听写的词", () => {
    const done = { "a@cet4": { r1: 3 }, "b@cet4": { r1: 2 } };
    expect(nextStagePosition(items, done)).toEqual({ stage: 1, index: 2 });
    const all = { "a@cet4": { r1: 3, r2: 4 }, "b@cet4": { r1: 2, skip2: true }, "c@cet4": { r1: 4 } };
    expect(nextStagePosition(items, all)).toEqual({ stage: 2, index: 2 });
  });

  it("阶段②完成后进入阶段③；全部完成后 done", () => {
    const s2done = {
      "a@cet4": { r1: 3, r2: 4 },
      "b@cet4": { r1: 2, r2: 0 },
      "c@cet4": { r1: 4, skip2: true },
    };
    expect(nextStagePosition(items, s2done)).toEqual({ stage: 3, index: 0 });
    const s3done = {
      "a@cet4": { r1: 3, r2: 4, r3: 4 },
      "b@cet4": { r1: 2, r2: 0, skip3: true },
      "c@cet4": { r1: 4, skip2: true, r3: 4 },
    };
    expect(nextStagePosition(items, s3done)).toEqual({ stage: "done", index: 3 });
  });

  it("canSettle：三环节齐全（含跳过）且未结算才可结算（一次复习只结算一次）", () => {
    expect(canSettle({ r1: 3, r2: 4, r3: 0 })).toBe(true);
    expect(canSettle({ r1: 3, r2: 4 })).toBe(false);
    expect(canSettle({ r1: 3, r2: 4, r3: 0, settled: true })).toBe(false);
    expect(canSettle({ r1: 3, skip2: true, skip3: true })).toBe(true);
  });

  it("阶段内进度：已完成词数 / 总词数", () => {
    const done = { "a@cet4": { r1: 3 }, "b@cet4": { r1: 4 } };
    expect(stageProgress(items, done, 1 as StageNo)).toBe(2);
    expect(stageProgress(items, done, 2 as StageNo)).toBe(0);
  });
});
