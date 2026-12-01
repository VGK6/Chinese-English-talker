import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { installApiRewrite } from "./lib/api-base";
import "./styles/index.css";

// S6：手机端可配置 PC 后端地址（仅重写相对 /api/ 请求；PC 同源不受影响）
installApiRewrite();

// S6：Android 返回键 → 历史返回；无历史则退出 App（Capacitor 原生；浏览器无副作用）
void (async () => {
  try {
    const { Capacitor } = await import("@capacitor/core");
    if (!Capacitor.isNativePlatform()) return;
    const { App: CapApp } = await import("@capacitor/app");
    await CapApp.addListener("backButton", () => {
      if (window.history.length > 1) window.history.back();
      else void CapApp.exitApp();
    });
  } catch {
    /* 插件不可用：忽略 */
  }
})();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
