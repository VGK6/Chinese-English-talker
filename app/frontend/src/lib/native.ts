/** S6.5：平台判定（Capacitor 原生 App / 浏览器）。
 *
 * - 原生 App（Android APK）：`Capacitor.isNativePlatform()` → true；
 * - 浏览器 / PWA：false（PC 与手机浏览器都走 Web 实现）。
 * 结果缓存，避免每次渲染重复探测；测试可用 `__resetNativeCache()` 重置。
 */
import { Capacitor } from "@capacitor/core";

let cached: boolean | null = null;

export function isNativeApp(): boolean {
  if (cached === null) {
    try {
      cached = Capacitor.isNativePlatform();
    } catch {
      cached = false;
    }
  }
  return cached;
}

/** 仅测试使用：重置平台缓存 */
export function __resetNativeCache(): void {
  cached = null;
}
