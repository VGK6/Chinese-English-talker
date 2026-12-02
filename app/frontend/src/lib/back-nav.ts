/** S6.5（FIX-M3）：Android 返回键动作（纯函数，便于单测）。
 *
 * 用户期望（S6.5 提示词 §三 FIX-M3）：一级页（单词/听力/设置）按返回 = 退出 App；其余页 = 返回上一级。
 * 不依赖 `window.history.length`（WebView 中恒 >1，导致根页永远退不出去）。
 */

/** 一级页（TabBar 三项 + 根路由） */
export const ROOT_PATHS = ["/", "/words", "/listening", "/settings"] as const;

export type BackAction = { type: "exit" } | { type: "back" } | { type: "root"; to: string };

function normalize(pathname: string): string {
  const trimmed = String(pathname || "").split("?")[0].split("#")[0].replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function isRootPath(pathname: string): boolean {
  return (ROOT_PATHS as readonly string[]).includes(normalize(pathname));
}

/** 该路径所属的一级页（无历史可退时使用） */
export function sectionRoot(pathname: string): string {
  const path = normalize(pathname);
  if (path.startsWith("/listening")) return "/listening";
  if (path.startsWith("/settings")) return "/settings";
  return "/words";
}

/**
 * 解析返回键动作。
 * @param pathname 当前路由
 * @param historyIdx react-router 的 `history.state.idx`（首屏为 0）
 */
export function resolveBackAction(pathname: string, historyIdx: number): BackAction {
  if (isRootPath(pathname)) return { type: "exit" };
  if (Number.isFinite(historyIdx) && historyIdx > 0) return { type: "back" };
  return { type: "root", to: sectionRoot(pathname) };
}

/** 读取当前 react-router 历史索引（非路由环境/无 state → 0） */
export function currentHistoryIdx(): number {
  try {
    const state = window.history.state as { idx?: unknown } | null;
    const idx = state?.idx;
    return typeof idx === "number" && Number.isFinite(idx) ? idx : 0;
  } catch {
    return 0;
  }
}
