import { useEffect, useRef } from "react";
import type { Line } from "@contracts";
import { usePlayer } from "../../hooks/usePlayer";
import { normalizeWord } from "../../lib/transcript";

interface TranscriptViewProps {
  lines: Line[] | null;
  showTranslation: boolean;
  /** S5：携带行号（0 起），供听力生词来源「素材标题 + 第N句」 */
  onWordClick?: (word: string, lineIndex?: number) => void;
  onSelectionChange?: (info: { text: string; startMs: number; endMs: number } | null) => void;
  /** FIX-03：行尾显式「加入片段」按钮 */
  onAddClip?: (index: number) => void;
}

function renderWords(line: Line, lineIndex: number, activeWord: number, onWordClick?: (word: string, lineIndex?: number) => void) {
  if (!line.words || line.words.length === 0) {
    return <span>{line.text}</span>;
  }
  return (
    <>
      {line.words.map((word, index) => (
        <span
          key={`${word.start_ms}-${index}`}
          role="button"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            const cleaned = normalizeWord(word.text) || word.text;
            onWordClick?.(cleaned, lineIndex);
          }}
          className={`cursor-pointer rounded px-0.5 ${
            index === activeWord ? "bg-primary/25 text-primary" : "hover:bg-primary/10"
          }`}
        >
          {word.text}
        </span>
      ))}
    </>
  );
}

/** 字幕区：行级/词级高亮、点句跳转、拖选回调（S2 蓝图 §5.2） */
export default function TranscriptView({ lines, showTranslation, onWordClick, onSelectionChange, onAddClip }: TranscriptViewProps) {
  const { currentLine, currentWord, jumpToLine } = usePlayer();
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!lines || currentLine < 0) return;
    const node = listRef.current?.querySelector<HTMLElement>(`[data-line="${currentLine}"]`);
    node?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [lines, currentLine]);

  if (!lines || lines.length === 0) {
    return <div className="p-6 text-center text-sm text-muted">暂无字幕</div>;
  }

  return (
    <div
      ref={listRef}
      className="flex-1 space-y-2 overflow-y-auto px-1 py-2"
      onMouseUp={() => {
        const selection = window.getSelection();
        const text = selection?.toString().trim() ?? "";
        if (!text) {
          onSelectionChange?.(null);
          return;
        }
        // 选区覆盖的行 → 取最小 start、最大 end
        const anchor = selection?.anchorNode?.parentElement;
        const focus = selection?.focusNode?.parentElement;
        const findLine = (el: HTMLElement | null | undefined): number => {
          let node: HTMLElement | null = el ?? null;
          while (node && !node.dataset.line) node = node.parentElement;
          return node?.dataset.line ? Number(node.dataset.line) : -1;
        };
        const a = findLine(anchor);
        const b = findLine(focus);
        const indexes = [a, b].filter((x) => x >= 0);
        if (indexes.length === 0) {
          onSelectionChange?.({ text, startMs: 0, endMs: 0 });
          return;
        }
        const lo = Math.min(...indexes);
        const hi = Math.max(...indexes);
        onSelectionChange?.({
          text: text.slice(0, 500),
          startMs: lines[lo].start_ms,
          endMs: lines[hi].end_ms,
        });
      }}
    >
      {lines.map((line, index) => (
        <p
          key={`${line.start_ms}-${index}`}
          data-line={index}
          onClick={() => jumpToLine(index, true)}
          className={`group cursor-pointer rounded-btn px-3 py-2 text-sm leading-relaxed transition-colors ${
            index === currentLine ? "bg-primary/10" : "hover:bg-bg"
          }`}
        >
          <span className="mr-2 select-none text-[11px] text-muted">{index + 1}.</span>
          {renderWords(line, index, index === currentLine ? currentWord : -1, onWordClick)}
          {showTranslation && line.translation && (
            <span className="mt-0.5 block text-xs text-muted">{line.translation}</span>
          )}
          {onAddClip && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddClip(index);
              }}
              title="把该句加入片段库"
              className="ml-2 shrink-0 rounded border border-border px-1.5 py-0.5 align-middle text-[10px] text-muted opacity-100 hover:border-primary/50 hover:text-primary md:opacity-0 md:group-hover:opacity-100"
            >
              ＋ 片段
            </button>
          )}
        </p>
      ))}
    </div>
  );
}
