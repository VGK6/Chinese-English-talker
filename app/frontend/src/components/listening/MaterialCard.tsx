import { BookOpenCheck, Download, FileText, Languages, Mic, Pencil, Trash2, Volume2 } from "lucide-react";
import type { MaterialItem } from "../../lib/listening-api";
import { SOURCE_LABELS } from "../../lib/listening-api";
import { formatTime } from "../../lib/transcript";

interface MaterialCardProps {
  material: MaterialItem;
  /** FIX-05b：手机端隐藏 PC 专属操作（转写/编辑/译文/导出/删除） */
  isMobile?: boolean;
  dictation: { done: number; total: number } | null;
  transcribePercent: number | null;
  onListen: () => void;
  onDictation: () => void;
  onTranscribe: () => void;
  onEdit: () => void;
  onExport: () => void;
  onDelete: () => void;
  onTranslate: () => void;
}

/** 素材卡（蓝图 §5.1） */
export default function MaterialCard({
  material,
  isMobile = false,
  dictation,
  transcribePercent,
  onListen,
  onDictation,
  onTranscribe,
  onEdit,
  onExport,
  onDelete,
  onTranslate,
}: MaterialCardProps) {
  const transcribed = Boolean(material.transcript_path);
  const dictationPercent = dictation && dictation.total > 0 ? Math.round((dictation.done / dictation.total) * 100) : 0;
  return (
    <div className="rounded-card border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium">{material.title}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="rounded-full bg-bg px-1.5 py-0.5">{SOURCE_LABELS[material.source_tag] ?? material.source_tag}</span>
            <span>{formatTime(material.duration_ms)}</span>
            {transcribed ? (
              <span className="text-success">已转写 ✓</span>
            ) : transcribePercent !== null ? (
              <span className="text-primary">转写中 {Math.round(transcribePercent * 100)}%</span>
            ) : (
              <span className="text-muted">未转写</span>
            )}
            {dictation && (
              <span>
                听写进度 {dictation.done}/{dictation.total}
              </span>
            )}
          </div>
        </div>
        <Volume2 className="h-4 w-4 shrink-0 text-muted" aria-hidden />
      </div>
      {dictation && dictation.total > 0 && (
        <div className="mt-2 h-1 rounded-full bg-border">
          <div className="h-full rounded-full bg-primary" style={{ width: `${dictationPercent}%` }} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onListen}
          disabled={!transcribed}
          title={transcribed ? "精听" : "未转写，请先转写（PC 端）"}
          className="rounded-btn bg-primary px-2.5 py-1 text-xs text-primary-fg hover:opacity-90 disabled:opacity-40"
        >
          精听
        </button>
        <button
          type="button"
          onClick={onDictation}
          disabled={!transcribed}
          className="rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text disabled:opacity-40"
        >
          听写
        </button>
        {isMobile && (
          // S6.5（FIX-M5 · E1）：手机端显示 [导出素材包]（原生 Filesystem + 分享面板）
          <button
            type="button"
            onClick={onExport}
            className="rounded-btn border border-border px-2 py-1 text-xs text-muted hover:bg-bg hover:text-text"
            aria-label="导出素材包"
            title="导出素材包（保存到手机/分享）"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        )}
        {!isMobile && (
          <>
            <button
              type="button"
              onClick={onTranscribe}
              disabled={transcribed || transcribePercent !== null}
              className="rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text disabled:opacity-40"
            >
              {transcribePercent !== null ? "转写中" : "转写"}
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="rounded-btn border border-border px-2 py-1 text-xs text-muted hover:bg-bg hover:text-text"
              aria-label="编辑"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onTranslate}
              className="rounded-btn border border-border px-2 py-1 text-xs text-muted hover:bg-bg hover:text-text"
              aria-label="生成译文"
              title="生成译文（需配置 LLM）"
            >
              <Languages className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onExport}
              className="rounded-btn border border-border px-2 py-1 text-xs text-muted hover:bg-bg hover:text-text"
              aria-label="导出素材包"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="rounded-btn border border-danger/40 px-2 py-1 text-xs text-danger hover:bg-danger/10"
              aria-label="删除素材"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
      {isMobile && (
        <p className="mt-2 text-[11px] text-muted">手机端：转写/编辑/译文/删除请到 PC 端操作（导出素材包可直接保存到手机；音频可连 PC 在线播放）</p>
      )}
      <div className="mt-2 flex items-center gap-1 text-[11px] text-muted">
        <BookOpenCheck className="h-3 w-3" />
        {material.tags.length > 0 ? material.tags.join("、") : "无标签"}
        <FileText className="ml-2 h-3 w-3" />
        {transcribed ? "词级字幕可用" : "字幕待转写"}
        <Mic className="ml-2 h-3 w-3" />
        {dictationPercent}%
      </div>
    </div>
  );
}
