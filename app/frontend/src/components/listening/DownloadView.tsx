import { useCallback, useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Loader2, Pause, Play, RotateCcw, Search, X } from "lucide-react";
import { api, type DownloadTaskItem, type SearchResultItem } from "../../lib/listening-api";
import { toast } from "../Toast";

const PROVIDER_OPTIONS = [
  { id: "cet", label: "CET通（四六级真题）" },
  { id: "internet_archive", label: "Internet Archive" },
  { id: "duckduckgo", label: "DuckDuckGo（网页）" },
];

const STATUS_LABELS: Record<string, string> = {
  pending: "等待中",
  downloading: "下载中",
  paused: "已暂停",
  done: "已完成",
  error: "失败",
  cancelled: "已取消",
};

/** 下载页（蓝图 §5.5）：多源搜索 + 下载队列（轮询进度） */
export default function DownloadView() {
  const [query, setQuery] = useState("");
  const [providers, setProviders] = useState<string[]>(["cet", "internet_archive"]);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [tasks, setTasks] = useState<DownloadTaskItem[]>([]);
  const timerRef = useRef<number | undefined>(undefined);

  const refreshTasks = useCallback(async () => {
    try {
      setTasks(await api.listDownloads());
    } catch {
      /* noop */
    }
  }, []);

  useEffect(() => {
    void refreshTasks();
    timerRef.current = window.setInterval(() => void refreshTasks(), 800);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [refreshTasks]);

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setErrors([]);
    try {
      const res = await api.search(q, providers);
      setResults(res.results);
      setErrors(res.errors);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const download = async (item: SearchResultItem) => {
    if (!item.audio_url) {
      window.open(item.page_url, "_blank", "noopener");
      return;
    }
    try {
      await api.submitDownload(item.audio_url, item.title);
      toast("已加入下载队列（完成后自动加入素材库）");
      void refreshTasks();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-card border border-border bg-surface p-4">
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void search();
            }}
            placeholder="搜索英文音频（如：六级听力 2024、BBC news、podcast）"
            className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => void search()}
            disabled={searching}
            className="flex items-center gap-1 rounded-btn bg-primary px-3 py-2 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {searching ? "搜索中…" : "搜索"}
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {PROVIDER_OPTIONS.map((option) => (
            <label key={option.id} className="flex items-center gap-1 text-xs text-muted">
              <input
                type="checkbox"
                checked={providers.includes(option.id)}
                onChange={(e) =>
                  setProviders((prev) =>
                    e.target.checked ? [...prev, option.id] : prev.filter((p) => p !== option.id)
                  )
                }
              />
              {option.label}
            </label>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted">合规提示：仅下载公开合法音频；失败会给出原始网页链接。保存到 app/backend/library/downloads，完成后自动加入素材库。</p>
        {errors.length > 0 && <p className="mt-1 text-xs text-danger">部分搜索源失败：{errors.join("；")}</p>}
      </div>

      {results.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
          {results.map((item, index) => (
            <li key={`${item.audio_url}-${index}`} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{item.title}</div>
                <div className="text-[11px] text-muted">
                  {item.source} · {item.format || "未知格式"}
                  {item.duration_s > 0 ? ` · ${Math.round(item.duration_s)}s` : ""}
                  {item.size > 0 ? ` · ${(item.size / 1024 / 1024).toFixed(1)}MB` : ""}
                </div>
              </div>
              {item.is_direct && item.audio_url ? (
                <button
                  type="button"
                  onClick={() => void download(item)}
                  className="flex shrink-0 items-center gap-1 rounded-btn bg-primary px-2.5 py-1 text-xs text-primary-fg hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" /> 下载
                </button>
              ) : (
                <a
                  href={item.page_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex shrink-0 items-center gap-1 rounded-btn border border-border px-2.5 py-1 text-xs text-muted hover:bg-bg hover:text-text"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> 打开网页
                </a>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-card border border-border bg-surface p-4">
        <h2 className="text-sm font-medium">下载队列</h2>
        {tasks.length === 0 ? (
          <p className="mt-2 text-xs text-muted">暂无下载任务</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {tasks.map((task) => (
              <li key={task.id} className="rounded-btn border border-border px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-xs">{task.title}</span>
                  <span className="shrink-0 text-[11px] text-muted">{STATUS_LABELS[task.status] ?? task.status}</span>
                  {task.status === "downloading" && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}
                  <button
                    type="button"
                    onClick={() => void api.downloadAction(task.id, task.status === "paused" ? "resume" : "pause").then(() => refreshTasks())}
                    disabled={task.status !== "downloading" && task.status !== "paused"}
                    className="rounded-btn p-1 text-muted hover:text-text disabled:opacity-40"
                    aria-label={task.status === "paused" ? "继续" : "暂停"}
                  >
                    {task.status === "paused" ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void api.downloadAction(task.id, "cancel").then(() => refreshTasks())}
                    disabled={task.status === "done" || task.status === "cancelled"}
                    className="rounded-btn p-1 text-muted hover:text-danger disabled:opacity-40"
                    aria-label="取消"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                  {(task.status === "error" || task.status === "cancelled") && (
                    <button
                      type="button"
                      onClick={() => void api.downloadAction(task.id, "retry").then(() => refreshTasks())}
                      className="rounded-btn p-1 text-muted hover:text-text"
                      aria-label="重试"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="mt-1.5 h-1 rounded-full bg-border">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(task.progress * 100)}%` }} />
                </div>
                {task.status === "done" && task.material_id && (
                  <div className="mt-1 text-[11px] text-success">已加入素材库：{task.material_id}</div>
                )}
                {task.error && <div className="mt-1 text-[11px] text-danger">{task.error}</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
