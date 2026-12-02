/** S6.5（FIX-M6 · E2'）：手机端「下载素材」面板（直连公网 → 存手机本地 → 本地素材库）。
 *
 * 全程不依赖 PC：搜索走 Internet Archive 公开 API，下载直接写手机存储并登记元数据。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Download, ExternalLink, Loader2, Search, X } from "lucide-react";
import { downloadRemoteMaterial, type DownloadProgressInfo } from "../../lib/download-remote";
import { formatBytes, localMaterialsUsage, storageFreeBytes } from "../../lib/materials-local";
import { REMOTE_SOURCE_HINT, searchRemoteAudio, type RemoteMaterialItem } from "../../lib/search-remote";
import { toast } from "../Toast";

interface DownloadState {
  key: string;
  title: string;
  info: DownloadProgressInfo;
}

export default function LocalSearchPanel() {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<RemoteMaterialItem[]>([]);
  const [error, setError] = useState("");
  const [usage, setUsage] = useState<{ count: number; bytes: number } | null>(null);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const [downloading, setDownloading] = useState<DownloadState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refreshUsage = useCallback(async () => {
    const [stat, free] = await Promise.all([localMaterialsUsage(), storageFreeBytes()]);
    setUsage(stat);
    setFreeBytes(free);
  }, []);

  useEffect(() => {
    void refreshUsage();
  }, [refreshUsage]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const search = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError("");
    setSearched(true);
    try {
      const list = await searchRemoteAudio(q);
      setResults(list);
      if (list.length === 0) setError("没有找到可下载的音频，换个关键词试试（如 BBC 6 minute / VOA news / TED）");
    } catch (err) {
      setResults([]);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  };

  const startDownload = async (item: RemoteMaterialItem) => {
    if (downloading) {
      toast("已有下载进行中，请稍候");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setDownloading({ key: item.key, title: item.title, info: { received: 0, total: 0, ratio: null } });
    try {
      const row = await downloadRemoteMaterial({
        item,
        signal: controller.signal,
        onProgress: (info) => setDownloading((prev) => (prev && prev.key === item.key ? { ...prev, info } : prev)),
      });
      toast(`已保存到本地素材库（${formatBytes(row.sizeBytes)}）：去「本地素材」即可精听`);
      await refreshUsage();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      toast(message === "已取消下载" ? "已取消下载" : message);
    } finally {
      abortRef.current = null;
      setDownloading(null);
    }
  };

  const cancelDownload = () => {
    abortRef.current?.abort();
  };

  const percent = downloading?.info.ratio !== null && downloading?.info.ratio !== undefined ? Math.round(downloading.info.ratio * 100) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-card border border-border bg-surface p-4">
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void search();
            }}
            placeholder="搜索英文音频（如：BBC 6 minute / VOA news / TED）"
            className="min-w-0 flex-1 rounded-btn border border-border bg-bg px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => void search()}
            disabled={searching || !online}
            className="flex items-center gap-1 rounded-btn bg-primary px-3 py-2 text-sm text-primary-fg hover:opacity-90 disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {searching ? "搜索中…" : "搜索"}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-muted">{REMOTE_SOURCE_HINT}</p>
        {!online && <p className="mt-1 text-xs text-danger">手机未联网：请连接 Wi-Fi 或移动数据后重试</p>}
        <p className="mt-1 text-[11px] text-muted">
          本地素材：{usage ? `${usage.count} 个 · ${formatBytes(usage.bytes)}` : "统计中…"}
          {freeBytes !== null ? ` · 可用空间 ${formatBytes(freeBytes)}` : ""}
        </p>
      </div>

      {downloading && (
        <div className="rounded-card border border-primary/40 bg-primary/5 p-4">
          <div className="flex items-center gap-2 text-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span className="min-w-0 flex-1 truncate">{downloading.title}</span>
            <button type="button" onClick={cancelDownload} className="flex items-center gap-1 rounded-btn border border-border px-2 py-1 text-xs text-muted">
              <X className="h-3.5 w-3.5" /> 取消
            </button>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-border">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: percent === null ? "15%" : `${Math.max(2, percent)}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-muted">
            {formatBytes(downloading.info.received)}
            {downloading.info.total > 0 ? ` / ${formatBytes(downloading.info.total)}` : ""}
            {percent !== null ? `（${percent}%）` : "（大小未知）"}
          </p>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-card border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
        </div>
      )}

      {results.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
          {results.map((item) => (
            <li key={item.key} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{item.title}</div>
                <div className="truncate text-[11px] text-muted">
                  {item.sourceLabel}
                  {item.downloads > 0 ? ` · ${item.downloads} 次下载` : ""}
                  {item.description ? ` · ${item.description}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void startDownload(item)}
                disabled={Boolean(downloading)}
                className="flex shrink-0 items-center gap-1 rounded-btn bg-primary px-2.5 py-1 text-xs text-primary-fg hover:opacity-90 disabled:opacity-40"
              >
                <Download className="h-3.5 w-3.5" /> 下载
              </button>
              <a
                href={item.pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex shrink-0 items-center gap-1 rounded-btn border border-border px-2 py-1 text-xs text-muted hover:bg-bg hover:text-text"
                aria-label="用浏览器打开"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </li>
          ))}
        </ul>
      )}

      {searched && !searching && results.length === 0 && !error && (
        <p className="text-center text-xs text-muted">没有结果</p>
      )}
    </div>
  );
}
