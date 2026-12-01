import type { CorrectionItem } from "../../lib/chat-api";

/** 对话纠错卡（S3 · 蓝图 §6.2）：可折叠；失败静默（由页面控制是否渲染） */
export default function CorrectionCard({
  items,
  open,
  onToggle,
  onWord,
  onInbox,
}: {
  items: CorrectionItem[];
  open: boolean;
  onToggle: () => void;
  onWord: (word: string) => void;
  /** S5：加入生词本（来源=对话场景名） */
  onInbox?: (word: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="mt-2 rounded-btn border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-1 text-left font-medium text-amber-600">
        ★ 纠错 {items.length} 处 {open ? "▲" : "▼"}
      </button>
      {open && (
        <ul className="mt-1.5 space-y-1.5">
          {items.map((item, idx) => (
            <li key={idx} className="rounded-btn bg-surface/70 p-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-full bg-amber-500/20 px-1.5 text-[10px] text-amber-700">{item.type}</span>
                <span className="text-[11px] text-muted line-through">{item.original}</span>
                <span className="text-[11px] text-success">→ {item.suggestion}</span>
              </div>
              {item.explanation && <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{item.explanation}</p>}
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => onWord(item.suggestion.split(/\s+/)[0] || item.original.split(/\s+/)[0])}
                  className="rounded-btn border border-border px-1.5 py-0.5 text-[10px] text-muted hover:text-primary"
                >
                  + 加入词书
                </button>
                {onInbox && (
                  <button
                    type="button"
                    onClick={() => onInbox(item.suggestion.split(/\s+/)[0] || item.original.split(/\s+/)[0])}
                    className="rounded-btn border border-border px-1.5 py-0.5 text-[10px] text-muted hover:text-primary"
                  >
                    ☆ 加入生词本
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
