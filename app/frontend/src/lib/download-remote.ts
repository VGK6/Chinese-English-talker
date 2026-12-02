/** S6.5（FIX-M6 · E2'）：手机端直连下载（fetch 流式进度 → 本地素材库）。
 *
 * - 无需 PC 后端：直接从公网拉取音频，写手机本地（Filesystem）并由 `materials-local` 记账；
 * - CORS 失败/不支持流式读取时，原生端回退 `CapacitorHttp`（原生请求不受 CORS 限制）；
 * - 下载前校验剩余空间；失败清理不落残留（先写文件成功后才写元数据）。
 */
import type { LocalMaterialRow } from "./db";
import { isNativeApp } from "./native";
import { formatBytes, newLocalId, saveLocalMaterial, storageFreeBytes, writeLocalAudio } from "./materials-local";
import { resolveArchiveAudio, type RemoteMaterialItem } from "./search-remote";

/** 预留安全余量（避免把手机存储写满） */
const SAFE_MARGIN_BYTES = 20 * 1024 * 1024;

export interface DownloadProgressInfo {
  received: number;
  total: number;
  /** 0~1（total 未知时为 null） */
  ratio: number | null;
}

export interface DownloadRemoteOptions {
  item: RemoteMaterialItem;
  onProgress?: (info: DownloadProgressInfo) => void;
  signal?: AbortSignal;
}

function report(onProgress: DownloadRemoteOptions["onProgress"], received: number, total: number): void {
  onProgress?.({
    received,
    total: total > 0 ? total : received,
    ratio: total > 0 ? Math.min(1, received / total) : null,
  });
}

async function ensureSpace(needBytes: number): Promise<void> {
  if (!needBytes || needBytes <= 0) return;
  const free = await storageFreeBytes();
  if (free === null) return;
  if (needBytes + SAFE_MARGIN_BYTES > free) {
    throw new Error(`存储空间不足：需要 ${formatBytes(needBytes)}，可用 ${formatBytes(free)}`);
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType || "audio/mpeg" });
}

/** 原生兜底：CapacitorHttp（无 CORS 限制；无流式进度） */
async function nativeFetchBlob(url: string, mimeType: string): Promise<Blob> {
  const { CapacitorHttp } = await import("@capacitor/core");
  const response = await CapacitorHttp.get({ url, responseType: "blob" });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`下载失败（HTTP ${response.status}）`);
  }
  const data = response.data;
  if (typeof data !== "string") throw new Error("下载失败：响应格式异常");
  return base64ToBlob(data, mimeType);
}

async function fetchAudioBlob(
  url: string,
  mimeType: string,
  onProgress: DownloadRemoteOptions["onProgress"],
  signal?: AbortSignal
): Promise<Blob> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`下载失败（HTTP ${res.status}）`);
    const contentType = res.headers.get("content-type") || mimeType;
    const total = Number(res.headers.get("content-length") || 0);
    const body = res.body;
    if (!body || typeof body.getReader !== "function") {
      const blob = await res.blob();
      report(onProgress, blob.size, blob.size || total);
      return new Blob([blob], { type: contentType || mimeType });
    }
    const reader = body.getReader();
    const chunks: BlobPart[] = [];
    let received = 0;
    for (;;) {
      // eslint-disable-next-line no-await-in-loop
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        report(onProgress, received, total);
      }
    }
    if (received === 0) throw new Error("下载失败：未收到音频数据");
    return new Blob(chunks, { type: contentType || mimeType });
  } catch (err) {
    if (signal?.aborted) throw new Error("已取消下载");
    if (!isNativeApp()) {
      throw new Error(
        `下载失败：${err instanceof Error ? err.message : String(err)}（该站点可能不允许手机直连，可改用「连 PC 下载」）`
      );
    }
    const blob = await nativeFetchBlob(url, mimeType);
    report(onProgress, blob.size, blob.size);
    return blob;
  }
}

/** 读取音频时长（毫秒；失败 0） */
function probeDurationMs(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    let url = "";
    try {
      url = URL.createObjectURL(blob);
    } catch {
      resolve(0);
      return;
    }
    const audio = new Audio();
    let settled = false;
    const finish = (value: number) => {
      if (settled) return;
      settled = true;
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(value);
    };
    audio.addEventListener("loadedmetadata", () => {
      const duration = Number(audio.duration);
      finish(Number.isFinite(duration) ? Math.round(duration * 1000) : 0);
    });
    audio.addEventListener("error", () => finish(0));
    audio.preload = "metadata";
    audio.src = url;
    window.setTimeout(() => finish(0), 8000);
  });
}

function extensionOf(name: string): string {
  const match = String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = match?.[1] ?? "mp3";
  return ["mp3", "m4a", "ogg", "oga", "opus", "wav", "flac"].includes(ext) ? ext : "mp3";
}

/** 直连下载一首音频并写入本地素材库；返回入库行 */
export async function downloadRemoteMaterial(options: DownloadRemoteOptions): Promise<LocalMaterialRow> {
  const { item, onProgress, signal } = options;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("手机未联网：请连接 Wi-Fi 或移动数据后重试");
  }
  const audio = await resolveArchiveAudio(item.key);
  if (!audio) throw new Error("该条目没有可直接下载的音频文件（可「用浏览器打开」查看）");
  await ensureSpace(audio.size);
  report(onProgress, 0, audio.size);
  const blob = await fetchAudioBlob(audio.url, audio.mimeType, onProgress, signal);
  const durationMs = audio.durationS > 0 ? Math.round(audio.durationS * 1000) : await probeDurationMs(blob);

  const id = newLocalId();
  const written = await writeLocalAudio(id, extensionOf(audio.name), blob);
  const row: LocalMaterialRow = {
    id,
    title: item.title,
    source: item.sourceLabel || "archive.org",
    sourceTag: "other",
    sourceUrl: audio.url,
    durationMs,
    sizeBytes: blob.size,
    mimeType: blob.type || audio.mimeType,
    audioPath: written.audioPath,
    audioBlob: written.audioBlob,
    createdAt: new Date().toISOString(),
  };
  await saveLocalMaterial(row);
  return row;
}
