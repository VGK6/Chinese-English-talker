import { useEffect, useRef, useState } from "react";
import type { Deck } from "@contracts";
import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import {
  addWordsToDeck,
  clearDeckLearning,
  deleteDeck,
  previewBatchWords,
  renameDeck,
} from "../lib/decks";
import { toast } from "./Toast";

interface DeckManageDialogProps {
  open: boolean;
  deck: Deck | null;
  onClose: () => void;
  onChanged: () => void;
}

/** 词书管理（蓝图 §4.7：批量添加/重命名/清除学习记录/删除） */
export default function DeckManageDialog({ open, deck, onClose, onChanged }: DeckManageDialogProps) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<{ matched: string[]; unmatched: string[] } | null>(null);
  const [renaming, setRenaming] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<null | "clear" | "delete">(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open && deck) {
      setText("");
      setPreview(null);
      setRenaming(deck.name);
      setError("");
      setConfirm(null);
    }
  }, [open, deck]);

  if (!deck) return null;
  const isCustom = deck.type === "custom";

  const parseWords = (): string[] =>
    text
      .split(/\r?\n/)
      .map((w) => w.trim())
      .filter(Boolean);

  const doPreview = async () => {
    setError("");
    const words = parseWords();
    if (words.length === 0) {
      setError("请先粘贴词表或选择文件");
      return;
    }
    const rows = await previewBatchWords(words);
    setPreview({
      matched: rows.filter((r) => r.matched).map((r) => r.word),
      unmatched: rows.filter((r) => !r.matched).map((r) => r.word),
    });
  };

  const doAdd = async () => {
    setError("");
    const words = preview ? [...preview.matched, ...preview.unmatched] : parseWords();
    if (words.length === 0) {
      setError("没有可添加的词");
      return;
    }
    try {
      const { added, skipped } = await addWordsToDeck(deck.id, words);
      toast(`已添加 ${added} 词${skipped > 0 ? `（${skipped} 词已存在跳过）` : ""}`);
      setPreview(null);
      setText("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const doRename = async () => {
    setError("");
    try {
      await renameDeck(deck.id, renaming);
      toast("已重命名");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <Modal open={open} onClose={onClose} title={`管理词书 · ${deck.name}`} wide
        footer={
          <button type="button" onClick={onClose} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
            关闭
          </button>
        }
      >
        <div className="space-y-5">
          {isCustom && (
            <section>
              <h3 className="text-sm font-medium">批量添加词</h3>
              <p className="mt-1 text-xs text-muted">每行一词，或选择 .txt / .csv 文件；匹配 ECDICT 后预览，未匹配词仅存原文。</p>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setPreview(null);
                }}
                rows={4}
                placeholder={"abandon\naccommodate\n..."}
                className="mt-2 w-full rounded-btn border border-border bg-bg px-3 py-2 text-sm"
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".txt,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void file.text().then((content) => {
                      setText((prev) => (prev ? `${prev}\n${content}` : content));
                      setPreview(null);
                    });
                    e.target.value = "";
                  }}
                />
                <button type="button" onClick={() => fileRef.current?.click()} className="rounded-btn border border-border px-2.5 py-1.5 text-xs text-muted hover:bg-bg hover:text-text">
                  选择文件
                </button>
                <button type="button" onClick={() => void doPreview()} className="rounded-btn border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs text-primary">
                  预览匹配
                </button>
                <button type="button" onClick={() => void doAdd()} className="rounded-btn bg-primary px-2.5 py-1.5 text-xs text-primary-fg">
                  确认添加
                </button>
              </div>
              {preview && (
                <div className="mt-2 rounded-btn bg-bg p-2 text-xs">
                  匹配 {preview.matched.length} 词；未匹配 {preview.unmatched.length} 词（仅存原文，词卡显示暂无词典数据）
                </div>
              )}
            </section>
          )}

          {isCustom && (
            <section>
              <h3 className="text-sm font-medium">重命名</h3>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={renaming}
                  maxLength={20}
                  onChange={(e) => setRenaming(e.target.value)}
                  className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-3 py-1.5 text-sm"
                />
                <button type="button" onClick={() => void doRename()} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
                  保存名称
                </button>
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-sm font-medium">学习数据</h3>
            <button
              type="button"
              onClick={() => setConfirm("clear")}
              className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
            >
              清除学习记录（词表与收藏保留）
            </button>
            {isCustom && (
              <button
                type="button"
                onClick={() => setConfirm("delete")}
                className="rounded-btn border border-danger/40 px-3 py-1.5 text-sm text-danger hover:bg-danger/10"
              >
                删除词书（含卡片与复习记录，不可恢复）
              </button>
            )}
          </section>

          {error && <p className="text-xs text-danger">{error}</p>}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirm === "clear"}
        title="清除学习记录"
        message={`将删除《${deck.name}》全部复习记录并重置卡片为新卡；词表与收藏保留。进度将丢失，确认继续？`}
        confirmLabel="清除"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void clearDeckLearning(deck.id).then(() => {
            toast("学习记录已清除");
            onChanged();
          });
        }}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        title="删除词书"
        message={`《${deck.name}》及其全部卡片与复习记录将被删除，进度将丢失，不可恢复。确认删除？`}
        confirmLabel="删除"
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          void deleteDeck(deck.id).then(() => {
            toast("词书已删除");
            onChanged();
            onClose();
          });
        }}
      />
    </>
  );
}
