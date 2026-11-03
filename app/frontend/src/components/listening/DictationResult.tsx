import type { JudgeResult } from "../../lib/dictation";

const KIND_CLASS: Record<string, string> = {
  correct: "text-success",
  wrong: "text-danger underline decoration-danger/60 decoration-wavy",
  missing: "text-amber-600",
  extra: "text-muted line-through",
};

const KIND_TITLE: Record<string, string> = {
  correct: "✓ 正确",
  wrong: "✗ 拼写错误",
  missing: "~ 漏词",
  extra: "+ 多余词",
};

/** 听写判定区（蓝图 §5.3：✓✗~+ 标色） */
export default function DictationResult({ result }: { result: JudgeResult }) {
  return (
    <div className="rounded-btn border border-border bg-surface p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-medium">本句得分 {result.score}</span>
        <span className="text-xs text-muted">
          匹配 {result.correct}/{result.total} 词
        </span>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-1.5 gap-y-1 text-sm leading-relaxed">
        {result.words.map((word, index) => {
          if (word.kind === "extra") {
            return (
              <span key={`${index}-${word.actual}`} className={KIND_CLASS.extra} title={KIND_TITLE.extra}>
                +{word.actual}
              </span>
            );
          }
          if (word.kind === "missing") {
            return (
              <span key={`${index}-${word.expected}`} className={KIND_CLASS.missing} title={KIND_TITLE.missing}>
                ~{word.expected}
              </span>
            );
          }
          return (
            <span
              key={`${index}-${word.expected}`}
              className={KIND_CLASS[word.kind]}
              title={word.kind === "wrong" ? `✗ 正确拼写：${word.expected}` : KIND_TITLE[word.kind]}
            >
              {word.actual}
            </span>
          );
        })}
      </p>
    </div>
  );
}
