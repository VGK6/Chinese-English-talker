/** S2 听力模块 API 客户端（相对路径 /api，走 Vite 代理；S6.5 音频 URL 绝对化；S6.6 lan 令牌） */
import type { Transcript } from "@contracts";
import { apiUrl, withToken } from "./api-base";

export interface MaterialItem {
  id: string;
  title: string;
  source_tag: string;
  tags: string[];
  duration_ms: number;
  audio_path: string;
  transcript_path: string | null;
  translated: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClipItem {
  id: string;
  material_id: string | null;
  name: string;
  tags: string[];
  color: string;
  start_ms: number;
  end_ms: number;
  text_en: string;
  text_zh: string;
  audio_path: string;
  created_at: string;
}

export interface SearchResultItem {
  title: string;
  source: string;
  page_url: string;
  audio_url: string;
  description: string;
  format: string;
  duration_s: number;
  size: number;
  is_direct: boolean;
  category: string;
}

export interface DownloadTaskItem {
  id: string;
  title: string;
  url: string;
  save_path: string;
  status: string;
  progress: number;
  downloaded: number;
  total: number;
  error: string;
  material_id: string | null;
}

export interface TranscribeTaskItem {
  taskId: string;
  status: string;
  progress: number;
  error: string;
  material_id: string;
}

async function request<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, init);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      /* noop */
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  listMaterials: () => request<MaterialItem[]>("/api/materials"),
  importMaterial: (file: File, meta: { title?: string; sourceTag?: string; tags?: string[] }) => {
    const form = new FormData();
    form.append("file", file);
    if (meta.title) form.append("title", meta.title);
    form.append("source_tag", meta.sourceTag ?? "other");
    form.append("tags", (meta.tags ?? []).join(","));
    return request<MaterialItem>("/api/materials", { method: "POST", body: form });
  },
  importPackage: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ imported: string[]; skipped: string[]; errors: string[]; total: number }>(
      "/api/materials/import-package",
      { method: "POST", body: form }
    );
  },
  exportPackage: (ids?: string[]) => {
    const q = ids && ids.length ? `?ids=${encodeURIComponent(ids.join(","))}` : "";
    return fetch(`/api/materials/export${q}`);
  },
  patchMaterial: (id: string, patch: { title?: string; source_tag?: string; tags?: string[] }) =>
    request<MaterialItem>(`/api/materials/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),
  deleteMaterial: (id: string) => request<{ ok: boolean }>(`/api/materials/${id}`, { method: "DELETE" }),
  /** S6.5（FIX-M1）：`<audio src>` 不走 fetch 重写，必须用绝对 URL（原生 App 下相对路径指向 WebView 本地源 → 404）
   *  S6.6：lan 模式追加 `?token=`（`<audio>` 无法带自定义请求头） */
  materialAudioUrl: (id: string) => withToken(apiUrl(`/api/materials/${encodeURIComponent(id)}/audio`)),
  getTranscript: (id: string) => request<Transcript>(`/api/materials/${id}/transcript`),
  startTranscribe: (materialId: string, model?: string) =>
    request<{ taskId: string }>("/api/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ material_id: materialId, model }),
    }),
  transcribeTask: (taskId: string) => request<TranscribeTaskItem>(`/api/transcribe/tasks/${taskId}`),
  cancelTranscribe: (taskId: string) => request<{ ok: boolean }>(`/api/transcribe/tasks/${taskId}/cancel`, { method: "POST" }),
  alignMaterial: (materialId: string, file?: File | null, text?: string) => {
    const form = new FormData();
    form.append("material_id", materialId);
    if (file) form.append("file", file);
    if (text) form.append("text", text);
    return request<Transcript>("/api/align", { method: "POST", body: form });
  },
  translateMaterial: (materialId: string) =>
    request<Transcript>(`/api/materials/${materialId}/translate`, { method: "POST" }),
  cutMaterial: (body: { material_id: string; start_ms: number; end_ms: number; name?: string; tags?: string[] }) =>
    request<ClipItem>("/api/cut", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  listClips: () => request<ClipItem[]>("/api/clips"),
  clipAudioUrl: (id: string) => withToken(apiUrl(`/api/clips/${encodeURIComponent(id)}/audio`)),
  deleteClip: (id: string) => request<{ ok: boolean }>(`/api/clips/${id}`, { method: "DELETE" }),
  search: (q: string, providers?: string[]) =>
    request<{ results: SearchResultItem[]; errors: string[] }>("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q, providers }),
    }),
  submitDownload: (url: string, title?: string) =>
    request<DownloadTaskItem>("/api/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, title }),
    }),
  listDownloads: () => request<DownloadTaskItem[]>("/api/download/tasks"),
  downloadAction: (id: string, action: "pause" | "resume" | "cancel" | "retry") =>
    request<{ ok: boolean }>(`/api/download/tasks/${id}/${action}`, { method: "POST" }),
};

export const SOURCE_LABELS: Record<string, string> = {
  cet4: "四级",
  cet6: "六级",
  kaoyan: "考研",
  other: "其他",
};

export const SOURCE_ORDER = ["cet4", "cet6", "kaoyan", "other"];
