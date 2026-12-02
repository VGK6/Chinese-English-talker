/** S6.5（FIX-M1/M2/M7）：素材统一解析（PC 素材 ↔ 本地素材）。
 *
 * 精听页/听写页共用：按 id 前缀分流
 * - `local-*` → 本地素材库（音频 Filesystem/Blob，字幕本地，离线可用）；
 * - 其他 → PC 后端素材（音频绝对 URL，字幕 `/api`；未连接 PC 时抛「未连接 PC」）。
 */
import type { Transcript } from "@contracts";
import { api, type MaterialItem } from "./listening-api";
import { getLocalMaterial, isLocalId, localAudioUrl } from "./materials-local";
import { pcHint, pcMissing } from "./api-base";

export interface ResolvedMaterial {
  id: string;
  title: string;
  /** 是否本地素材（手机独立链路） */
  local: boolean;
  /** 可播放音频 URL（PC：绝对 `/api`；本地：convertFileSrc/Blob） */
  audioUrl: string;
  durationMs: number;
  /** 字幕（本地素材可能为空：未导入字幕） */
  transcript: Transcript | null;
  sourceTag: string;
}

function playbackUrlError(local: boolean, detail?: string): Error {
  return new Error(local ? `本地音频不可用${detail ? `：${detail}` : "：请删除后重新下载"}` : pcMissing() ? pcHint() : `音频不可用${detail ? `：${detail}` : ""}`);
}

/** 解析素材（不存在 → null；PC 不可用 → 抛异常，消息可直接 toast） */
export async function resolveMaterial(id: string): Promise<ResolvedMaterial | null> {
  if (isLocalId(id)) {
    const row = await getLocalMaterial(id);
    if (!row) return null;
    const audioUrl = await localAudioUrl(row);
    if (!audioUrl) throw playbackUrlError(true);
    return {
      id: row.id,
      title: row.title,
      local: true,
      audioUrl,
      durationMs: row.durationMs,
      transcript: row.transcript ?? null,
      sourceTag: row.sourceTag,
    };
  }
  let materials: MaterialItem[];
  try {
    materials = await api.listMaterials();
  } catch (err) {
    throw new Error(pcMissing() ? pcHint(err instanceof Error ? err.message : undefined) : err instanceof Error ? err.message : String(err));
  }
  const found = materials.find((item) => item.id === id) ?? null;
  if (!found) return null;
  let transcript: Transcript | null = null;
  if (found.transcript_path) {
    transcript = await api.getTranscript(id);
  }
  const audioUrl = api.materialAudioUrl(id);
  if (!audioUrl) throw playbackUrlError(false);
  return {
    id: found.id,
    title: found.title,
    local: false,
    audioUrl,
    durationMs: found.duration_ms,
    transcript,
    sourceTag: found.source_tag,
  };
}
