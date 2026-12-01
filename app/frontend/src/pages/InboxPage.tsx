import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Bookmark, Trash2 } from "lucide-react";
import { db } from "../lib/db";
import { addWordsToDeck } from "../lib/decks";
import ConfirmDialog from "../components/ConfirmDialog";
import { toast } from "../components/Toast";

/** 生词本（基础版，蓝图 §九 / S1）：收集入口（词卡详情）+ 列表 + 转入词书 + 移出 + 清空 */
export default function InboxPage() {
  const inboxRows = useLiveQuery(() => db.inbox.toArray(), []);
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const [clearOpen, setClearOpen] = useState(false);
  const [targetDeck, setTargetDeck] = useState("");

  const customDecks = useMemo(() => (decks ?? []).filter((d) => d.type === "custom"), [decks]);

  const transfer = async (word: string) => {
    if (!targetDeck) {
      toast("请先选择目标词书");
      return;
    }
    try {
      await addWordsToDeck(targetDeck, [word]);
      await db.inbox.delete(word);
      const deckName = customDecks.find((d) => d.id === targetDeck)?.name ?? "";
      toast(`已转入《${deckName}》`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async (word: string) => {
    await db.inbox.delete(word);
  };

  const clearAll = async () => {
    await db.inbox.clear();
    setClearOpen(false);
    toast("生词本已清空");
  };

  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/words" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text" aria-label="返回">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-semibold md:text-2xl">生词本</h1>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={targetDeck}
            onChange={(e) => setTargetDeck(e.target.value)}
            className="rounded-btn border border-border bg-surface px-2.5 py-1.5 text-sm text-text"
            aria-label="转入目标词书"
            title={customDecks.length === 0 ? "暂无自定义词书：请到单词页新建" : "选择目标词书后点 [转入词书]"}
          >
            <option value="">转入词书 ▾</option>
            {customDecks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setClearOpen(true)}
            disabled={!inboxRows || inboxRows.length === 0}
            className="flex items-center gap-1 rounded-btn border border-danger/40 px-3 py-1.5 text-sm text-danger hover:bg-danger/10 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" /> 清空
          </button>
        </div>
      </header>

      {(!inboxRows || inboxRows.length === 0) && (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border p-8 text-center">
          <Bookmark className="h-8 w-8 text-muted" />
          <p className="text-sm text-muted">生词本为空，可在词卡详情点「加入生词本」收集生词</p>
        </div>
      )}

      {inboxRows && inboxRows.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
          {inboxRows.map((row) => (
            <li key={row.word} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{row.word}</div>
                <div className="text-[11px] text-muted">
                  来源：{row.source} · {new Date(row.createdAt).toLocaleString("zh-CN")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void transfer(row.word)}
                className="rounded-btn border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs text-primary hover:bg-primary/15"
              >
                转入词书
              </button>
              <button
                type="button"
                onClick={() => void remove(row.word)}
                className="rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-danger"
              >
                移出
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={clearOpen}
        title="清空生词本"
        message="将移除生词本中的全部词条（不影响词书与复习进度）。确认清空？"
        confirmLabel="清空"
        onCancel={() => setClearOpen(false)}
        onConfirm={() => void clearAll()}
      />
    </section>
  );
}
