import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Heart, SkipForward, Volume2, X } from "lucide-react";
import type { Card, WordRecord } from "@contracts";
import { db } from "../lib/db";
import { findWordRecord } from "../lib/dict";
import { markLastStudy } from "../lib/data-guard";
import { getStudyQueue, saveStudyQueue, type StudyQueue } from "../lib/settings";
import { rateCard, valueToRating, type RatingValue } from "../lib/srs";
import { speak } from "../lib/speaker";
import { toggleFavorite } from "../lib/decks";
import { toast } from "../components/Toast";

const RATING_OPTIONS: { value: RatingValue; label: string; cls: string }[] = [
  { value: 1, label: "忘记", cls: "border-danger/40 bg-danger/10 text-danger hover:bg-danger/20" },
  { value: 2, label: "模糊", cls: "border-amber-500/40 bg-amber-500/10 text-amber-600 hover:bg-amber-500/20" },
  { value: 3, label: "记得", cls: "border-success/40 bg-success/10 text-success hover:bg-success/20" },
  { value: 4, label: "熟练", cls: "border-primary/40 bg-primary/10 text-primary hover:bg-primary/20" },
];

/** 闪卡学习页（蓝图 §4.2）：正面→显示释义→1~4 自评→下一张；空格/1~4/Esc 快捷键 */
export default function StudyPage() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState<StudyQueue | null>(null);
  const [cards, setCards] = useState<Map<string, Card>>(new Map());
  const [records, setRecords] = useState<Map<string, WordRecord | null>>(new Map());
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [done, setDone] = useState(false);
  const [totals, setTotals] = useState({ review: 0, new: 0 });
  const [reviewDone, setReviewDone] = useState(0);
  const [newDone, setNewDone] = useState(0);
  const shownAtRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const q = await getStudyQueue();
      if (!alive) return;
      if (!q || q.items.length === 0) {
        setLoading(false);
        setDone(true);
        return;
      }
      const keys = [...new Set(q.items.map((i) => i.cardKey))];
      const rows = await db.cards.where("cardKey").anyOf(keys).toArray();
      if (!alive) return;
      setQueue(q);
      setCards(new Map(rows.map((c) => [c.cardKey, c])));
      setTotals({
        review: q.items.filter((i) => !i.isNew).length,
        new: q.items.filter((i) => i.isNew).length,
      });
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const current = queue && index < queue.items.length ? queue.items[index] : null;
  const card = current ? cards.get(current.cardKey) : undefined;
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const deckName = decks?.find((d) => d.id === card?.deck)?.name;

  // 当前词条内容按需加载（音标/释义/标签）
  useEffect(() => {
    if (!current || !card || records.has(current.cardKey)) return;
    let alive = true;
    void findWordRecord(card.word).then((rec) => {
      if (alive) {
        setRecords((prev) => {
          const next = new Map(prev);
          next.set(current.cardKey, rec);
          return next;
        });
      }
    });
    return () => {
      alive = false;
    };
  }, [current, card, records]);

  const record = current ? records.get(current.cardKey) ?? null : null;

  const saveRemaining = useCallback(
    async (q: StudyQueue, nextIndex: number) => {
      const remaining = q.items.slice(nextIndex);
      await saveStudyQueue(remaining.length > 0 ? { ...q, items: remaining } : null);
    },
    []
  );

  const advance = useCallback(async (q: StudyQueue, nextIndex: number) => {
    setIndex(nextIndex);
    setRevealed(false);
    if (nextIndex >= q.items.length) {
      setDone(true);
      await saveStudyQueue(null);
    } else {
      await saveRemaining(q, nextIndex);
    }
  }, [saveRemaining]);

  const rate = useCallback(
    async (value: RatingValue) => {
      if (!queue || !current || !card || busyRef.current) return;
      busyRef.current = true;
      try {
        const now = new Date();
        const next = rateCard(card, value, now);
        await db.cards.put(next);
        await db.reviewLogs.add({
          cardKey: current.cardKey,
          rating: valueToRating(value),
          reviewedAt: now.toISOString(),
          elapsedMs: Math.max(0, Math.round(now.getTime() - shownAtRef.current)),
        });
        markLastStudy(now);
        const nextCards = new Map(cards);
        nextCards.set(next.cardKey, next);
        setCards(nextCards);
        if (current.isNew) setNewDone((d) => d + 1);
        else setReviewDone((d) => d + 1);

        let items = [...queue.items];
        let retried = queue.retried;
        if (value === 1 && !retried.includes(current.cardKey)) {
          items.push({ ...current });
          retried = [...retried, current.cardKey];
        }
        const nextQueue: StudyQueue = { ...queue, items, retried };
        setQueue(nextQueue);
        await advance(nextQueue, index + 1);
      } finally {
        busyRef.current = false;
      }
    },
    [queue, current, card, cards, index, advance]
  );

  const skip = useCallback(async () => {
    if (!queue || !current || busyRef.current) return;
    busRef();
    let items = [...queue.items];
    let skipped = queue.skipped;
    if (!skipped.includes(current.cardKey)) {
      items.push({ ...current });
      skipped = [...skipped, current.cardKey];
    }
    const nextQueue: StudyQueue = { ...queue, items, skipped };
    setQueue(nextQueue);
    await advance(nextQueue, index + 1);
  }, [queue, current, index, advance]);

  function busRef() {
    busyRef.current = true;
    window.setTimeout(() => {
      busyRef.current = false;
    }, 0);
  }

  const exit = useCallback(async () => {
    if (queue && !done) {
      const remaining = queue.items.slice(index);
      await saveStudyQueue(remaining.length > 0 ? { ...queue, items: remaining } : null);
    }
    navigate("/words");
  }, [queue, index, done, navigate]);

  const reveal = useCallback(() => {
    if (!revealed) shownAtRef.current = Date.now();
    setRevealed(true);
  }, [revealed]);

  // 丢失卡片的项直接跳过（如导入/删除导致）
  useEffect(() => {
    if (!loading && !done && queue && current && !card) {
      void skip();
    }
  }, [loading, done, queue, current, card, skip]);

  useEffect(() => {
    if (done || loading) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void exit();
        return;
      }
      if (!current) return;
      if (!revealed) {
        if (e.key === " ") {
          e.preventDefault();
          reveal();
        }
        return;
      }
      if (["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        void rate(Number(e.key) as RatingValue);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done, loading, revealed, current, reveal, rate, exit]);

  const play = () => {
    if (card && !speak(card.word)) toast("当前环境不支持发音");
  };

  const toggleFav = async () => {
    if (!card) return;
    await toggleFavorite(card.cardKey, !card.favorite);
    setCards((prev) => {
      const next = new Map(prev);
      next.set(card.cardKey, { ...card, favorite: !card.favorite });
      return next;
    });
  };

  const total = queue ? queue.items.length : 0;
  const progress = total > 0 ? Math.min(100, Math.round((index / total) * 100)) : 0;

  if (loading) {
    return <div className="flex min-h-[50vh] items-center justify-center text-sm text-muted">正在加载学习队列…</div>;
  }

  if (done || !current) {
    return (
      <section className="flex min-h-[50vh] flex-col items-center justify-center gap-4">
        <div className="text-4xl">🎉</div>
        <h1 className="text-lg font-semibold">今日任务完成</h1>
        <p className="text-sm text-muted">休息一下，明天继续。</p>
        <button
          type="button"
          onClick={() => navigate("/words")}
          className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg hover:opacity-90"
        >
          返回词书
        </button>
      </section>
    );
  }

  const phonetic = record ? record.phonetic_uk || record.phonetic_us : "";

  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void exit()}
          aria-label="退出学习"
          className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="flex-1">
          <div className="h-1.5 w-full rounded-full bg-border">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            {deckName && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">{deckName}</span>}
            <span>
              复习 {Math.min(reviewDone, totals.review)}/{totals.review} · 新词 {Math.min(newDone, totals.new)}/{totals.new}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void toggleFav()}
          aria-label={card?.favorite ? "取消收藏" : "收藏"}
          className={`rounded-btn p-1.5 ${card?.favorite ? "text-danger" : "text-muted hover:text-danger"}`}
        >
          <Heart className={`h-5 w-5 ${card?.favorite ? "fill-current" : ""}`} />
        </button>
      </header>

      <div
        className="flex min-h-[320px] flex-col items-center justify-center rounded-card border border-border bg-surface p-6 md:p-10"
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
              play();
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
        <button
          type="button"
          onClick={reveal}
          className="rounded-btn bg-primary px-4 py-2.5 text-sm text-primary-fg hover:opacity-90"
        >
          显示释义（空格）
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {RATING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => void rate(opt.value)}
              className={`rounded-btn border px-3 py-2.5 text-sm ${opt.cls}`}
            >
              {opt.value} {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void skip()}
            className="flex items-center justify-center gap-1 rounded-btn border border-border px-3 py-2.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <SkipForward className="h-4 w-4" /> 跳过
          </button>
        </div>
      )}
    </section>
  );
}
