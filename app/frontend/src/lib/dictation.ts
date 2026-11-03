/** 听写逐词判定（蓝图 §5.3 契约规则）。 */

export type JudgeKind = "correct" | "wrong" | "missing" | "extra";

export interface WordJudge {
  kind: JudgeKind;
  expected: string;
  actual: string;
}

export interface JudgeResult {
  words: WordJudge[];
  correct: number;
  total: number;
  /** 本句得分 = round(正确率 × 100) */
  score: number;
}

/** 归一化：大小写不敏感、标点不计入（保留缩写撇号 can't ≠ cant） */
export function normalizeWords(text: string): string[] {
  return (text || "")
    .split(/\s+/)
    .map((word) => word.toLowerCase().replace(/[^a-z0-9']/g, ""))
    .filter(Boolean);
}

const PUNCT = /[^a-z0-9']/g;

function visible(word: string): string {
  return word.replace(PUNCT, "");
}

/** 逐位置比对：原文词序列 vs 用户输入词序列 */
export function judgeSentence(expectedText: string, actualText: string): JudgeResult {
  const expected = (expectedText || "").split(/\s+/).filter(Boolean);
  const actual = (actualText || "").split(/\s+/).filter(Boolean);
  const expNorm = expected.map((w) => w.toLowerCase().replace(PUNCT, ""));
  const actNorm = actual.map((w) => w.toLowerCase().replace(PUNCT, ""));

  const length = Math.max(expNorm.length, actNorm.length);
  const words: WordJudge[] = [];
  let correct = 0;
  for (let i = 0; i < length; i += 1) {
    const exp = expected[i];
    const act = actual[i];
    if (i < expNorm.length && i < actNorm.length) {
      if (expNorm[i] === actNorm[i]) {
        words.push({ kind: "correct", expected: visible(exp), actual: visible(act) });
        correct += 1;
      } else {
        words.push({ kind: "wrong", expected: visible(exp), actual: visible(act) });
      }
    } else if (i < expNorm.length) {
      words.push({ kind: "missing", expected: visible(exp), actual: "" });
    } else {
      words.push({ kind: "extra", expected: "", actual: visible(act) });
    }
  }
  const total = expNorm.length;
  return {
    words,
    correct,
    total,
    score: total > 0 ? Math.round((correct / total) * 100) : 0,
  };
}
