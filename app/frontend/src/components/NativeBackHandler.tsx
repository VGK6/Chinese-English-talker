/** S6.5（FIX-M3）：Android 返回键（Capacitor 原生；浏览器无副作用）。
 *
 * 一级页（/words、/listening、/settings、/）= 退出 App；其余页 = 返回上一级；无历史则回所属一级页。
 * 不再依赖 `window.history.length`（WebView 中恒 >1，原本永远到不了 exitApp）。
 */
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { currentHistoryIdx, resolveBackAction } from "../lib/back-nav";

export default function NativeBackHandler() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pathRef = useRef(pathname);

  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    let disposed = false;
    let remove: (() => void) | null = null;
    void (async () => {
      try {
        const { Capacitor } = await import("@capacitor/core");
        if (!Capacitor.isNativePlatform()) return;
        const { App: CapApp } = await import("@capacitor/app");
        const handle = await CapApp.addListener("backButton", () => {
          const action = resolveBackAction(pathRef.current, currentHistoryIdx());
          if (action.type === "exit") {
            void CapApp.exitApp();
            return;
          }
          if (action.type === "back") {
            navigate(-1);
            return;
          }
          navigate(action.to, { replace: true });
        });
        if (disposed) {
          void handle.remove();
          return;
        }
        remove = () => {
          void handle.remove();
        };
      } catch {
        /* 插件不可用（Web/浏览器）：忽略 */
      }
    })();
    return () => {
      disposed = true;
      remove?.();
    };
  }, [navigate]);

  return null;
}
