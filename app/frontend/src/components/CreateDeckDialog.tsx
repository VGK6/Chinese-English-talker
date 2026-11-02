import { useEffect, useState } from "react";
import type { Deck } from "@contracts";
import Modal from "./Modal";
import { createCustomDeck } from "../lib/decks";
import { toast } from "./Toast";

interface CreateDeckDialogProps {
  open: boolean;
  decks: Deck[];
  onClose: () => void;
  onCreated: (deck: Deck) => void;
}

/** 新建词书（蓝图 §4.7：名称 ≤20 字，可选复制现有词书词表） */
export default function CreateDeckDialog({ open, decks, onClose, onCreated }: CreateDeckDialogProps) {
  const [name, setName] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setCopyFrom("");
      setError("");
      setSaving(false);
    }
  }, [open]);

  const submit = async () => {
    setSaving(true);
    try {
      const deck = await createCustomDeck(name, copyFrom || undefined);
      toast(`已创建词书《${deck.name}》`);
      onCreated(deck);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="新建词书"
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
            取消
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving || !name.trim()}
            className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
          >
            创建
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className="text-sm">词书名称（≤20 字）</span>
          <input
            type="text"
            value={name}
            maxLength={20}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：我的高频词"
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-sm">复制自现有词书（可选，只复制词表不复制进度）</span>
          <select
            value={copyFrom}
            onChange={(e) => setCopyFrom(e.target.value)}
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5 text-sm"
          >
            <option value="">不复制（空词书）</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}（{d.words.length} 词）
              </option>
            ))}
          </select>
        </label>
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
