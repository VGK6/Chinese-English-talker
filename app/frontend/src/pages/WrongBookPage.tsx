import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Trash2, TriangleAlert, Volume2 } from "lucide-react";
import type { WrongWord } from "@contracts";
import { db } from "../lib/db";
import { useIsMobile } from "../hooks/useIsMobile";
import { findWordRecord } from "../lib/dict";
import { removeWrongWord } from "../lib/wrongbook";
import { speak } from "../lib/speaker";
import ConfirmDialog from "../components/ConfirmDialog";
import { toast } from "../components/Toast";

function formatTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 错题本（蓝图 §4.8）：词 / 音标 / 释义 / 答错次数 / 上次答错 / [发音][移出] */
export default function WrongBookPage() {
  const isMobile = useIsMobile();
  const rows = useLiveQuery(() => db.wrongWords.toArray(), []);
  const decks = useLiveQuery(() => db.decks.toArray(), []);
  const [records, setRecords] = useState<Record<string, { phonetic: string; trans: string }>>({});
  const [removeTarget, setRemoveTarget] = useState<WrongWord | null>(null);

  const sorted = useMemo(() => [...(rows ?? [])].sort((a, b) => b.wrongCount - a.wrongCount), [rows]);
  const deckName = (id: string) => decks?.find((d) => d.id === id)?.name ?? id;

  // 惰性补词典数据（音标/释义）：仅补齐尚未加载的词
  const [recordsLoading, setRecordsLoading] = useState(false);
  useEffect(() => {
    const missing = sorted.slice(0, 60).filter((w) => !records[w.word.toLowerCase()]);
    if (missing.length === 0 || recordsLoading) return;
    let alive = true;
    setRecordsLoading(true);
    void (async () => {
      const next: Record<string, { phonetic: string; trans: string }> = {};
      for (const w of missing) {
        const rec = await findWordRecord(w.word);
        next[w.word.toLowerCase()] = { phonetic: rec ? rec.phonetic_uk || rec.phonetic_us : "", trans: rec?.trans ?? "" };
      }
      if (alive) setRecords((prev) => ({ ...prev, ...next }));
    })().finally(() => {
      if (alive) setRecordsLoading(false);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, records]);

  const doRemove = async () => {
    if (!removeTarget) return;
    await removeWrongWord(removeTarget.word, removeTarget.deck);
    setRemoveTarget(null);
    toast("已移出错题本");
  };

  return (
    <section className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/words" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text" aria-label="返回">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-semibold md:text-2xl">错题本</h1>
        </div>
        <span className="text-xs text-muted">共 {sorted.length} 词（下一次复习必现，之后每轮随机抽取最多 5 个）</span>
      </header>

      {sorted.length === 0 && (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border p-8 text-center">
          <TriangleAlert className="h-8 w-8 text-muted" />
          <p className="text-sm text-muted">复习中答错的词会自动进入错题本</p>
        </div>
      )}

      {sorted.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
          {sorted.map((row) => {
            const rec = records[row.word.toLowerCase()];
            return (
              <li key={`${row.word}@${row.deck}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-medium">{row.word}</span>
                    <span className="text-xs text-muted">{rec?.phonetic ?? ""}</span>
                    <span className="rounded-full bg-primary/10 px-1.5 text-[10px] text-primary">{deckName(row.deck)}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted">{rec?.trans || "（加载中…）"}</div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    答错 {row.wrongCount} 次 · 上次答错 {formatTime(row.lastWrongAt)}
                    {row.reviewCount > 0 ? ` · 已作为错题复习 ${row.reviewCount} 次` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!speak(row.word)) toast("当前环境不支持发音");
                    }}
                    aria-label="播放发音"
                    className="rounded-btn border border-border p-1.5 text-muted hover:bg-bg hover:text-primary"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setRemoveTarget(row)}
                    className="flex items-center gap-1 rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 移出
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {sorted.length === 0 && !isMobile && <p className="text-center text-xs text-muted">学习页答错（听写/中译英 0 分）即自动收录</p>}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="移出错题本"
        message={`将把「${removeTarget?.word ?? ""}」移出错题本（不影响该词的复习进度与日志）。确认移出？`}
        confirmLabel="移出"
        onCancel={() => setRemoveTarget(null)}
        onConfirm={() => void doRemove()}
      />
    </section>
  );
}
