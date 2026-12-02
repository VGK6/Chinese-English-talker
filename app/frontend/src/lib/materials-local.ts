/** S6.5（FIX-M7 · E3'）：手机本地素材库。
 *
 * 数据分层（蓝图 §5.6）：
 * - 元数据 → IndexedDB `materialsLocal`（Dexie v4 新表）；
 * - 音频文件 → 原生 App 写 `Documents/Materials/<id>.<ext>`（Filesystem），Web/PWA 存 Blob（IDB）。
 *
 * 设计要点：
 * - 与 PC 素材 id 空间隔离（`local-` 前缀），`isLocalId()` 分流；
 * - 本地素材不进入 S5 导出文件；删除素材时同步清理音频文件与听写进度；
 * - 播放 URL：原生 `Filesystem.getUri` → `Capacitor.convertFileSrc`；Web 用 `URL.createObjectURL(blob)`。
 */
import { Capacitor } from "@capacitor/core";
import { blobToBase64 } from "./save-blob";
import { db, type LocalMaterialRow } from "./db";
import { isNativeApp } from "./native";

export const LOCAL_ID_PREFIX = "local-";
/** 原生端音频目录（Documents 下） */
export const LOCAL_AUDIO_DIR = "Materials";

export function isLocalId(id: string): boolean {
  return String(id || "").startsWith(LOCAL_ID_PREFIX);
}

export function newLocalId(): string {
  return `${LOCAL_ID_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function formatBytes(bytes: number): string {
  const value = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(2)}GB`;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)}MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)}KB`;
  return `${Math.round(value)}B`;
}

export async function listLocalMaterials(): Promise<LocalMaterialRow[]> {
  const rows = await db.materialsLocal.toArray();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getLocalMaterial(id: string): Promise<LocalMaterialRow | null> {
  if (!isLocalId(id)) return null;
  return (await db.materialsLocal.get(id)) ?? null;
}

export async function saveLocalMaterial(row: LocalMaterialRow): Promise<void> {
  await db.materialsLocal.put(row);
}

/** 本地素材字幕（导入/清空） */
export async function setLocalTranscript(id: string, transcript: LocalMaterialRow["transcript"]): Promise<void> {
  const row = await getLocalMaterial(id);
  if (!row) return;
  await db.materialsLocal.put({ ...row, transcript });
}

export async function deleteLocalMaterial(id: string): Promise<void> {
  const row = await getLocalMaterial(id);
  if (row?.audioPath && isNativeApp()) {
    try {
      const { Filesystem, Directory } = await import("@capacitor/filesystem");
      await Filesystem.deleteFile({ path: row.audioPath, directory: Directory.Documents });
    } catch {
      /* 文件已不存在/无权限：忽略，元数据照删 */
    }
  }
  await db.materialsLocal.delete(id);
  // 听写进度随素材删除（与 PC 素材删除语义一致，T1.5-9d）
  await db.dictationProgress.delete(id);
}

export interface WrittenAudio {
  audioPath?: string;
  audioBlob?: Blob;
}

/** 保存音频：原生写 Filesystem（返回相对路径），Web 存 Blob */
export async function writeLocalAudio(id: string, extension: string, blob: Blob): Promise<WrittenAudio> {
  if (!isNativeApp()) return { audioBlob: blob };
  const { Filesystem, Directory } = await import("@capacitor/filesystem");
  const ext = String(extension || "mp3").replace(/[^a-z0-9]/gi, "").toLowerCase() || "mp3";
  const path = `${LOCAL_AUDIO_DIR}/${id}.${ext}`;
  const data = await blobToBase64(blob);
  await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true });
  return { audioPath: path };
}

/** 本地素材可播放 URL（原生 convertFileSrc / Web blob URL；失败返回空串） */
export async function localAudioUrl(row: LocalMaterialRow): Promise<string> {
  if (row.audioBlob) {
    try {
      return URL.createObjectURL(row.audioBlob);
    } catch {
      return "";
    }
  }
  if (!row.audioPath) return "";
  if (!isNativeApp()) return "";
  try {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { uri } = await Filesystem.getUri({ path: row.audioPath, directory: Directory.Documents });
    return Capacitor.convertFileSrc(uri);
  } catch {
    return "";
  }
}

/** 本地素材占用（字节数，按元数据统计） */
export async function localMaterialsUsage(): Promise<{ count: number; bytes: number }> {
  const rows = await db.materialsLocal.toArray();
  return { count: rows.length, bytes: rows.reduce((sum, row) => sum + (row.sizeBytes || 0), 0) };
}

/** 剩余可用空间（浏览器/WebView 提供 StorageManager 时） */
export async function storageFreeBytes(): Promise<number | null> {
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (!estimate?.quota) return null;
    return Math.max(0, estimate.quota - (estimate.usage ?? 0));
  } catch {
    return null;
  }
}
