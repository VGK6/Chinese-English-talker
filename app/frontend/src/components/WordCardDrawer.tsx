import { useEffect, useState } from "react";
import type { Card, Deck, WordRecord } from "@contracts";
import { BookMarked, Heart, Volume2, X } from "lucide-react";
import { db } from "../lib/db";
import { findWordRecord } from "../lib/dict";
import { addWordsToDeck } from "../lib/decks";
import { addToInbox as addToInboxWord } from "../lib/inbox";
import { speak, speechSupported } from "../lib/speaker";
import { formatDue } from "../lib/ids";
import { toast } from "./Toast";

const TAG_LABELS: Record<string, string> = {
  gk: "高考",
  cet4: "四级",
  cet6: "六级",
  ky: "考研",
  toefl: "托福",
  gre: "GRE",
  ielts: "雅思",
  zk: "中考",
};

interface WordCardDrawerProps {
  open: boolean;
  cardKey: string | null;
  /** S2：听力点词等无卡场景，直接按单词展示 */
  word?: string | null;
  /** S5：加入生词本时的来源文本（如 `听力 · 六级真题 · 第3句`）；缺省按词卡详情/听力生词 */
  source?: string;
  onClose: () => void;
  onChanged?: () => void;
}

/** 词卡详情：PC 右侧抽屉 420px / 手机全屏弹层（蓝图 §4.3；S2 支持无卡 word 模式；S5 来源细化） */
export default function WordCardDrawer({ open, cardKey, word, source, onClose, onChanged }: WordCardDrawerProps) {
  const [card, setCard] = useState<Card | null>(null);
  const [displayWord, setDisplayWord] = useState("");
  const [record, setRecord] = useState<WordRecord | null>(null);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [stats, setStats] = useState({ total: 0, correct: 0 });
  const [membership, setMembership] = useState<Record<string, boolean>>({});
  const [inboxed, setInboxed] = useState(false);

  useEffect(() => {
    if (!open || (!cardKey && !word)) return;
    let alive = true;
    void (async () => {
      const current = cardKey ? await db.cards.get(cardKey) : undefined;
      const targetWord = current?.word ?? word ?? "";
      if (!alive || !targetWord) return;
      const rec = await findWordRecord(targetWord);
      const allDecks = await db.decks.toArray();
      let logs: { rating: string }[] = [];
      if (current) {
        logs = await db.reviewLogs.where("cardKey").equals(current.cardKey).toArray();
      }
      const member: Record<string, boolean> = {};
      for (const deck of allDecks) {
        member[deck.id] = deck.words.some((w) => w.toLowerCase() === targetWord.toLowerCase());
      }
      const inboxRow = await db.inbox.get(targetWord);
      if (!alive) return;
      setCard(current ?? null);
      setDisplayWord(targetWord);
      setRecord(rec);
      setDecks(allDecks);
      setStats({
        total: logs.length,
        correct: logs.filter((l) => l.rating === "good" || l.rating === "easy").length,
      });
      setMembership(member);
      setInboxed(Boolean(inboxRow));
    })();
    return () => {
      alive = false;
    };
  }, [open, cardKey, word]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || (!displayWord && !card)) return null;

  const customDecks = decks.filter((d) => d.type === "custom");
  const tags = record?.tags ?? [];
  const tagChips = tags.filter((t) => TAG_LABELS[t] || t).map((t) => TAG_LABELS[t] ?? t);

  const toggleFavorite = async () => {
    if (!card) return;
    const next = !card.favorite;
    await db.cards.update(card.cardKey, { favorite: next });
    setCard({ ...card, favorite: next });
    toast(next ? "已收藏" : "已取消收藏");
    onChanged?.();
  };

  const addToDeck = async (deckId: string) => {
    try {
      await addWordsToDeck(deckId, [displayWord]);
      const deckName = decks.find((d) => d.id === deckId)?.name ?? "";
      setMembership((prev) => ({ ...prev, [deckId]: true }));
      toast(`已加入《${deckName}》`);
      onChanged?.();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const addToInbox = async () => {
    if (inboxed) return;
    const result = await addToInboxWord(displayWord, source ?? (card ? "词卡详情" : "听力生词"));
    if (result.existed) {
      setInboxed(true);
      toast("已在生词本");
      return;
    }
    setInboxed(true);
    toast("已加入生词本");
  };

  const play = () => {
    if (!speak(displayWord)) toast("当前环境不支持发音");
  };

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-[420px] flex-col border-l border-border bg-surface shadow-xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium">词卡</h2>
          <button type="button" onClick={onClose} aria-label="关闭" className="rounded-btn p-1 text-muted hover:bg-bg hover:text-text">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          <div className="text-center">
            <div className="text-3xl font-semibold tracking-wide">{displayWord}</div>
            <button
              type="button"
              onClick={play}
              className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted hover:text-primary"
              title={speechSupported() ? "播放发音" : "当前环境不支持发音"}
            >
              <Volume2 className="h-4 w-4" />
              {record?.phonetic_uk || record?.phonetic_us
                ? `${record?.phonetic_uk ?? ""}${record?.phonetic_us && record?.phonetic_us !== record?.phonetic_uk ? ` / ${record.phonetic_us}` : ""}`
                : "播放发音"}
            </button>
          </div>

          {record ? (
            <div className="mt-4 space-y-3">
              {record.pos && <div className="text-xs text-muted">词性：{record.pos}</div>}
              <p className="whitespace-pre-line text-sm leading-relaxed">{record.trans || "（暂无中文释义）"}</p>
              {tagChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tagChips.map((label) => (
                    <span key={label} className="rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                      {label}
                    </span>
                  ))}
                </div>
              )}
              <div className="text-xs text-muted">词频：{record.freq > 0 ? record.freq : "—"}</div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-muted">暂无词典数据（仍可发音、加入词书/生词本）</p>
          )}

          <div className="mt-4 space-y-1.5 rounded-btn bg-bg p-3 text-xs text-muted">
            {card ? (
              <>
                <div>复习：已答 {stats.total} 次 · 正确 {stats.correct} 次</div>
                <div>下次复习：{formatDue(card.due)}</div>
                <div>收藏：{card.favorite ? "♥ 已收藏" : "未收藏"}</div>
              </>
            ) : (
              <div>未加入词书：暂无复习记录与收藏（加入词书后可收藏/复习）</div>
            )}
          </div>

          <div className="mt-4 rounded-btn border border-dashed border-border p-3 text-xs text-muted">
            例句：暂无例句（听力素材接入后自动补充）
          </div>

          <div className="mt-4 text-xs text-muted">
            加入词书：
            {customDecks.length === 0 ? (
              <span className="text-muted">暂无自定义词书，可先在单词页新建</span>
            ) : (
              <select
                defaultValue=""
                onChange={(e) => {
                  const deckId = e.target.value;
                  e.target.value = "";
                  if (deckId) void addToDeck(deckId);
                }}
                className="mt-1 w-full rounded-btn border border-border bg-bg px-2.5 py-1.5 text-sm text-text"
              >
                <option value="" disabled>
                  加入词书 ▾
                </option>
                {customDecks.map((deck) => (
                  <option key={deck.id} value={deck.id} disabled={Boolean(membership[deck.id])}>
                    {membership[deck.id] ? `已在《${deck.name}》` : deck.name}
                  </option>
                ))}
              </select>
            )}
            {customDecks.length > 0 && (
              <div className="mt-1 text-[11px]">
                {decks
                  .filter((d) => d.type === "builtin" && !membership[d.id])
                  .map((d) => `内置《${d.name}》词表不可修改`)
                  .join("；")}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2 border-t border-border px-4 py-3">
          <button
            type="button"
            onClick={() => void toggleFavorite()}
            disabled={!card}
            title={card ? (card.favorite ? "取消收藏" : "收藏") : "加入词书后可收藏"}
            className={`flex flex-1 items-center justify-center gap-1 rounded-btn border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 ${
              card?.favorite ? "border-danger/40 bg-danger/10 text-danger" : "border-border text-muted hover:bg-bg hover:text-text"
            }`}
          >
            <Heart className={`h-4 w-4 ${card?.favorite ? "fill-current" : ""}`} /> {card?.favorite ? "已收藏" : "收藏"}
          </button>
          <button
            type="button"
            onClick={() => void addToInbox()}
            disabled={inboxed}
            className="flex flex-1 items-center justify-center gap-1 rounded-btn border border-border px-3 py-2 text-sm text-muted hover:bg-bg hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
          >
            <BookMarked className="h-4 w-4" /> {inboxed ? "已入生词本" : "加入生词本"}
          </button>
        </div>
      </aside>
    </div>
  );
}
