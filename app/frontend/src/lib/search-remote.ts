/** S6.5（FIX-M6 · E2'）：手机端直连公网搜索（不依赖 PC 后端）。
 *
 * 数据源：Internet Archive（`advancedsearch.php` + `metadata/{id}`，支持 CORS `*`）。
 * 其他源（CET 通 / DuckDuckGo）无 CORS，手机端不提供（提示「需连 PC」）。
 */

const IA_SEARCH_URL = "https://archive.org/advancedsearch.php";
const IA_METADATA_URL = "https://archive.org/metadata/";
const IA_DOWNLOAD_URL = "https://archive.org/download/";

export interface RemoteMaterialItem {
  /** IA identifier（也是去重键） */
  key: string;
  title: string;
  description: string;
  downloads: number;
  pageUrl: string;
  sourceLabel: string;
}

export interface ArchiveAudioFile {
  name: string;
  format: string;
  size: number;
  durationS: number;
  mimeType: string;
  url: string;
}

interface ArchiveDoc {
  identifier?: unknown;
  title?: unknown;
  description?: unknown;
  downloads?: unknown;
}

interface ArchiveFileEntry {
  name?: unknown;
  format?: unknown;
  size?: unknown;
  length?: unknown;
}

const AUDIO_EXT_RE = /\.(mp3|m4a|ogg|oga|opus|wav|flac)$/i;
const FORMAT_RANK = ["vbr mp3", "mp3", "m4a", "ogg vorbis", "ogg", "opus", "wav", "flac"];

export function sanitizeQuery(raw: string): string {
  return String(raw || "")
    .replace(/["'\\:()\[\]{}^~*?!+\-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function asText(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => String(item)).join("；");
  return String(value ?? "");
}

function asNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function parseLengthSeconds(raw: unknown): number {
  const text = String(raw ?? "").trim();
  if (!text) return 0;
  if (text.includes(":")) {
    return text.split(":").reduce((acc, part) => acc * 60 + (Number(part) || 0), 0);
  }
  return asNumber(text);
}

function encodePath(name: string): string {
  return name
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function mimeFromExtension(name: string): string {
  const match = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = match?.[1] ?? "mp3";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "m4a") return "audio/mp4";
  if (ext === "ogg" || ext === "oga") return "audio/ogg";
  if (ext === "opus") return "audio/opus";
  if (ext === "wav") return "audio/wav";
  if (ext === "flac") return "audio/flac";
  return "audio/mpeg";
}

/** 搜索 Internet Archive 公开音频（直连公网；失败抛异常） */
export async function searchRemoteAudio(rawQuery: string, limit = 20): Promise<RemoteMaterialItem[]> {
  const query = sanitizeQuery(rawQuery);
  if (!query) return [];
  const params = new URLSearchParams();
  params.set("q", `mediatype:audio AND (${query})`);
  for (const field of ["identifier", "title", "description", "downloads"]) {
    params.append("fl[]", field);
  }
  params.set("rows", String(Math.max(1, Math.min(50, limit))));
  params.set("page", "1");
  params.set("output", "json");
  params.append("sort[]", "downloads desc");

  let res: Response;
  try {
    res = await fetch(`${IA_SEARCH_URL}?${params.toString()}`);
  } catch (err) {
    throw new Error(`联网搜索失败（手机未联网或被拦截）：${err instanceof Error ? err.message : String(err)}`);
  }
  if (!res.ok) throw new Error(`Internet Archive 搜索失败（HTTP ${res.status}）`);
  const data = (await res.json()) as { response?: { docs?: ArchiveDoc[] } };
  const docs = data?.response?.docs ?? [];
  return docs
    .map((doc) => {
      const identifier = asText(doc.identifier).trim();
      if (!identifier) return null;
      return {
        key: identifier,
        title: asText(doc.title).trim() || identifier,
        description: asText(doc.description).replace(/\s+/g, " ").slice(0, 160),
        downloads: asNumber(doc.downloads),
        pageUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
        sourceLabel: "archive.org",
      } satisfies RemoteMaterialItem;
    })
    .filter((item): item is RemoteMaterialItem => Boolean(item));
}

function pickAudioFile(files: ArchiveFileEntry[]): ArchiveFileEntry | null {
  const candidates = files.filter((file) => {
    const name = String(file.name ?? "");
    if (!name || /\.(png|jpg|jpeg|gif|pdf|txt|xml|json|zip|gz|torrent)$/i.test(name)) return false;
    const format = String(file.format ?? "").toLowerCase();
    return AUDIO_EXT_RE.test(name) || format.includes("mp3") || format.includes("audio");
  });
  if (candidates.length === 0) return null;
  const rankOf = (file: ArchiveFileEntry): number => {
    const format = String(file.format ?? "").toLowerCase();
    const index = FORMAT_RANK.findIndex((entry) => format.includes(entry));
    return index < 0 ? FORMAT_RANK.length : index;
  };
  return [...candidates].sort((a, b) => {
    const rank = rankOf(a) - rankOf(b);
    if (rank !== 0) return rank;
    return asNumber(a.size) - asNumber(b.size);
  })[0];
}

/** 解析条目的首个可下载音频文件（无 → null） */
export async function resolveArchiveAudio(identifier: string): Promise<ArchiveAudioFile | null> {
  const res = await fetch(`${IA_METADATA_URL}${encodeURIComponent(identifier)}`);
  if (!res.ok) throw new Error(`获取音频信息失败（HTTP ${res.status}）`);
  const data = (await res.json()) as { files?: ArchiveFileEntry[] };
  const file = pickAudioFile(Array.isArray(data?.files) ? data.files : []);
  if (!file) return null;
  const name = String(file.name ?? "");
  return {
    name,
    format: String(file.format ?? ""),
    size: asNumber(file.size),
    durationS: parseLengthSeconds(file.length),
    mimeType: mimeFromExtension(name),
    url: `${IA_DOWNLOAD_URL}${encodeURIComponent(identifier)}/${encodePath(name)}`,
  };
}

/** 供 UI：来源说明文案 */
export const REMOTE_SOURCE_HINT = "手机直连 Internet Archive（无需连 PC；仅下载公开合法音频）";
