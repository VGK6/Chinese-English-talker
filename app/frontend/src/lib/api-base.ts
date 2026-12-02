/** S6：API 地址配置（手机端/WEB 可配置 PC 局域网后端）。
 *
 * - 默认同源（PC 浏览器 `/api` 走 Vite 代理/后端同源）；
 * - 手机 App/PWA 在 设置→连接（手机） 填 `http://<PC-IP>:8000`，存 localStorage；
 * - `installApiRewrite` 仅重写相对 `/api/` 请求，绝对 URL 不动。
 *
 * S6.6（安全加固）：
 * - `dev.bat lan` 模式下后端要求访问令牌（`X-Auth-Token`）：本文件保存并自动携带；
 * - `<audio>` 等无法自定义请求头的资源用 `withToken()` 追加 `?token=`；
 * - 401/429 统一 toast 提示（避免静默失败）。
 */
import { toast } from "../components/Toast";
import { isNativeApp } from "./native";

const STORAGE_KEY = "apiBase";
const TOKEN_KEY = "apiToken";
let installed = false;

function readBase(): string {
  try {
    return String(localStorage.getItem(STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

/** 当前 API 基础地址（空 = 同源） */
export function getApiBase(): string {
  return readBase().replace(/\/+$/, "");
}

/** 是否已配置 PC 后端地址（原生 App 未配置时 `/api` 指向 WebView 本地源） */
export function hasApiBase(): boolean {
  return getApiBase() !== "";
}

/** 原生 App 且未配置 PC 地址 → 依赖 PC 后端的功能（在线音频/转写/导出素材包等）不可用 */
export function pcMissing(): boolean {
  return isNativeApp() && !hasApiBase();
}

/** S6-06：未连接 PC 的统一提示文案 */
export const PC_HINT = "未连接 PC：请在 设置→连接 填 PC 地址（背单词与本地素材不受影响）";

/** 拼接「未连接 PC」提示（带可选细节） */
export function pcHint(detail?: string): string {
  return detail ? `${PC_HINT}（${detail}）` : PC_HINT;
}

export function setApiBase(base: string): void {
  const clean = String(base || "").trim().replace(/\/+$/, "");
  try {
    if (clean) localStorage.setItem(STORAGE_KEY, clean);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* noop */
  }
}

/** S6.6：访问令牌（lan 模式需要；本机/同源可不填） */
export function getApiToken(): string {
  try {
    return String(localStorage.getItem(TOKEN_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setApiToken(token: string): void {
  const clean = String(token || "").trim();
  try {
    if (clean) localStorage.setItem(TOKEN_KEY, clean);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* noop */
  }
}

/** 需要附带令牌的请求头（无令牌时返回原 headers 副本） */
export function apiAuthHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra ?? undefined);
  const token = getApiToken();
  if (token && !headers.has("X-Auth-Token")) headers.set("X-Auth-Token", token);
  return headers;
}

/** 资源 URL 追加令牌（`<audio src>` 无法带自定义头） */
export function withToken(url: string): string {
  const token = getApiToken();
  if (!token || /[?&]token=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}

/** 纯函数：拼接 base + 路径（导出便于单测） */
export function joinApiUrl(base: string, path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const b = String(base || "").trim().replace(/\/+$/, "");
  if (!b) return path;
  return b + (path.startsWith("/") ? path : `/${path}`);
}

/** 将相对 `/api/...` 转换为配置的 PC 地址；非 /api 路径不动 */
export function apiUrl(path: string): string {
  if (path.startsWith("/api/")) return joinApiUrl(getApiBase(), path);
  return path;
}

/** 是否指向后端的 API 地址（相对 /api 或配置的 apiBase/api） */
function isApiTarget(url: string): boolean {
  if (url.startsWith("/api/")) return true;
  const base = getApiBase();
  return Boolean(base) && url.startsWith(`${base}/api/`);
}

export interface SecurityStatus {
  lan_mode: boolean;
  token_set: boolean;
  rate_limit_per_min: number;
}

/** S6.6：读取后端安全状态（lan 模式 / 是否已设置令牌 / 限流阈值） */
export async function fetchSecurityStatus(): Promise<SecurityStatus> {
  const res = await fetch(apiUrl("/api/settings/security"));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as SecurityStatus;
}

/** S6.6：生成新访问令牌（仅本机可用；返回明文一次，需自行保存） */
export async function generateApiToken(): Promise<string> {
  const res = await fetch(apiUrl("/api/settings/token"), { method: "POST" });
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
  const data = (await res.json()) as { token?: string };
  return String(data.token || "");
}

/** 401/429 统一提示（避免每个页面各写一遍） */
function notifyStatus(status: number): void {
  if (status === 401) toast("访问令牌缺失或错误：请在 设置→连接 填写令牌");
  else if (status === 429) toast("请求过于频繁，请稍后再试");
}

/** 安装 fetch 重写（应用启动时调用一次；只重写 API 请求，并自动附加令牌） */
export function installApiRewrite(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input !== "string" || !isApiTarget(input)) return original(input, init);
    const target = input.startsWith("/api/") ? apiUrl(input) : input;
    const nextInit: RequestInit = { ...(init ?? {}), headers: apiAuthHeaders(init?.headers) };
    const result = original(target, nextInit);
    return result.then((res) => {
      notifyStatus(res.status);
      return res;
    });
  }) as typeof window.fetch;
}
