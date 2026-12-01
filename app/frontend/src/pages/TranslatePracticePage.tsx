import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { nextPracticeQuestion, correctTranslation, type PracticeQuestion, type TranslationResult } from "../lib/chat-api";
import { bankFor, type PracticeDifficulty, type PracticeDirection } from "../lib/practice-bank";
import { addToInbox, translateSource } from "../lib/inbox";
import { toast } from "../components/Toast";

const DIRECTIONS: { value: PracticeDirection; label: string }[] = [
  { value: "zh2en", label: "中→英" },
  { value: "en2zh", label: "英→中" },
];

const DIFFICULTIES: { value: PracticeDifficulty; label: string }[] = [
  { value: "cet4", label: "四级" },
  { value: "cet6", label: "六级" },
  { value: "ky", label: "考研" },
];

interface Question extends PracticeQuestion {
  fromBank: boolean;
  id: string;
}

function fromBank(direction: PracticeDirection, difficulty: PracticeDifficulty, excludeId?: string): Question {
  const pool = bankFor(direction, difficulty).filter((q) => q.id !== excludeId);
  const list = pool.length > 0 ? pool : bankFor(direction, difficulty);
  const q = list[Math.floor(Math.random() * list.length)];
  return { source: q.source, reference: q.reference, keyPoints: q.keyPoints, direction: q.direction, difficulty: q.difficulty, fromBank: true, id: q.id };
}

/** 翻译练习页（S3 · 蓝图 §6.3）：方向/难度、内置题库 + AI 换题、批改展示 */
export default function TranslatePracticePage() {
  const [direction, setDirection] = useState<PracticeDirection>("zh2en");
  const [difficulty, setDifficulty] = useState<PracticeDifficulty>("cet6");
  const [question, setQuestion] = useState<Question | null>(null);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<TranslationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [solved, setSolved] = useState(0);

  const next = useCallback(
    (dir: PracticeDirection, diff: PracticeDifficulty, excludeId?: string) => {
      setQuestion(fromBank(dir, diff, excludeId));
      setInput("");
      setResult(null);
    },
    []
  );

  useEffect(() => {
    next(direction, difficulty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeDirection = (dir: PracticeDirection) => {
    setDirection(dir);
    next(dir, difficulty);
  };

  const changeDifficulty = (diff: PracticeDifficulty) => {
    setDifficulty(diff);
    next(direction, diff);
  };

  const submit = async () => {
    if (!question || !input.trim() || busy) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await correctTranslation(input.trim(), question.source, question.reference, question.direction, question.difficulty);
      setResult(res);
      setSolved((n) => n + 1);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const aiNext = async () => {
    if (!question || aiBusy) return;
    setAiBusy(true);
    try {
      const q = await nextPracticeQuestion(question.direction, question.difficulty);
      setQuestion({ ...q, fromBank: false, id: `ai-${Date.now()}` });
      setInput("");
      setResult(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setAiBusy(false);
    }
  };

  const retry = () => {
    setInput("");
    setResult(null);
  };

  /** S5：翻译批改错误项 → 生词本（来源=翻译练习 · 错误类型；词取 suggestion 首词） */
  const addErrorToInbox = async (suggestion: string, type: string) => {
    const word = (suggestion || "").split(/\s+/)[0] || "";
    if (!word) {
      toast("该错误项没有可加入的单词");
      return;
    }
    const result = await addToInbox(word, translateSource(type));
    toast(result.existed ? "已在生词本" : "已加入生词本");
  };

  const errorsByType = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of result?.errors ?? []) map[e.type] = (map[e.type] ?? 0) + 1;
    return map;
  }, [result]);

  if (!question) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted">加载题库…</div>;
  }

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link to="/chat" aria-label="返回对话" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-semibold md:text-2xl">翻译练习</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted">方向</span>
          <div className="flex gap-1 rounded-btn border border-border bg-surface p-0.5">
            {DIRECTIONS.map((d) => (
              <button
                key={d.value}
                type="button"
                onClick={() => changeDirection(d.value)}
                className={`rounded-btn px-2.5 py-1 ${direction === d.value ? "bg-primary text-primary-fg" : "text-muted hover:text-text"}`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <span className="text-muted">难度</span>
          <select
            value={difficulty}
            onChange={(e) => changeDifficulty(e.target.value as PracticeDifficulty)}
            className="rounded-btn border border-border bg-surface px-2 py-1 text-xs text-text"
          >
            {DIFFICULTIES.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      <div className="rounded-card border border-border bg-surface p-4">
        <div className="flex items-center justify-between text-xs text-muted">
          <span>第 {solved + 1} 题 · {question.direction === "zh2en" ? "中译英" : "英译中"} · {question.fromBank ? "题库" : "AI 生成"}</span>
          <span>已完成 {solved} 题</span>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed">{question.source}</p>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          rows={3}
          placeholder={question.direction === "zh2en" ? "写出你的英文译文…" : "写出你的中文译文…"}
          className="mt-3 w-full rounded-btn border border-border bg-bg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void submit()} disabled={!input.trim() || busy} className="flex items-center gap-1 rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} 提交批改
          </button>
          <button type="button" onClick={() => void aiNext()} disabled={aiBusy} className="flex items-center gap-1 rounded-btn border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary hover:bg-primary/15 disabled:opacity-50">
            {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} AI 换题
          </button>
          <button type="button" onClick={() => next(direction, difficulty, question.id)} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text">
            <RefreshCw className="h-4 w-4" /> 下一题
          </button>
        </div>
      </div>

      {result && (
        <div className={`rounded-card border bg-surface p-4 ${result.incomplete ? "border-danger/50" : "border-border"}`}>
          <div className="flex flex-wrap items-center gap-3">
            <div className={`text-3xl font-semibold ${result.incomplete ? "text-danger" : "text-primary"}`}>{result.score}</div>
            <div className="text-xs text-muted">
              得分（0~100）
              {result.incomplete && (
                <span className="ml-2 rounded-full bg-danger/10 px-2 py-0.5 text-danger">未完成翻译</span>
              )}
              {Object.entries(errorsByType).length > 0 && (
                <span className="ml-2">
                  {Object.entries(errorsByType)
                    .map(([type, count]) => `${type} ${count}`)
                    .join(" · ")}
                </span>
              )}
            </div>
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={retry} className="rounded-btn border border-border px-3 py-1.5 text-xs text-muted hover:bg-bg hover:text-text">
                重做
              </button>
              <button type="button" onClick={() => next(direction, difficulty, question.id)} className="rounded-btn bg-primary px-3 py-1.5 text-xs text-primary-fg">
                下一题
              </button>
            </div>
          </div>
          {result.incomplete && (
            <p className="mt-2 rounded-btn bg-danger/5 px-2 py-1 text-xs text-danger">
              未完成翻译：请先完成原句翻译再评分（拒答/未翻译/与原文无关均按低分处理）。
            </p>
          )}

          {result.errors.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {result.errors.map((e, idx) => (
                <div key={idx} className="rounded-btn bg-bg p-2 text-xs">
                  <span className="rounded-full bg-danger/10 px-1.5 text-[10px] text-danger">{e.type}</span>
                  {e.span && <span className="ml-1.5 line-through text-muted">{e.span}</span>}
                  {e.suggestion && <span className="ml-1.5 text-success">→ {e.suggestion}</span>}
                  {e.explanation && <p className="mt-0.5 text-[11px] text-muted">{e.explanation}</p>}
                  <button
                    type="button"
                    onClick={() => void addErrorToInbox(e.suggestion, e.type)}
                    className="mt-1 rounded-btn border border-border px-1.5 py-0.5 text-[10px] text-muted hover:text-primary"
                  >
                    ☆ 加入生词本
                  </button>
                </div>
              ))}
            </div>
          )}

          {result.reference && (
            <div className="mt-3 rounded-btn bg-bg p-2 text-xs">
              <span className="text-muted">参考译文：</span>
              <span className="whitespace-pre-wrap">{result.reference}</span>
            </div>
          )}
          {result.keyPoints.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {result.keyPoints.map((p) => (
                <span key={p} className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] text-primary">
                  <CheckCircle2 className="mr-0.5 inline h-3 w-3" /> {p}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
