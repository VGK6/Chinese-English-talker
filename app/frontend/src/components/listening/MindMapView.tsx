import { useMemo } from "react";
import type { ClipItem, MaterialItem } from "../../lib/listening-api";
import { formatTime } from "../../lib/transcript";

interface MindMapViewProps {
  clips: ClipItem[];
  materials: MaterialItem[];
  onPlay: (clip: ClipItem) => void;
  onPlayMaterial?: (material: MaterialItem) => void;
}

/** 简化思维导图：素材节点 → 片段节点 + 静态连线（S2 用户批准简化版） */
export default function MindMapView({ clips, materials, onPlay, onPlayMaterial }: MindMapViewProps) {
  const groups = useMemo(() => {
    const byMaterial = new Map<string, ClipItem[]>();
    for (const clip of clips) {
      const key = clip.material_id ?? "";
      const list = byMaterial.get(key) ?? [];
      list.push(clip);
      byMaterial.set(key, list);
    }
    const materialById = new Map(materials.map((m) => [m.id, m]));
    const result: { key: string; label: string; material: MaterialItem | null; clips: ClipItem[] }[] = [];
    for (const [key, list] of byMaterial) {
      if (key && materialById.has(key)) {
        result.push({ key, label: materialById.get(key)!.title, material: materialById.get(key)!, clips: list });
      } else {
        result.push({ key: key || "none", label: key ? `素材 ${key}` : "未关联素材", material: null, clips: list });
      }
    }
    return result;
  }, [clips, materials]);

  if (clips.length === 0) {
    return <p className="rounded-card border border-dashed border-border p-8 text-center text-sm text-muted">暂无片段，可在精听页拖选句子生成片段</p>;
  }

  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.key} className="flex items-stretch gap-0">
          <button
            type="button"
            onClick={() => group.material && onPlayMaterial?.(group.material)}
            className="w-44 shrink-0 self-center rounded-card border border-primary/40 bg-primary/5 px-3 py-2 text-left text-xs hover:bg-primary/10"
            title={group.material ? "播放素材（需已转写）" : group.label}
          >
            <div className="truncate font-medium text-primary">{group.label}</div>
            <div className="mt-0.5 text-[10px] text-muted">{group.clips.length} 个片段</div>
          </button>
          {/* 连线 */}
          <div className="flex w-8 items-center">
            <div className="h-px w-full bg-border" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 border-l border-border pl-3">
            {group.clips.map((clip) => (
              <button
                key={clip.id}
                type="button"
                onClick={() => onPlay(clip)}
                className="flex items-center gap-2 rounded-btn border border-border bg-surface px-2.5 py-1.5 text-left text-xs hover:border-primary/50 hover:bg-bg"
                title={clip.text_en}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: clip.color || "#5B8DEF" }} />
                <span className="truncate">{clip.name}</span>
                <span className="ml-auto shrink-0 text-[10px] text-muted">
                  {formatTime(clip.start_ms)}-{formatTime(clip.end_ms)}
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
