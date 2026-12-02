/** S6.5（FIX-M7 · E3'）：本地素材卡（手机端听力页「本地素材」分区）。
 *
 * 操作：精听 / 听写（需字幕）/ 导入字幕 / 删除；展示来源、时长、占用与字幕状态。
 */
import { useRef, useState } from "react";
import { FileText, ListMusic, Play, Trash2, Upload } from "lucide-react";
import type { LocalMaterialRow } from "../../lib/db";
import { formatBytes } from "../../lib/materials-local";
import { formatTime } from "../../lib/transcript";
import { toast } from "../Toast";

interface LocalMaterialCardProps {
  material: LocalMaterialRow;
  dictation: { done: number; total: number } | null;
  onListen: () => void;
  onDictation: () => void;
  onDelete: () => void;
  /** 导入字幕（.srt/.json）；返回解析后的句数用于提示 */
  onImportSubtitle: (file: File) => Promise<number>;
}

export default function LocalMaterialCard({
  material,
  dictation,
  onListen,
  onDictation,
  onDelete,
  onImportSubtitle,
}: LocalMaterialCardProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const lines = material.transcript?.lines.length ?? 0;
  const hasTranscript = lines > 0;
  const dictationPercent = dictation && dictation.total > 0 ? Math.round((dictation.done / dictation.total) * 100) : 0;

  const pickSubtitle = () => {
    if (busy) return;
    fileRef.current?.click();
  };

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const count = await onImportSubtitle(file);
      toast(`字幕已导入：${count} 句（可逐句精听/听写）`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="rounded-card border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium">{material.title}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
            <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-primary">本地</span>
            <span>{material.source || "本地文件"}</span>
            <span>{formatTime(material.durationMs)}</span>
            <span>{formatBytes(material.sizeBytes)}</span>
            {hasTranscript ? (
              <span className="text-success">字幕 {lines} 句 ✓</span>
            ) : (
              <span className="text-muted">无字幕</span>
            )}
            {dictation && <span>听写进度 {dictation.done}/{dictation.total}</span>}
          </div>
        </div>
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
          className="flex items-center gap-1 rounded-btn bg-primary px-2.5 py-1 text-xs text-primary-fg hover:opacity-90"
        >
          <Play className="h-3.5 w-3.5" /> 精听
        </button>
        <button
          type="button"
          onClick={() => {
            if (!hasTranscript) {
              toast("该素材无字幕：请先 [导入字幕]（.srt/.json）或连 PC 转写");
              return;
            }
            onDictation();
          }}
          disabled={!hasTranscript}
          title={hasTranscript ? "听写" : "需字幕：先导入 .srt/.json"}
          className="flex items-center gap-1 rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text disabled:opacity-40"
        >
          <ListMusic className="h-3.5 w-3.5" /> 听写
        </button>
        <button
          type="button"
          onClick={pickSubtitle}
          disabled={busy}
          className="flex items-center gap-1 rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text disabled:opacity-40"
        >
          <Upload className="h-3.5 w-3.5" /> {busy ? "导入中…" : hasTranscript ? "换字幕" : "导入字幕"}
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="flex items-center gap-1 rounded-btn border border-danger/40 px-2 py-1 text-xs text-danger hover:bg-danger/10"
          aria-label="删除本地素材"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".srt,.vtt,.json,text/plain,application/json"
          className="hidden"
          onChange={(event) => void handleFile(event.target.files?.[0])}
        />
      </div>

      <div className="mt-2 flex items-center gap-1 text-[11px] text-muted">
        <FileText className="h-3 w-3" />
        {hasTranscript ? "逐句精听 / 听写可用（离线）" : "可播放/变速/循环；导入字幕后可逐句精听与听写"}
      </div>
    </div>
  );
}
