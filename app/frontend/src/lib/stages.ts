/**
 * S1.5 三环节纯逻辑（蓝图 §4.2）：加权计分、阶段定位、结算判定。
 * 纯函数，便于单测；不读写 IndexedDB。
 */
import type { StageScores, StudyQueueItem } from "./settings";
import type { RatingValue } from "./srs";

/** 三环节权重（蓝图 §4.2：3:4:3） */
export const WEIGHTS = { r1: 3, r2: 4, r3: 3 } as const;

export function clampRating(value: number): RatingValue {
  return (Math.min(4, Math.max(1, Math.round(value))) || 1) as RatingValue;
}

/** 三环节加权计分：仅计入有效环节（跳过的不计），按有效权重归一化后取整（1~4） */
export function computeRating(scores: StageScores): RatingValue {
  const parts: [number, number][] = [];
  if (typeof scores.r1 === "number") parts.push([WEIGHTS.r1, scores.r1]);
  if (typeof scores.r2 === "number") parts.push([WEIGHTS.r2, scores.r2]);
  if (typeof scores.r3 === "number") parts.push([WEIGHTS.r3, scores.r3]);
  if (parts.length === 0) return 1;
  const weightSum = parts.reduce((sum, [w]) => sum + w, 0);
  const raw = parts.reduce((sum, [w, r]) => sum + w * r, 0) / weightSum;
  return clampRating(raw);
}

export type StageNo = 1 | 2 | 3;
export type StagePosition = { stage: StageNo | "done"; index: number };

/** 断点定位：当前应停在哪个阶段的哪一项（items 顺序即处理顺序，阶段①跳过会移动到队尾） */
export function nextStagePosition(items: StudyQueueItem[], stageDone: Record<string, StageScores>): StagePosition {
  for (let i = 0; i < items.length; i += 1) {
    const s = stageDone[items[i].cardKey];
    if (!s || s.r1 === undefined) return { stage: 1, index: i };
  }
  for (let i = 0; i < items.length; i += 1) {
    const s = stageDone[items[i].cardKey] ?? {};
    if (s.r2 === undefined && !s.skip2) return { stage: 2, index: i };
  }
  for (let i = 0; i < items.length; i += 1) {
    const s = stageDone[items[i].cardKey] ?? {};
    if (s.r3 === undefined && !s.skip3) return { stage: 3, index: i };
  }
  return { stage: "done", index: items.length };
}

export function stage1Done(s: StageScores): boolean {
  return typeof s.r1 === "number";
}

export function stage2Done(s: StageScores): boolean {
  return typeof s.r2 === "number" || Boolean(s.skip2);
}

export function stage3Done(s: StageScores): boolean {
  return typeof s.r3 === "number" || Boolean(s.skip3);
}

/** 三环节齐全（含跳过）且尚未结算 → 可以统一结算（一次复习只结算一次） */
export function canSettle(s: StageScores): boolean {
  return stage1Done(s) && stage2Done(s) && stage3Done(s) && !s.settled;
}

/** 任一环节 0 分 → 本次复习结算时进入错题本（一次复习只计一次） */
export function needsWrongEntry(s: StageScores): boolean {
  return s.r2 === 0 || s.r3 === 0;
}

/** 阶段内进度：该阶段已完成的词数 / 总词数 */
export function stageProgress(items: StudyQueueItem[], stageDone: Record<string, StageScores>, stage: StageNo): number {
  let done = 0;
  for (const item of items) {
    const s = stageDone[item.cardKey] ?? {};
    if (stage === 1 ? stage1Done(s) : stage === 2 ? stage2Done(s) : stage3Done(s)) done += 1;
  }
  return done;
}
