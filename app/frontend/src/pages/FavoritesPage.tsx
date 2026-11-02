import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Heart, Volume2 } from "lucide-react";
import type { Card } from "@contracts";
import { db } from "../lib/db";
import { toggleFavorite } from "../lib/decks";
import { speak, speakSequential } from "../lib/speaker";
import { formatDue } from "../lib/ids";
import WordCardDrawer from "../components/WordCardDrawer";
import { toast } from "../components/Toast";

/** 收藏夹（蓝图 §4.1：收藏为卡属性，不影响到期；列表 + 单条/全部播放） */
export default function FavoritesPage() {
  const cards = useLiveQuery(() => db.cards.filter((c) => c.favorite).toArray(), []);
  const words = useLiveQuery(() => db.words.toArray(), []);
  const [openKey, setOpenKey] = useState<string | null>(null);

  const wordMap = useMemo(() => {
    const map = new Map<string, { phonetic: string; trans: string }>();
    for (const w of words ?? []) {
      map.set(w.word.toLowerCase(), { phonetic: w.phonetic_uk || w.phonetic_us, trans: w.trans });
    }
    return map;
  }, [words]);

  const playAll = () => {
    const rows = cards ?? [];
    if (rows.length === 0) return;
    speakSequential(rows.map((c) => c.word));
    toast(`正在播放 ${rows.length} 个词`);
  };

  const playOne = (card: Card) => {
    if (!speak(card.word)) toast("当前环境不支持发音");
  };

  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/words" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text" aria-label="返回">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-semibold md:text-2xl">收藏夹</h1>
        </div>
        <button
          type="button"
          onClick={playAll}
          disabled={!cards || cards.length === 0}
          className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text disabled:opacity-50"
        >
          全部播放
        </button>
      </header>

      {(!cards || cards.length === 0) && (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border p-8 text-center">
          <Heart className="h-8 w-8 text-muted" />
          <p className="text-sm text-muted">暂无收藏，学习时点 ♥ 即可收藏</p>
        </div>
      )}

      {cards && cards.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
          {cards.map((card) => {
            const record = wordMap.get(card.word.toLowerCase());
            return (
              <li key={card.cardKey} className="flex items-center gap-3 px-4 py-3">
                <button
                  type="button"
                  onClick={() => playOne(card)}
                  aria-label="播放发音"
                  className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-primary"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => setOpenKey(card.cardKey)} className="min-w-0 flex-1 text-left">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-medium">{card.word}</span>
                    {record?.phonetic && <span className="text-xs text-muted">{record.phonetic}</span>}
                  </div>
                  <div className="truncate text-xs text-muted">{record?.trans ?? "暂无词典数据"}</div>
                  <div className="mt-0.5 text-[11px] text-muted">到期：{formatDue(card.due)}</div>
                </button>
                <button
                  type="button"
                  onClick={() => void toggleFavorite(card.cardKey, false).then(() => toast("已取消收藏"))}
                  className="rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-danger"
                >
                  取消收藏
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <WordCardDrawer open={Boolean(openKey)} cardKey={openKey} onClose={() => setOpenKey(null)} />
    </section>
  );
}
