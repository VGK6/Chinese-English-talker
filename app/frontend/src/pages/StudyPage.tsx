import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, Heart, SkipForward, Volume2, X, XCircle } from "lucide-react";
import type { Card, WordRecord } from "@contracts";
import { db } from "../lib/db";
import { findWordRecord } from "../lib/dict";
import { markLastStudy } from "../lib/data-guard";
import { getStudyQueue, saveStudyQueue, type StageScores, type StudyQueue } from "../lib/settings";
import { rateCard, valueToRating, type RatingValue } from "../lib/srs";
import { canSettle, computeRating, needsWrongEntry, nextStagePosition, stageProgress, type StageNo } from "../lib/stages";
import { recordWrong } from "../lib/wrongbook";
import { englishVoiceReady, initSpeech, speak, voiceAvailable } from "../lib/speaker";
import { toggleFavorite } from "../lib/decks";
import { toast } from "../components/Toast";

const RATING_OPTIONS: { value: RatingValue; label: string; cls: string }[] = [
  { value: 1, label: "忘记", cls: "border-danger/40 bg-danger/10 text-danger hover:bg-danger/20" },
  { value: 2, label: "模糊", cls: "border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20" },
  { value: 3, label: "记得", cls: "border-success/40 bg-success/10 text-success hover:bg-success/20" },
  { value: 4, label: "熟练", cls: "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20" },
];

const STAGE_LABELS: Record<StageNo, string> = { 1: "①翻译", 2: "②听写", 3: "③中译英" };

/** 输入归一化：大小写不敏感、忽略首尾空格与标点（蓝图 §4.2 判定容错） */
function normalizeAnswer(text: string): string {
  return (text || "").trim().toLowerCase().replace(/[^a-z0-9']/g, "");
}

/**
 * 学习页（S1.5 三阶段轮次式，蓝图 §4.2）：
 * 全体词 ①看词翻译 → ②单词听写 → ③中译英；三环节齐全后统一结算
 * （3:4:3 加权写 ReviewLog，任一环节 0 分入错题本，一次复习只计一次）。
 */
export default function StudyPage() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState<StudyQueue | null>(null);
  const [stageDone, setStageDone] = useState<Record<string, StageScores>>({});
  const [pos, setPos] = useState<{ stage: StageNo | "done"; index: number }>({ stage: "done", index: 0 });
  const [loading, setLoading] = useState(true);
  const [finished, setFinished] = useState(false);
  const [summary, setSummary] = useState({ reviewed: 0, wrong: 0 });
  const [revealed, setRevealed] = useState(false);
  const [input, setInput] = useState("");
  const [feedback, setFeedback] = useState<null | { correct: boolean; expected: string; trans: string; forgot?: boolean }>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [record, setRecord] = useState<WordRecord | null>(null);
  const [voiceChecked, setVoiceChecked] = useState(false);
  const shownAtRef = useRef(0);
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const decks = useLiveQuery(() => db.decks.toArray(), []);

  useEffect(() => {
    initSpeech();
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const q = await getStudyQueue();
      if (!alive) return;
      if (!q || q.items.length === 0) {
        setLoading(false);
        setFinished(true);
        return;
      }
      const done = q.stageDone ?? {};
      setQueue(q);
      setStageDone(done);
      setPos(nextStagePosition(q.items, done));
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const currentItem = queue && pos.stage !== "done" ? queue.items[pos.index] : undefined;
  const currentKey = currentItem?.cardKey ?? null;
  const deckName = decks?.find((d) => d.id === card?.deck)?.name;

  const persist = useCallback(
    async (items: StudyQueue["items"], done: Record<string, StageScores>) => {
      if (!queue) return;
      const next: StudyQueue = { ...queue, items, stageDone: done };
      setQueue(next);
      setStageDone(done);
      await saveStudyQueue(next);
    },
    [queue]
  );

  const advance = useCallback(async (items: StudyQueue["items"], done: Record<string, StageScores>) => {
    const p = nextStagePosition(items, done);
    if (p.stage === "done") {
      const wrong = Object.values(done).filter((s) => needsWrongEntry(s)).length;
      setSummary({ reviewed: items.length, wrong });
      setFinished(true);
      await saveStudyQueue(null);
      return;
    }
    setPos(p);
  }, []);

  const skipMissing = useCallback(
    async (cardKey: string) => {
      if (!queue) return;
      const items = queue.items.filter((i) => i.cardKey !== cardKey);
      const done = { ...stageDone };
      delete done[cardKey];
      await persist(items, done);
      await advance(items, done);
    },
    [queue, stageDone, persist, advance]
  );

  // 当前词内容加载（单词 + 词典记录）；卡片不存在（导入/删除导致）→ 移出队列继续
  useEffect(() => {
    setRevealed(false);
    setInput("");
    setFeedback(null);
    setCard(null);
    setRecord(null);
    if (!currentKey) return;
    let alive = true;
    shownAtRef.current = Date.now();
    void (async () => {
      const c = await db.cards.get(currentKey);
      if (!alive) return;
      if (!c) {
        void skipMissing(currentKey);
        return;
      }
      setCard(c);
      const rec = await findWordRecord(c.word);
      if (alive) setRecord(rec);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  // 阶段②：进入即自动播发音（空格/按钮可重听）
  useEffect(() => {
    if (!queue || pos.stage !== 2 || !card) return;
    const timer = window.setTimeout(() => {
      if (englishVoiceReady()) speak(card.word);
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [pos.stage, pos.index, card, queue]);

  // 阶段②：无英文语音 → 自动跳过听写并提示（不判 0，不计加权）
  useEffect(() => {
    if (!queue || pos.stage !== 2) return;
    if (voiceChecked) return;
    const timer = window.setTimeout(() => {
      // S6.5（FIX-M4）：原生 App 走系统 TTS，不因 Web Speech 缺失被跳过（voiceAvailable 统一判读）
      if (!voiceAvailable()) {
        setVoiceChecked(true);
        void skipStage2All("当前环境不支持英文发音，已跳过听写环节（不计分）");
      }
    }, 900);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos.stage, queue, voiceChecked]);

  /** 三环节齐全 → 统一结算一次：事务写卡 + 日志 + 错题本（T1.5-9a 原子化） */
  const settleIfReady = useCallback(
    async (cardKey: string, done: Record<string, StageScores>): Promise<Record<string, StageScores>> => {
      const s = done[cardKey];
      if (!s || !canSettle(s)) return done;
      const c = await db.cards.get(cardKey);
      if (!c) return { ...done, [cardKey]: { ...s, settled: true } };
      const now = new Date();
      const rating = computeRating(s);
      const next = rateCard(c, rating, now);
      const isWrong = needsWrongEntry(s);
      await db.transaction("rw", db.cards, db.reviewLogs, db.wrongWords, async () => {
        await db.cards.put(next);
        await db.reviewLogs.add({
          cardKey,
          rating: valueToRating(rating),
          reviewedAt: now.toISOString(),
          elapsedMs: Math.max(0, Math.round(now.getTime() - shownAtRef.current)),
        });
        if (isWrong) await recordWrong(next.word, next.deck, now);
      });
      markLastStudy(now);
      return { ...done, [cardKey]: { ...s, settled: true } };
    },
    []
  );

  const rate = useCallback(
    async (value: RatingValue) => {
      if (!queue || !currentKey || busyRef.current) return;
      busyRef.current = true;
      try {
        const done = { ...stageDone, [currentKey]: { ...(stageDone[currentKey] ?? {}), r1: value } };
        const nextDone = await settleIfReady(currentKey, done);
        await persist(queue.items, nextDone);
        await advance(queue.items, nextDone);
      } finally {
        busyRef.current = false;
      }
    },
    [queue, currentKey, stageDone, settleIfReady, persist, advance]
  );

  const skipStage1 = useCallback(async () => {
    if (!queue || !currentKey) return;
    const s = stageDone[currentKey] ?? {};
    if (s.skip1) {
      toast("已跳过一次，请先自评");
      return;
    }
    const item = queue.items.find((i) => i.cardKey === currentKey);
    if (!item) return;
    const items = [...queue.items.filter((i) => i.cardKey !== currentKey), item];
    const done = { ...stageDone, [currentKey]: { ...s, skip1: true } };
    await persist(items, done);
    await advance(items, done);
  }, [queue, currentKey, stageDone, persist, advance]);

  const submitAnswer = useCallback(async () => {
    if (!queue || !currentKey || !card || busyRef.current) return;
    if (pos.stage !== 2 && pos.stage !== 3) return;
    busyRef.current = true;
    try {
      const ok = normalizeAnswer(input) === normalizeAnswer(card.word);
      const key = pos.stage === 2 ? "r2" : "r3";
      const done = { ...stageDone, [currentKey]: { ...(stageDone[currentKey] ?? {}), [key]: ok ? 4 : 0 } };
      const nextDone = await settleIfReady(currentKey, done);
      await persist(queue.items, nextDone);
      setFeedback({ correct: ok, expected: card.word, trans: record?.trans ?? "" });
    } finally {
      busyRef.current = false;
    }
  }, [queue, currentKey, card, pos.stage, input, stageDone, record, settleIfReady, persist]);

  const proceed = useCallback(async () => {
    if (!queue) return;
    setFeedback(null);
    await advance(queue.items, stageDone);
  }, [queue, stageDone, advance]);

  /** 忘记（阶段②/③）：不输入、直接记 0 分（计入权重、入错题本），显示正确答案+释义，点继续进入下一词 */
  const forgetAnswer = useCallback(async () => {
    if (!queue || !currentKey || !card || busyRef.current) return;
    if (pos.stage !== 2 && pos.stage !== 3) return;
    busyRef.current = true;
    try {
      const key = pos.stage === 2 ? "r2" : "r3";
      const done = { ...stageDone, [currentKey]: { ...(stageDone[currentKey] ?? {}), [key]: 0 } };
      const nextDone = await settleIfReady(currentKey, done);
      await persist(queue.items, nextDone);
      setFeedback({ correct: false, expected: card.word, trans: record?.trans ?? "", forgot: true });
    } finally {
      busyRef.current = false;
    }
  }, [queue, currentKey, card, pos.stage, stageDone, record, settleIfReady, persist]);

  const skipStage23 = useCallback(async () => {
    if (!queue || !currentKey || (pos.stage !== 2 && pos.stage !== 3)) return;
    const key = pos.stage === 2 ? "skip2" : "skip3";
    const done = { ...stageDone, [currentKey]: { ...(stageDone[currentKey] ?? {}), [key]: true } };
    const nextDone = await settleIfReady(currentKey, done);
    await persist(queue.items, nextDone);
    await advance(queue.items, nextDone);
  }, [queue, currentKey, pos.stage, stageDone, settleIfReady, persist, advance]);

  const skipStage2All = useCallback(
    async (message: string) => {
      if (!queue) return;
      toast(message);
      const done: Record<string, StageScores> = { ...stageDone };
      for (const item of queue.items) {
        const s = done[item.cardKey] ?? {};
        if (s.r2 === undefined && !s.skip2) done[item.cardKey] = { ...s, skip2: true };
      }
      await persist(queue.items, done);
      await advance(queue.items, done);
    },
    [queue, stageDone, persist, advance]
  );

  const exit = useCallback(async () => {
    if (queue) await saveStudyQueue(queue);
    navigate("/words");
  }, [queue, navigate]);

  const reveal = useCallback(() => {
    setRevealed(true);
  }, []);

  // 键盘：Esc 退出；阶段①空格显示释义/1~4 评分；阶段②③ Enter 提交/继续
  useEffect(() => {
    if (finished || loading) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void exit();
        return;
      }
      if (pos.stage === 1 && revealed && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        void rate(Number(e.key) as RatingValue);
        return;
      }
      if (pos.stage === 1 && !revealed && e.key === " ") {
        e.preventDefault();
        reveal();
        return;
      }
      if ((pos.stage === 2 || pos.stage === 3) && e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (feedback) void proceed();
        else if (input.trim()) void submitAnswer();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finished, loading, pos.stage, revealed, feedback, input, exit, reveal, proceed, submitAnswer, rate]);

  const toggleFav = async () => {
    if (!card) return;
    await toggleFavorite(card.cardKey, !card.favorite);
    setCard({ ...card, favorite: !card.favorite });
  };

  const stageNo: StageNo = pos.stage === "done" ? 3 : pos.stage;
  const total = queue?.items.length ?? 0;
  const stageDoneCount = queue ? stageProgress(queue.items, stageDone, stageNo) : 0;

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted">正在加载学习队列…</div>;
  }

  if (finished || !currentItem) {
    return (
      <section className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <div className="text-4xl">🎉</div>
        <h1 className="text-lg font-semibold">今日任务完成</h1>
        <p className="text-sm text-muted">
          本轮复习 {summary.reviewed} 词{summary.wrong > 0 ? ` · 新错词 ${summary.wrong} 个（已入错题本）` : " · 全部答对"}
        </p>
        <button type="button" onClick={() => navigate("/words")} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg hover:opacity-90">
          返回词书
        </button>
      </section>
    );
  }

  const phonetic = record ? record.phonetic_uk || record.phonetic_us : "";

  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void exit()} aria-label="退出学习" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
          <X className="h-5 w-5" />
        </button>
        {deckName && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{deckName}</span>}
        <div className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted">
          {([1, 2, 3] as StageNo[]).map((s) => (
            <span key={s} className={`rounded-full px-2 py-0.5 ${pos.stage === s ? "bg-primary text-primary-fg" : "bg-border/60 text-muted"}`}>
              {STAGE_LABELS[s]}
            </span>
          ))}
          <span className="ml-auto">
            第 {stageDoneCount}/{total} 词
          </span>
        </div>
        {pos.stage === 1 && (
          <button
            type="button"
            onClick={() => void toggleFav()}
            aria-label={card?.favorite ? "取消收藏" : "收藏"}
            className={`rounded-btn p-1.5 ${card?.favorite ? "text-danger" : "text-muted hover:text-danger"}`}
          >
            <Heart className={`h-5 w-5 ${card?.favorite ? "fill-current" : ""}`} />
          </button>
        )}
      </header>

      <div className="h-1.5 w-full rounded-full bg-border">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${total > 0 ? Math.round((stageDoneCount / total) * 100) : 0}%` }} />
      </div>

      {/* 阶段①：看词翻译（闪卡） */}
      {pos.stage === 1 && (
        <>
          <div
            className="flex min-h-[300px] flex-col items-center justify-center rounded-card border border-border bg-surface p-6 md:p-10"
            onClick={() => (revealed ? undefined : reveal())}
            role="button"
            tabIndex={-1}
          >
            <div className="text-4xl font-semibold tracking-wide md:text-5xl">{card?.word}</div>
            <div className="mt-3 flex items-center gap-2 text-sm text-muted">
              {phonetic}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (card && !speak(card.word)) toast("当前环境不支持发音");
                }}
                aria-label="播放发音"
                className="rounded-btn p-1 hover:bg-bg hover:text-primary"
              >
                <Volume2 className="h-4 w-4" />
              </button>
            </div>
            {!revealed ? (
              <p className="mt-8 text-xs text-muted">点击卡片或按空格显示释义</p>
            ) : (
              <div className="mt-5 w-full max-w-xl space-y-2 text-center">
                {record?.pos && <div className="text-xs text-muted">{record.pos}</div>}
                <p className="whitespace-pre-line text-base leading-relaxed">{record?.trans || "（暂无词典数据）"}</p>
                {record && record.tags.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-1.5">
                    {record.tags.slice(0, 6).map((tag) => (
                      <span key={tag} className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          {!revealed ? (
            <button type="button" onClick={reveal} className="rounded-btn bg-primary px-4 py-2.5 text-sm text-primary-fg hover:opacity-90">
              显示释义（空格）
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
              {RATING_OPTIONS.map((opt) => (
                <button key={opt.value} type="button" onClick={() => void rate(opt.value)} className={`rounded-btn border px-3 py-2.5 text-sm ${opt.cls}`}>
                  {opt.value} {opt.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => void skipStage1()}
                className="flex items-center justify-center gap-1 rounded-btn border border-border px-3 py-2.5 text-sm text-muted hover:bg-bg hover:text-text"
              >
                <SkipForward className="h-4 w-4" /> 跳过
              </button>
            </div>
          )}
        </>
      )}

      {/* 阶段②：单词听写 */}
      {pos.stage === 2 && (
        <>
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-4 rounded-card border border-border bg-surface p-6 text-center">
            <button
              type="button"
              onClick={() => {
                if (!card || !speak(card.word)) toast("当前环境不支持发音");
              }}
              className="flex items-center gap-2 rounded-btn border border-primary/40 bg-primary/10 px-4 py-2 text-sm text-primary hover:bg-primary/15"
            >
              <Volume2 className="h-4 w-4" /> 播放（进入自动 1 次，点击重听）
            </button>
            <p className="text-xs text-muted">听到什么就写什么（提交前不显示单词与释义）</p>
          </div>
          {!feedback ? (
            <>
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && input.trim()) {
                    e.preventDefault();
                    void submitAnswer();
                  }
                }}
                placeholder="输入英文单词，回车提交"
                className="w-full rounded-card border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void submitAnswer()} disabled={!input.trim()} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg disabled:opacity-50">
                  提交
                </button>
                <button
                  type="button"
                  onClick={() => void forgetAnswer()}
                  title="不知道：直接记 0 分（进错题本）"
                  className="flex items-center gap-1 rounded-btn border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger hover:bg-danger/20"
                >
                  <XCircle className="h-4 w-4" /> 忘记
                </button>
                <button type="button" onClick={() => void skipStage23()} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text">
                  <SkipForward className="h-4 w-4" /> 跳过
                </button>
              </div>
            </>
          ) : (
            <div className={`rounded-card border p-4 text-sm ${feedback.correct ? "border-success/40 bg-success/10" : "border-danger/40 bg-danger/10"}`}>
              <div className="flex items-center gap-2 font-medium">
                {feedback.correct ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4 text-danger" />}
                {feedback.correct ? "✓ 正确" : feedback.forgot ? "已记 0 分（忘记）" : "✗ 错误"} · r₂={feedback.correct ? 4 : 0}
              </div>
              <div className="mt-1 text-xs text-muted">
                应为：<span className="font-medium text-text">{feedback.expected}</span>
                {feedback.trans ? ` · ${feedback.trans}` : ""}
              </div>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => void proceed()} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg">
                  继续（回车）
                </button>
                <button type="button" onClick={() => void skipStage23()} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text">
                  <SkipForward className="h-4 w-4" /> 跳过
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* 阶段③：中译英 */}
      {pos.stage === 3 && (
        <>
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-2 rounded-card border border-border bg-surface p-6 text-center">
            {record?.pos && <div className="text-xs text-muted">{record.pos}</div>}
            <p className="text-base leading-relaxed">{record?.trans || "（暂无词典数据）"}</p>
            <p className="text-xs text-muted">看释义写出英文单词（不显示英文）</p>
          </div>
          {!feedback ? (
            <>
              <input
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && input.trim()) {
                    e.preventDefault();
                    void submitAnswer();
                  }
                }}
                placeholder="输入英文单词，回车提交"
                className="w-full rounded-card border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void submitAnswer()} disabled={!input.trim()} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg disabled:opacity-50">
                  提交
                </button>
                <button
                  type="button"
                  onClick={() => void forgetAnswer()}
                  title="不知道：直接记 0 分（进错题本）"
                  className="flex items-center gap-1 rounded-btn border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger hover:bg-danger/20"
                >
                  <XCircle className="h-4 w-4" /> 忘记
                </button>
                <button type="button" onClick={() => void skipStage23()} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text">
                  <SkipForward className="h-4 w-4" /> 跳过
                </button>
              </div>
            </>
          ) : (
            <div className={`rounded-card border p-4 text-sm ${feedback.correct ? "border-success/40 bg-success/10" : "border-danger/40 bg-danger/10"}`}>
              <div className="flex items-center gap-2 font-medium">
                {feedback.correct ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4 text-danger" />}
                {feedback.correct ? "✓ 正确" : feedback.forgot ? "已记 0 分（忘记）" : "✗ 错误"} · r₃={feedback.correct ? 4 : 0}
              </div>
              <div className="mt-1 text-xs text-muted">
                应为：<span className="font-medium text-text">{feedback.expected}</span>
                {feedback.trans ? ` · ${feedback.trans}` : ""}
              </div>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => void proceed()} className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg">
                  继续（回车）
                </button>
                <button type="button" onClick={() => void skipStage23()} className="flex items-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text">
                  <SkipForward className="h-4 w-4" /> 跳过
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
