/** 翻译缓存（S3 · 蓝图 §6.2：消息级翻译按消息 id 缓存，同一句不重复请求） */
const KEY = "cet-translate-cache-v1";
const LIMIT = 300;

type CacheMap = Record<string, string>;

function load(): CacheMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as CacheMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function save(map: CacheMap): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    // 配额满/隐私模式：忽略
  }
}

export function getCachedTranslation(id: string): string | undefined {
  return load()[id];
}

export function setCachedTranslation(id: string, text: string): void {
  const map = load();
  map[id] = text;
  const keys = Object.keys(map);
  if (keys.length > LIMIT) {
    for (const k of keys.slice(0, keys.length - LIMIT)) delete map[k];
  }
  save(map);
}

/** 翻译消息 id：优先后端消息 id，回退内容哈希 */
export function messageCacheKey(messageId: string | number | null | undefined, text: string): string {
  if (messageId !== null && messageId !== undefined && String(messageId) !== "") return `m:${messageId}`;
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return `t:${hash}`;
}
