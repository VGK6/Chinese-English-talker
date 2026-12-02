import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { CloudDownload, FolderOpen, Headphones, LibraryBig, Plus, Scissors, Search, Upload, Zap } from "lucide-react";
import type { MaterialItem } from "../lib/listening-api";
import { api, SOURCE_LABELS, SOURCE_ORDER } from "../lib/listening-api";
import { db } from "../lib/db";
import { useTranscribeTasks } from "../lib/transcribe-store";
import { useIsMobile } from "../hooks/useIsMobile";
import MaterialCard from "../components/listening/MaterialCard";
import LocalMaterialCard from "../components/listening/LocalMaterialCard";
import ImportAudioDialog from "../components/listening/ImportAudioDialog";
import ImportPackageDialog from "../components/listening/ImportPackageDialog";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { toast } from "../components/Toast";
import { saveBlob } from "../lib/save-blob";
import { pcHint, pcMissing } from "../lib/api-base";
import { formatBytes, deleteLocalMaterial, setLocalTranscript } from "../lib/materials-local";
import { parseSubtitleFile } from "../lib/srt";

type SortKey = "created" | "title" | "duration";
type SourceTab = "pc" | "local";

/** 听力素材库（蓝图 §5.1；S6.5：手机端增加「本地素材」分区与下载页入口） */
export default function ListeningPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [sortKey, setSortKey] = useState<SortKey>("created");
  const [sourceTab, setSourceTab] = useState<SourceTab>("pc");
  const [importAudioOpen, setImportAudioOpen] = useState(false);
  const [importPackageOpen, setImportPackageOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const { tasks, version, start } = useTranscribeTasks();
  const [editTarget, setEditTarget] = useState<MaterialItem | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSource, setEditSource] = useState("other");
  const [editTags, setEditTags] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<MaterialItem | null>(null);
  const [deleteLocalTarget, setDeleteLocalTarget] = useState<string | null>(null);

  const dictations = useLiveQuery(() => db.dictationProgress.toArray(), []);
  const localMaterials = useLiveQuery(() => db.materialsLocal.toArray(), []);

  const refresh = useCallback(async () => {
    try {
      setMaterials(await api.listMaterials());
    } catch (err) {
      toast(pcMissing() ? pcHint() : err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // FIX-04：全局任务完成/失败后自动刷新素材列表（切页/刷新后进度仍可见）
  useEffect(() => {
    if (version > 0) void refresh();
  }, [version, refresh]);

  // S6.5：手机端默认展示「本地素材」而不是空空的 PC 素材（未连接 PC 时）
  useEffect(() => {
    if (isMobile && localMaterials && localMaterials.length > 0 && materials.length === 0) {
      setSourceTab("local");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, localMaterials?.length]);

  const startTranscribe = useCallback(
    async (materialId: string) => {
      try {
        await start(materialId);
        toast("已开始转写");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err));
      }
    },
    [start]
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

  const localFiltered = useMemo(() => {
    const list = [...(localMaterials ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const q = query.trim().toLowerCase();
    return q ? list.filter((m) => m.title.toLowerCase().includes(q) || m.source.toLowerCase().includes(q)) : list;
  }, [localMaterials, query]);

  const dictationOf = (materialId: string) => {
    const row = dictations?.find((d) => d.materialId === materialId);
    return row ? { done: row.doneLines.length, total: row.totalLines } : null;
  };

  const localUsageBytes = (localMaterials ?? []).reduce((sum, row) => sum + (row.sizeBytes || 0), 0);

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

  /** S6.5（FIX-M5 · E1）：手机端也可导出素材包（原生 Filesystem + 系统分享面板） */
  const exportMaterial = async (material: MaterialItem) => {
    if (pcMissing()) {
      toast(pcHint());
      return;
    }
    try {
      const res = await api.exportPackage([material.id]);
      const blob = await res.blob();
      const saved = await saveBlob(blob, `material-${material.id}.zip`);
      // S5（蓝图 §4.5 风险）：素材包体积大时提示可拆分/传输较慢
      const mb = blob.size / (1024 * 1024);
      if (mb >= 50) {
        toast(`已导出素材包（${mb.toFixed(0)}MB，体积较大：传输可能较慢，可只导出所需素材）`);
      } else if (saved.native) {
        toast("素材包已保存（可在系统分享面板选择保存位置）");
      } else {
        toast("已导出素材包");
      }
    } catch (err) {
      toast(pcMissing() ? pcHint() : err instanceof Error ? err.message : String(err));
    }
  };

  const removeMaterial = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteMaterial(deleteTarget.id);
      // T1.5-9d：同步清除本机听写进度（避免同 id 重导入继承旧进度）
      await db.dictationProgress.delete(deleteTarget.id);
      toast("素材已删除");
      setDeleteTarget(null);
      await refresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  const removeLocalMaterial = async () => {
    if (!deleteLocalTarget) return;
    try {
      await deleteLocalMaterial(deleteLocalTarget);
      toast("本地素材已删除");
      setDeleteLocalTarget(null);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  /** S6.5（Q1 方案 A）：本地素材导入字幕（.srt/.json）→ 逐句精听/听写可用 */
  const importLocalSubtitle = async (materialId: string, file: File): Promise<number> => {
    const parsed = parseSubtitleFile(await file.text(), file.name);
    await setLocalTranscript(materialId, parsed);
    return parsed.lines.length;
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
            </>
          )}
          {/* S6.5：手机端显示下载页入口（直连公网下载到手机本地） */}
          <Link
            to="/listening/download"
            className="flex items-center gap-1.5 rounded-btn border border-primary/40 bg-primary/10 px-3 py-1.5 text-sm text-primary hover:bg-primary/15"
          >
            <CloudDownload className="h-4 w-4" /> {isMobile ? "下载素材" : "下载页"}
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 rounded-card border border-border bg-surface p-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-btn border border-border bg-bg px-2">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isMobile && sourceTab === "local" ? "搜索本地素材标题或来源" : "搜索标题或标签"}
            className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none"
          />
        </div>
        {(!isMobile || sourceTab === "pc") && (
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} className="rounded-btn border border-border bg-bg px-2 py-1.5 text-xs text-text" aria-label="排序">
            <option value="created">按导入时间</option>
            <option value="title">按标题</option>
            <option value="duration">按时长</option>
          </select>
        )}
      </div>

      {/* S6.5：手机端「PC 素材 / 本地素材」分区（PC 端不显示，行为与 S2 一致） */}
      {isMobile && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-btn border border-border bg-surface p-0.5">
            <button
              type="button"
              onClick={() => setSourceTab("pc")}
              className={`rounded-btn px-3 py-1 text-xs ${sourceTab === "pc" ? "bg-primary text-primary-fg" : "text-muted"}`}
            >
              PC 素材
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("local")}
              className={`rounded-btn px-3 py-1 text-xs ${sourceTab === "local" ? "bg-primary text-primary-fg" : "text-muted"}`}
            >
              本地素材{(localMaterials?.length ?? 0) > 0 ? ` ${localMaterials?.length}` : ""}
            </button>
          </div>
          {sourceTab === "local" && (
            <span className="text-[11px] text-muted">
              {formatBytes(localUsageBytes)} 已用 · 离线精听/听写
            </span>
          )}
        </div>
      )}

      {isMobile && sourceTab === "local" ? (
        !localMaterials ? (
          <div className="rounded-card border border-border bg-surface p-8 text-center text-sm text-muted">加载本地素材…</div>
        ) : localFiltered.length === 0 ? (
          <div className="flex min-h-[36vh] flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border p-8 text-center">
            <Headphones className="h-8 w-8 text-muted" />
            <p className="text-sm text-muted">
              {query.trim() ? "没有匹配的本地素材" : "还没有本地素材：去下载页搜索并下载（不连 PC 也能用）"}
            </p>
            <Link to="/listening/download" className="mt-1 flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg">
              <CloudDownload className="h-4 w-4" /> 去下载素材
            </Link>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {localFiltered.map((material) => (
              <LocalMaterialCard
                key={material.id}
                material={material}
                dictation={dictationOf(material.id)}
                onListen={() => navigate(`/listening/player/${material.id}`)}
                onDictation={() => navigate(`/listening/dictation/${material.id}`)}
                onDelete={() => setDeleteLocalTarget(material.id)}
                onImportSubtitle={(file) => importLocalSubtitle(material.id, file)}
              />
            ))}
          </div>
        )
      ) : (
        <>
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
              {isMobile ? (
                <Link to="/listening/download" className="mt-1 flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg">
                  <CloudDownload className="h-4 w-4" /> 去下载素材（手机直连）
                </Link>
              ) : (
                <button type="button" onClick={() => setImportAudioOpen(true)} className="mt-1 flex items-center gap-1 rounded-btn bg-primary px-3 py-1.5 text-sm text-primary-fg">
                  <Plus className="h-4 w-4" /> 导入音频
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((material) => (
                <MaterialCard
                  key={material.id}
                  material={material}
                  isMobile={isMobile}
                  dictation={dictationOf(material.id)}
                  transcribePercent={tasks[material.id]?.status === "running" ? tasks[material.id].progress : null}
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
        </>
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

      <ConfirmDialog
        open={Boolean(deleteLocalTarget)}
        title="删除本地素材"
        message="将删除手机本地的音频文件与听写进度，不可恢复。确认删除？"
        confirmLabel="删除"
        onCancel={() => setDeleteLocalTarget(null)}
        onConfirm={() => void removeLocalMaterial()}
      />
    </section>
  );
}
