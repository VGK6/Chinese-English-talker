/** Vitest 全局 setup：jest-dom 匹配器 + fake-indexeddb + RTL 清理 + 浏览器 API 兜底。
 *
 * 只在 jsdom 环境（src/pages/**、src/components/** 的测试）下需要；node 环境执行也无副作用。
 */
import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// jsdom 未实现 matchMedia：补齐（useIsMobile 等 hook 依赖）
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: (cb: (event: MediaQueryListEvent) => void) => listeners.add(cb),
        removeListener: (cb: (event: MediaQueryListEvent) => void) => listeners.delete(cb),
        addEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => listeners.add(cb),
        removeEventListener: (_type: string, cb: (event: MediaQueryListEvent) => void) => listeners.delete(cb),
        dispatchEvent: () => false,
      }) as unknown as MediaQueryList,
  });
}

// jsdom 未实现 scrollTo（对话页滚动到底部）
if (typeof Element !== "undefined" && !Element.prototype.scrollTo) {
  Element.prototype.scrollTo = () => undefined;
}
