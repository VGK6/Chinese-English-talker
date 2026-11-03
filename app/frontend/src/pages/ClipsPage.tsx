import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, GitBranch, LayoutGrid, Play, Trash2 } from "lucide-react";
import type { ClipItem, MaterialItem } from "../lib/listening-api";
import { api } from "../lib/listening-api";
import { useIsMobile } from "../hooks/useIsMobile";
import { usePlayer } from "../hooks/usePlayer";
import { formatTime } from "../lib/transcript";
import MindMapView from "../components/listening/MindMapView";
import ConfirmDialog from "../components/ConfirmDialog";
import { toast } from "../components/Toast";

/** 片段库 + 简化思维导图（蓝图 §5.4，S2 简化版） */
export default function ClipsPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const player = usePlayer();
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [view, setView] = useState<"cards" | "mind">("cards");
  const [loading, setLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<ClipItem | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [clipRows, materialRows] = await Promise.all([api.listClips(), api.listMaterials()]);
      setClips(clipRows);
      setMaterials(materialRows);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const materialTitle = useMemo(() => {
    const map = new Map(materials.map((m) => [m.id, m.title]));
    return (materialId: string | null) => (materialId ? map.get(materialId) ?? "未知素材" : "未关联素材");
  }, [materials]);

  const playClip = (clip: ClipItem) => {
    player.playTrack({ kind: "clip", id: clip.id, title: clip.name, url: api.clipAudioUrl(clip.id) }, null);
  };

  const playMaterial = (material: MaterialItem) => {
    if (!material.transcript_path) {
      toast("素材未转写，请先到精听页转写");
      return;
    }
    navigate(`/listening/player/${material.id}`);
  };

  const removeClip = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteClip(deleteTarget.id);
      toast("片段已删除");
      setDeleteTarget(null);
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  if (isMobile) {
    return (
      <section className="flex min-h-[40vh] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border p-8 text-center">
        <p className="text-sm text-muted">片段库与思维导图为 PC 端功能</p>
        <Link to="/listening" className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted">返回素材库</Link>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/listening" aria-label="返回素材库" className="rounded-btn p-1.5 text-muted hover:bg-bg hover:text-text">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <h1 className="text-xl font-semibold md:text-2xl">片段库</h1>
        </div>
        <div className="flex gap-1 rounded-btn border border-border bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setView("cards")}
            className={`flex items-center gap-1 rounded-btn px-3 py-1 text-xs ${view === "cards" ? "bg-primary text-primary-fg" : "text-muted"}`}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> 卡片
          </button>
          <button
            type="button"
            onClick={() => setView("mind")}
            className={`flex items-center gap-1 rounded-btn px-3 py-1 text-xs ${view === "mind" ? "bg-primary text-primary-fg" : "text-muted"}`}
          >
            <GitBranch className="h-3.5 w-3.5" /> 导图
          </button>
        </div>
      </header>

      {loading ? (
        <div className="rounded-card border border-border bg-surface p-8 text-center text-sm text-muted">加载片段…</div>
      ) : clips.length === 0 ? (
        <div className="flex min-h-[35vh] flex-col items-center justify-center gap-3 rounded-card border border-dashed border-border p-8 text-center">
          <p className="text-sm text-muted">暂无片段：在精听页拖选句子 →【保存片段】，或点每句行尾的「＋ 片段」</p>
          <button
            type="button"
            onClick={() => {
              const first = materials.find((m) => m.transcript_path);
              if (first) navigate(`/listening/player/${first.id}`);
              else navigate("/listening");
            }}
            className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90"
          >
            去精听添加
          </button>
        </div>
      ) : view === "cards" ? (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {clips.map((clip) => (
            <li key={clip.id} className="rounded-card border border-border bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-medium">{clip.name}</h3>
                  <div className="mt-0.5 text-[11px] text-muted">
                    {materialTitle(clip.material_id)} · {formatTime(clip.start_ms)}-{formatTime(clip.end_ms)}
                  </div>
                </div>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: clip.color || "#5B8DEF" }} />
              </div>
              {clip.text_en && <p className="mt-2 line-clamp-2 text-xs text-muted">{clip.text_en}</p>}
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => playClip(clip)} className="flex items-center gap-1 rounded-btn bg-primary px-2.5 py-1 text-xs text-primary-fg">
                  <Play className="h-3.5 w-3.5" /> 播放
                </button>
                <button type="button" onClick={() => setDeleteTarget(clip)} className="flex items-center gap-1 rounded-btn border border-danger/40 px-2.5 py-1 text-xs text-danger hover:bg-danger/10">
                  <Trash2 className="h-3.5 w-3.5" /> 删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-card border border-border bg-surface p-4">
          <p className="mb-3 text-[11px] text-muted">简化导图：节点=片段，连线指向来源素材；点击节点播放（拖拽/连线编辑为后续版本）。</p>
          <MindMapView clips={clips} materials={materials} onPlay={playClip} onPlayMaterial={playMaterial} />
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除片段"
        message={`将删除片段《${deleteTarget?.name ?? ""}》及其音频文件，不可恢复。确认删除？`}
        confirmLabel="删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void removeClip()}
      />
    </section>
  );
}
