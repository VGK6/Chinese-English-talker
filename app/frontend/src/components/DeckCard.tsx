import { BookOpen, Settings } from "lucide-react";
import type { Deck } from "@contracts";
import ProgressRing from "./ProgressRing";

interface DeckCardProps {
  deck: Deck;
  checked: boolean;
  learnCount: number;
  learnedCount: number;
  busy: boolean;
  onToggle: () => void;
  onStudy: () => void;
  onManage: () => void;
}

/** 词书卡片（蓝图 §4.1：☑勾选 / 进度环 / [学习] / [管理]） */
export default function DeckCard({ deck, checked, learnCount, learnedCount, busy, onToggle, onStudy, onManage }: DeckCardProps) {
  const percent = learnCount > 0 ? Math.round((learnedCount / learnCount) * 100) : 0;
  return (
    <div className={`flex flex-col rounded-card border bg-surface p-4 ${checked ? "border-primary/60" : "border-border"}`}>
      <div className="flex items-start justify-between gap-2">
        <label className="flex min-w-0 cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggle}
            className="h-4 w-4 shrink-0 rounded border-border accent-[rgb(var(--color-primary))]"
            aria-label={`勾选 ${deck.name}`}
          />
          <span className="truncate text-sm font-medium">{deck.name}</span>
          {deck.type === "builtin" ? (
            <span className="shrink-0 rounded-full bg-bg px-1.5 py-0.5 text-[10px] text-muted">内置</span>
          ) : (
            <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">自定义</span>
          )}
        </label>
        <ProgressRing percent={percent} />
      </div>
      <div className="mt-2 text-xs text-muted">
        {learnCount.toLocaleString()} 词 · 已学 {learnedCount.toLocaleString()}
      </div>
      <div className="mt-auto flex items-center justify-between pt-3">
        <button
          type="button"
          onClick={onStudy}
          disabled={busy}
          className="flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <BookOpen className="h-3.5 w-3.5" /> 学习
        </button>
        <button
          type="button"
          onClick={onManage}
          className="flex items-center gap-1 rounded-btn border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-bg hover:text-text"
        >
          <Settings className="h-3.5 w-3.5" /> 管理
        </button>
      </div>
    </div>
  );
}
