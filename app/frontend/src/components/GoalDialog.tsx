import { useEffect, useState } from "react";
import Modal from "./Modal";
import { DEFAULT_LEARNING_SETTINGS, type LearningSettings } from "../lib/settings";

interface GoalDialogProps {
  open: boolean;
  initial: LearningSettings;
  onSave: (settings: LearningSettings) => Promise<void> | void;
  onClose: () => void;
}

/** 设置目标（图蓝 §4.1：每日新词 1~100 默认 20；复习上限 10~500 默认 100） */
export default function GoalDialog({ open, initial, onSave, onClose }: GoalDialogProps) {
  const [newTarget, setNewTarget] = useState(String(initial.dailyNewTarget));
  const [reviewLimit, setReviewLimit] = useState(String(initial.dailyReviewLimit));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setNewTarget(String(initial.dailyNewTarget));
      setReviewLimit(String(initial.dailyReviewLimit));
      setError("");
      setSaving(false);
    }
  }, [open, initial.dailyNewTarget, initial.dailyReviewLimit]);

  const submit = async () => {
    const n = Math.round(Number(newTarget));
    const r = Math.round(Number(reviewLimit));
    if (!Number.isFinite(n) || n < 1 || n > 100) {
      setError("每日新词需在 1~100 之间");
      return;
    }
    if (!Number.isFinite(r) || r < 10 || r > 500) {
      setError("每日复习上限需在 10~500 之间");
      return;
    }
    setSaving(true);
    try {
      await onSave({ dailyNewTarget: n, dailyReviewLimit: r });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="设置目标"
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
            取消
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={saving}
            className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
          >
            保存
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="block">
          <span className="text-sm">每日新词目标（1~100，默认 {DEFAULT_LEARNING_SETTINGS.dailyNewTarget}）</span>
          <input
            type="number"
            min={1}
            max={100}
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-sm">每日复习上限（10~500，默认 {DEFAULT_LEARNING_SETTINGS.dailyReviewLimit}）</span>
          <input
            type="number"
            min={10}
            max={500}
            value={reviewLimit}
            onChange={(e) => setReviewLimit(e.target.value)}
            className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5 text-sm"
          />
        </label>
        <p className="text-xs text-muted">保存后从下一次生成队列起生效，当日进行中的队列不打断（蓝图 §4.1）。</p>
        {error && <p className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
