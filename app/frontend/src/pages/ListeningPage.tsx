import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { CloudDownload, FolderOpen, Headphones, LibraryBig, Plus, Scissors, Search, Upload, Zap } from "lucide-react";
import type { MaterialItem } from "../lib/listening-api";
import { api, SOURCE_LABELS, SOURCE_ORDER } from "../lib/listening-api";
import { db } from "../lib/db";
import { useIsMobile } from "../hooks/useIsMobile";
import MaterialCard from "../components/listening/MaterialCard";
import ImportAudioDialog from "../components/listening/ImportAudioDialog";
import ImportPackageDialog from "../components/listening/ImportPackageDialog";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { toast } from "../components/Toast";

type SortKey = "created" | "title" | "duration";

interface TranscribeState {
  taskId: string;
  percent: number;
  status: string;
}

/** 听力素材库（蓝图 §5.1） */
export default function ListeningPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("created");
  const [importAudioOpen, setImportAudioOpen] = useState(false);
  const [importPackageOpen, setImportPackageOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tasks, setTasks] = useState<Record<string, TranscribeState>>({});
  const [editTarget, setEditTarget] = useState<MaterialItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSource, setEditSource] = useState("other");
  const [editTags, setEditTags] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<MaterialItem | null>(null);

  const dictations = useLiveQuery(() => db.dictationProgress.toArray(), []);

  const refresh = useCallback(async () => {
    try {
      setMaterials(await api.listMaterials());
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 转写进度轮询（运行中任务）
  useEffect(() => {
    const running = Object.entries(tasks).filter(([, state]) => state.status === "running");
    if (running.length === 0) return;
    const timer = window.setInterval(() => {
      void (async () => {
        let finished = false;
        for (const [materialId, state] of running) {
          try {
            const task = await api.transcribeTask(state.taskId);
            setTasks((prev) => ({
              ...prev,
              [materialId]: { taskId: state.taskId, percent: task.progress, status: task.status },
            }));
            if (task.status === "done") {
              finished = true;
              toast("转写完成");
            } else if (task.status === "error") {
              finished = true;
              toast(`转写失败：${task.error}`);
            } else if (task.status === "cancelled") {
              finished = true;
            }
          } catch {
            finished = true;
          }
        }
        if (finished) {
          await refresh();
          setTasks((prev) => {
            const next = { ...prev };
            for (const [id, state] of Object.entries(next)) {
              if (state.status !== "running") delete next[id];
            }
            return next;
          });
        }
      })();
    }, 800);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, refresh]);

  const startTranscribe = useCallback(
    async (materialId: string) => {
      if (tasks[materialId]?.status === "running") return;
      try {
        const { taskId } = await api.startTranscribe(materialId);
        setTasks((prev) => ({ ...prev, [materialId]: { taskId, percent: 0, status: "running" } }));
        toast("已开始转写");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err));
      }
    },
    [tasks]
  );

  const batchTranscribe = useCallback(async () => {
    if (isMobile) {
      toast("去转写为 PC 端功能");
      return;
    }
    const targets = materials.filter((m) => !m.transcript_path);
    if (targets.length === 0) {
      toast("没有待转写的素材");
      return;
    }
    for (const material of targets) {
      // eslint-disable-next-line no-await-in-loop
      await startTranscribe(material.id);
    }
  }, [materials, isMobile, startTranscribe]);

  const filtered = useMemo(() => {
    let list = [...materials];
    if (filterTag !== "all") list = list.filter((m) => m.source_tag === filterTag);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((m) => m.title.toLowerCase().includes(q) || m.tags.some((t) => t.toLowerCase().includes(q)));
    if (sortKey === "title") list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortKey === "duration") list.sort((a, b) => b.duration_ms - a.duration_ms);
    else list.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return list;
  }, [materials, filterTag, query, sortKey]);

  const dictationOf = (materialId: string) => {
    const row = dictations?.find((d) => d.materialId === materialId);
    return row ? { done: row.doneLines.length, total: row.totalLines } : null;
  };

  const onImportAudio = async (file: File, meta: { title?: string; sourceTag?: string; tags?: string[] }) => {
    setBusy(true);
    try {
      await api.importMaterial(file, meta);
      toast("音频已导入");
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const onImportPackage = async (file: File) => {
    setBusy(true);
    try {
      return await api.importPackage(file);
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  const openEdit = (material: MaterialItem) => {
    setEditTarget(material);
    setEditTitle(material.title);
    setEditSource(material.source_tag);
    setEditTags(material.tags.join(","));
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    setBusy(true);
    try {
      await api.patchMaterial(editTarget.id, {
        title: editTitle,
        source_tag: editSource,
        tags: editTags.split(/[,，]/).map((t) => t.trim()).filter(Boolean),
      });
      toast("已保存");
      setEditTarget(null);
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const exportMaterial = async (material: MaterialItem) => {
    if (isMobile) {
      toast("导出素材包为 PC 端功能");
      return;
    }
    try {
      const res = await api.exportPackage([material.id]);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `material-${material.id}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("已导出素材包");
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const removeMaterial = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteMaterial(deleteTarget.id);
      toast("素材已删除");
      setDeleteTarget(null);
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const translateMaterial = async (material: MaterialItem) => {
    try {
      await api.translateMaterial(material.id);
      toast("译文已生成");
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold md:text-2xl">听力</h1>
          <p className="mt-1 text-sm text-muted">素材库 · 精听 · 听写 · 片段库 · 下载</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportAudioOpen(true)}
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <Upload className="h-4 w-4" /> 导入音频
          </button>
          <button
            type="button"
            onClick={() => setImportPackageOpen(true)}
            className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text"
          >
            <FolderOpen className="h-4 w-4" /> 导入素材包
          </button>
          {!isMobile && (
            <>
              <button
                type="button"
                onClick={() => void batchTranscribe()}
                className="flex items-center gap-1.5 rounded-btn border border-primary/40 bg-primary/10 px-3 py-1.5 text-sm text-primary hover:bg-primary/15"
              >
                <Zap className="h-4 w-4" /> 去转写
              </button>
              <Link to="/listening/clips" className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
                <Scissors className="h-4 w-4" /> 片段库
              </Link>
              <Link to="/listening/download" className="flex items-center gap-1.5 rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
                <CloudDownload className="h-4 w-4" /> 下载页
              </Link>
            </>
          )}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-card border border-border bg-surface p-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-btn border border-border bg-bg px-2">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索标题或标签"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none"
          />
        </div>
        <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} className="rounded-btn border border-border bg-bg px-2 py-1.5 text-xs text-text" aria-label="排序">
          <option value="created">按导入时间</option>
          <option value="title">按标题</option>
          <option value="duration">按时长</option>
        </select>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setFilterTag("all")} className={`rounded-full px-3 py-1 text-xs ${filterTag === "all" ? "bg-primary text-primary-fg" : "border border-border bg-surface text-muted"}`}>
          全部
        </button>
        {SOURCE_ORDER.map((tag) => (
          <button key={tag} type="button" onClick={() => setFilterTag(tag)} className={`rounded-full px-3 py-1 text-xs ${filterTag === tag ? "bg-primary text-primary-fg" : "border border-border bg-surface text-muted"}`}>
            {SOURCE_LABELS[tag]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-card border border-border bg-surface p-8 text-center text-sm text-muted">
          <LibraryBig className="mx-auto mb-2 h-6 w-6" />
          加载素材…
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex min-h-[36vh] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border p-8 text-center">
          <Headphones className="h-8 w-8 text-muted" />
          <p className="text-sm text-muted">还没有素材，[导入音频] 或 [导入素材包]</p>
          <button type="button" onClick={() => setImportAudioOpen(true)} className="mt-1 flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg">
            <Plus className="h-4 w-4" /> 导入音频
          </button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((material) => (
            <MaterialCard
              key={material.id}
              material={material}
              dictation={dictationOf(material.id)}
              transcribePercent={tasks[material.id] ? tasks[material.id].percent : null}
              onListen={() => {
                if (!material.transcript_path) {
                  toast("未转写，请先转写（PC 端）");
                  return;
                }
                navigate(`/listening/player/${material.id}`);
              }}
              onDictation={() => {
                if (!material.transcript_path) {
                  toast("未转写，请先转写（PC 端）");
                  return;
                }
                navigate(`/listening/dictation/${material.id}`);
              }}
              onTranscribe={() => void startTranscribe(material.id)}
              onEdit={() => openEdit(material)}
              onExport={() => void exportMaterial(material)}
              onDelete={() => setDeleteTarget(material)}
              onTranslate={() => void translateMaterial(material)}
            />
          ))}
        </div>
      )}

      <ImportAudioDialog open={importAudioOpen} busy={busy} onClose={() => setImportAudioOpen(false)} onImport={onImportAudio} />
      <ImportPackageDialog open={importPackageOpen} busy={busy} onClose={() => setImportPackageOpen(false)} onImport={onImportPackage} />

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="编辑素材"
        footer={
          <>
            <button type="button" onClick={() => setEditTarget(null)} className="rounded-btn border border-border px-3 py-1.5 text-sm text-muted hover:bg-bg hover:text-text">
              取消
            </button>
            <button type="button" onClick={() => void saveEdit()} disabled={busy} className="rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50">
              保存
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block text-sm">
            标题
            <input type="text" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5" />
          </label>
          <label className="block text-sm">
            来源
            <select value={editSource} onChange={(e) => setEditSource(e.target.value)} className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5">
              {SOURCE_ORDER.map((tag) => (
                <option key={tag} value={tag}>{SOURCE_LABELS[tag]}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            标签（逗号分隔）
            <input type="text" value={editTags} onChange={(e) => setEditTags(e.target.value)} className="mt-1 w-full rounded-btn border border-border bg-bg px-3 py-1.5" />
          </label>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除素材"
        message={`将删除《${deleteTarget?.title ?? ""}》的音频、转写文件及其片段，不可恢复。确认删除？`}
        confirmLabel="删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void removeMaterial()}
      />
    </section>
  );
}
