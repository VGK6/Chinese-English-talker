import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft } from "lucide-react";
import { db } from "../lib/db";
import { computeStats } from "../lib/stats";

/** 统计页（蓝图 §4.4）：概览卡 + 近 7/30 天柱状图 + 各词书进度 + 错题指标（S1.5） */
export default function StatsPage() {
  const cards = useLiveQuery(() => db.cards.toArray(), []);
  const logs = useLiveQuery(() => db.reviewLogs.toArray(), []);
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const wrongWords = useLiveQuery(() => db.wrongWords.toArray(), []);
  const [period, setPeriod] = useState<7 | 30>(7);

  const summary = useMemo(() => {
    const logRows = (logs ?? []).map(({ id, ...rest }) => rest);
    return computeStats(cards ?? [], logRows, decks ?? [], wrongWords ?? []);
  }, [cards, logs, decks, wrongWords]);

  const days = summary.days.slice(-period);
  const maxReviews = Math.max(1, ...days.map((d) => d.reviews));

  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/words" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text" aria-label="返回">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-semibold md:text-2xl">学习统计</h1>
        </div>
        <div className="flex gap-1 rounded-btn border border-border bg-surface p-0.5">
          {([7, 30] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-btn px-3 py-1 text-xs ${period === p ? "bg-primary text-primary-fg" : "text-muted hover:text-text"}`}
            >
              {p} 天
            </button>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "累计学习", value: summary.learnedCount.toLocaleString() },
          { label: "连续天数", value: `${summary.streakDays} 天` },
          { label: "今日复习", value: summary.todayReviews.toLocaleString() },
          { label: "总正确率", value: summary.accuracy === null ? "—" : `${summary.accuracy}%` },
        ].map((item) => (
          <div key={item.label} className="rounded-card border border-border bg-surface p-4">
            <div className="text-xs text-muted">{item.label}</div>
            <div className="mt-1 text-2xl font-semibold">{item.value}</div>
          </div>
        ))}
      </div>

      <section className="rounded-card border border-border bg-surface p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">错题本</h2>
          <Link to="/words/wrongbook" className="text-xs text-primary hover:underline">
            查看错题本 →
          </Link>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="rounded-btn bg-bg p-3">
            <div className="text-xs text-muted">错题本词数</div>
            <div className="mt-1 text-2xl font-semibold">{summary.wrongCount}</div>
          </div>
          <div className="rounded-btn bg-bg p-3">
            <div className="text-xs text-muted">答错 Top10（按答错次数）</div>
            {summary.wrongTop.length === 0 ? (
              <p className="mt-2 text-xs text-muted">暂无错题 🎉</p>
            ) : (
              <ol className="mt-2 space-y-1 text-xs">
                {summary.wrongTop.map((item, index) => (
                  <li key={`${item.word}@${item.deck}`} className="flex justify-between gap-2">
                    <span className="truncate">
                      {index + 1}. {item.word}
                    </span>
                    <span className="shrink-0 text-muted">{item.count} 次</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">近 {period} 天复习量</h2>
        <svg viewBox={`0 0 ${600} 170`} className="mt-3 w-full" role="img" aria-label={`近 ${period} 天复习量与正确率`}>
          {days.map((d, i) => {
            const barW = Math.max(2, 600 / period - (period > 14 ? 2 : 6));
            const x = i * (600 / period);
            const height = (d.reviews / maxReviews) * 120;
            const correct = d.reviews > 0 ? Math.round((d.correct / d.reviews) * height) : 0;
            return (
              <g key={d.date}>
                <rect x={x} y={145 - height} width={barW} height={height} rx={2} fill="rgb(var(--color-primary) / 0.35)" />
                {correct > 0 && <rect x={x} y={145 - correct} width={barW} height={correct} rx={2} fill="rgb(var(--color-primary))" />}
              </g>
            );
          })}
          {(() => {
            const points = days
              .map((d, i) => {
                if (d.reviews === 0) return null;
                const barW = Math.max(2, 600 / period - (period > 14 ? 2 : 6));
                const x = i * (600 / period) + barW / 2;
                const accuracy = d.correct / d.reviews;
                return { x, y: 145 - accuracy * 120 };
              })
              .filter((p): p is { x: number; y: number } => Boolean(p));
            if (points.length < 2) return null;
            return (
              <>
                <polyline
                  points={points.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="rgb(var(--color-success))"
                  strokeWidth={1.5}
                />
                {points.map((p, index) => (
                  <circle key={index} cx={p.x} cy={p.y} r={2} fill="rgb(var(--color-success))" />
                ))}
              </>
            );
          })()}
          <line x1={0} y1={145} x2={600} y2={145} stroke="rgb(var(--color-border))" strokeWidth={1} />
        </svg>
        <div className="mt-1 flex justify-between text-[10px] text-muted">
          <span>{days[0]?.date}</span>
          <span>{days[days.length - 1]?.date}</span>
        </div>
        <p className="mt-2 text-xs text-muted">
          实心柱=正确（good/easy）次数；绿色折线=当日正确率（good/easy ÷ 当日复习）；口径见蓝图 §4.4。
        </p>
      </section>

      <section className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">各词书进度</h2>
        <div className="mt-3 space-y-3">
          {summary.deckProgress.map((d) => (
            <div key={d.id}>
              <div className="flex justify-between text-xs text-muted">
                <span>{d.name}</span>
                <span>
                  {d.learned}/{d.total} · {d.percent}%
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-border">
                <div className="h-full rounded-full bg-primary" style={{ width: `${d.percent}%` }} />
              </div>
            </div>
          ))}
          {summary.deckProgress.length === 0 && <p className="text-xs text-muted">暂无词书</p>}
        </div>
      </section>
    </section>
  );
}
