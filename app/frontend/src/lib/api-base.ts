/** S6：API 地址配置（手机端/WEB 可配置 PC 局域网后端）。
 *
 * - 默认同源（PC 浏览器 `/api` 走 Vite 代理/后端同源）；
 * - 手机 App/PWA 在 设置→连接（手机） 填 `http://<PC-IP>:8000`，存 localStorage；
 * - `installApiRewrite` 仅重写相对 `/api/` 请求，绝对 URL 不动。
 */

const STORAGE_KEY = "apiBase";
let installed = false;

function readBase(): string {
  try {
    return String(localStorage.getItem(STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

import { isNativeApp } from "./native";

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

/** 安装 fetch 重写（应用启动时调用一次；只重写相对 /api/ 请求） */
export function installApiRewrite(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      return original(apiUrl(input), init);
    }
    return original(input, init);
  }) as typeof window.fetch;
}
