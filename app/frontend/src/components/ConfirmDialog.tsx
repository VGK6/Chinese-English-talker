import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 二次确认弹窗（删除词书/清除学习记录等，铁则：二次确认） */
export default function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "确认",
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div role="alertdialog" aria-modal="true" className="w-full max-w-sm rounded-card border border-border bg-surface p-5 shadow-xl">
        <div className="flex items-start gap-3">
          {danger && <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />}
          <div className="min-w-0">
            <h2 className="text-sm font-medium">{title}</h2>
            <div className="mt-1.5 text-sm text-muted">{message}</div>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-btn px-3 py-1.5 text-sm text-white ${danger ? "bg-danger hover:opacity-90" : "bg-primary hover:opacity-90"}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
