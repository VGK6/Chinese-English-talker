import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { BarChart3, Bookmark, Heart, Plus, Settings2, Sparkles, TriangleAlert } from "lucide-react";
import type { Deck } from "@contracts";
import { db } from "../lib/db";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  countDueNow,
  getLearningSettings,
  getSelectedDeckIds,
  saveLearningSettings,
  saveStudyQueue,
  setSelectedDeckIds,
  type LearningSettings,
} from "../lib/settings";
import { buildSession } from "../lib/study";
import DeckCard from "../components/DeckCard";
import GoalDialog from "../components/GoalDialog";
import CreateDeckDialog from "../components/CreateDeckDialog";
import DeckManageDialog from "../components/DeckManageDialog";
import { toast } from "../components/Toast";

/** 单词首页：词书选择 + 今日计划 + 学习/复习入口（蓝图 §4.1） */
export default function WordsPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const cards = useLiveQuery(() => db.cards.toArray(), []);
  const inboxRows = useLiveQuery(() => db.inbox.toArray(), []);
  const wrongRows = useLiveQuery(() => db.wrongWords.toArray(), []);
  const [selected, setSelected] = useState<string[]>([]);
  const [settings, setSettings] = useState<LearningSettings | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [manageDeck, setManageDeck] = useState<Deck | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      setSelected(await getSelectedDeckIds());
      setSettings(await getLearningSettings());
    })();
  }, []);

  const deckList = decks ?? [];
  const cardList = cards ?? [];

  const learnedByDeck = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of cardList) {
      if (c.reps > 0) map[c.deck] = (map[c.deck] ?? 0) + 1;
    }
    return map;
  }, [cardList]);

  const selectedCards = useMemo(() => cardList.filter((c) => selected.includes(c.deck)), [cardList, selected]);
  const dueCount = useMemo(() => countDueNow(selectedCards), [selectedCards]);
  const newLeft = useMemo(() => {
    const remaining = selectedCards.filter((c) => c.state === 0 && c.reps === 0).length;
    return Math.min(remaining, settings?.dailyNewTarget ?? 20);
  }, [selectedCards, settings]);

  const toggleDeck = useCallback((deckId: string) => {
    setSelected((prev) => {
      const next = prev.includes(deckId) ? prev.filter((id) => id !== deckId) : [...prev, deckId];
      void setSelectedDeckIds(next);
      return next;
    });
  }, []);

  const start = useCallback(
    async (mode: "learn" | "review") => {
      if (busy) return;
      if (selected.length === 0) {
        toast("请先勾选词书");
        return;
      }
      setBusy(true);
      try {
        const queue = await buildSession(mode);
        if (queue.items.length === 0) {
          toast(mode === "review" ? "暂无到期复习卡" : "今日任务完成 🎉");
          return;
        }
        await saveStudyQueue(queue);
        navigate("/words/study");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [busy, selected.length, navigate]
  );

  const studyDeck = useCallback(
    async (deck: Deck) => {
      await setSelectedDeckIds([deck.id]);
      setSelected([deck.id]);
      await start("learn");
    },
    [start]
  );

  const saveGoal = async (next: LearningSettings) => {
    const saved = await saveLearningSettings(next);
    setSettings(saved);
    toast("目标已保存（下次生成队列生效）");
  };

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">单词</h1>
          <p className="mt-1 text-sm text-muted">词书选择 · 三环节学习（翻译/听写/中译英）· 复习调度 · 统计</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGoalOpen(true)}
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <Settings2 className="h-4 w-4" /> 设置目标
          </button>
          <Link
            to="/words/stats"
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <BarChart3 className="h-4 w-4" /> 统计
          </Link>
          <Link
            to="/words/favorites"
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <Heart className="h-4 w-4" /> 收藏夹
          </Link>
          <Link
            to="/words/inbox"
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <Bookmark className="h-4 w-4" /> 生词本
            {inboxRows && inboxRows.length > 0 && (
              <span className="rounded-full bg-primary/10 px-1.5 text-[10px] text-primary">{inboxRows.length}</span>
            )}
          </Link>
          <Link
            to="/words/wrongbook"
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <TriangleAlert className="h-4 w-4" /> 错题本
            {wrongRows && wrongRows.length > 0 && (
              <span className="rounded-full bg-danger/10 px-1.5 text-[10px] text-danger">{wrongRows.length}</span>
            )}
          </Link>
        </div>
      </header>

      <p className="-mt-2 text-xs text-muted">学习/复习：①看词翻译 → ②单词听写 → ③中译英（三环节加权计分，0 分自动进错题本）</p>

      {deckList.length === 0 ? (
        <div className="rounded-card border border-border bg-surface p-8 text-center text-sm text-muted">词库加载中…</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {deckList.map((deck) => (
            <DeckCard
              key={deck.id}
              deck={deck}
              checked={selected.includes(deck.id)}
              learnCount={deck.words.length}
              learnedCount={learnedByDeck[deck.id] ?? 0}
              busy={busy}
              onToggle={() => toggleDeck(deck.id)}
              onStudy={() => void studyDeck(deck)}
              onManage={() => setManageDeck(deck)}
            />
          ))}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border text-sm text-muted hover:border-primary/50 hover:text-primary"
          >
            <Plus className="h-5 w-5" />
            新建词书
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-surface p-4">
        <div className="text-sm text-muted">
          {selected.length === 0 ? (
            <span className="text-danger">请先勾选词书</span>
          ) : (
            <>
              已选词书：{deckList.filter((d) => selected.includes(d.id)).map((d) => d.name).join("、")}
              <span className="mx-2 text-border">|</span>
              今日计划：新词 {newLeft}/{settings?.dailyNewTarget ?? 20} · 待复习 {dueCount}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void start("learn")}
            disabled={busy || selected.length === 0 || (newLeft === 0 && dueCount === 0)}
            className="rounded-btn bg-primary px-4 py-2 text-sm text-primary-fg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Sparkles className="mr-1 inline h-4 w-4" />
            开始学习
          </button>
          <button
            type="button"
            onClick={() => void start("review")}
            disabled={busy || selected.length === 0 || dueCount === 0}
            className="rounded-btn border border-primary/40 bg-primary/10 px-4 py-2 text-sm text-primary hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
          >
            开始复习{dueCount > 0 ? ` (${dueCount})` : ""}
          </button>
          {isMobile && (
            <Link to="/words/stats" className="rounded-btn border border-border px-3 py-2 text-sm text-muted">
              统计
            </Link>
          )}
        </div>
      </div>

      <GoalDialog
        open={goalOpen}
        initial={settings ?? { dailyNewTarget: 20, dailyReviewLimit: 100 }}
        onSave={saveGoal}
        onClose={() => setGoalOpen(false)}
      />
      <CreateDeckDialog open={createOpen} decks={deckList} onClose={() => setCreateOpen(false)} onCreated={() => setCreateOpen(false)} />
      <DeckManageDialog open={Boolean(manageDeck)} deck={manageDeck} onClose={() => setManageDeck(null)} onChanged={() => undefined} />
    </section>
  );
}
