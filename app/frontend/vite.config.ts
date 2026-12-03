import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath } from "node:url";
import os from "node:os";

/** S6.6（SEC-01/SEC-06）：默认只监听本机；`dev.bat lan` 通过 CET_LAN=1 显式放开局域网 */
const LAN = ["1", "true", "yes", "on"].includes(String(process.env.CET_LAN || "").trim().toLowerCase());

/** lan 模式下允许的 Host：localhost/127.0.0.1 + 本机私网 IPv4（不用 true，防 DNS rebinding） */
function lanAllowedHosts(): string[] {
  const hosts = new Set(["localhost", "127.0.0.1"]);
  try {
    for (const addrs of Object.values(os.networkInterfaces())) {
      for (const addr of addrs ?? []) {
        if (!addr || addr.family !== "IPv4" || addr.internal) continue;
        const priv = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(addr.address);
        if (priv) hosts.add(addr.address);
      }
    }
  } catch {
    /* noop */
  }
  return [...hosts];
}

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // 计划 T0.2：dev 关、build 开，避免 dev 模式误注册 SW
      devOptions: { enabled: false },
      includeAssets: ["favicon.svg", "icons/icon-192.png", "icons/icon-512.png", "dicts/*.json"],
      manifest: {
        name: "Chinese-English Talker",
        short_name: "CET Talker",
        description: "四六级/考研英语一体化学习应用：听力训练 · 单词记忆 · 双语对话",
        lang: "zh-CN",
        start_url: "/",
        display: "standalone",
        background_color: "#F6F7FB",
        theme_color: "#5B8DEF",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // 词库 JSON（S1 静态数据包）需预缓存，保证断网/离线首启可用（S1 验收 #10）
        globPatterns: ["**/*.{js,css,html,ico,png,svg,json,webmanifest}"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  resolve: {
    alias: {
      // 契约 types.ts 直连（T01-06 方案 A，用户已批准）
      "@contracts": fileURLToPath(new URL("../shared/contracts/types.ts", import.meta.url)),
    },
  },
  // S6.7（FIX-Q1）：页面/组件测试用 jsdom；lib 纯逻辑测试保持 node（既有 103 例零改动）
  test: {
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    environmentMatchGlobs: [
      ["src/pages/**/*.test.tsx", "jsdom"],
      ["src/components/**/*.test.tsx", "jsdom"],
    ],
  },
  server: {
    port: 5173,
    strictPort: true,
    // S6.6（SEC-01）：默认仅本机；`dev.bat lan`（CET_LAN=1）才监听所有网卡
    host: LAN ? "0.0.0.0" : "127.0.0.1",
    // S6.6（SEC-06）：具体 Host 白名单（不用 true，防 DNS rebinding）
    allowedHosts: LAN ? lanAllowedHosts() : ["localhost", "127.0.0.1"],
    fs: {
      // 允许读取 app/shared（contracts 与生成词包来源）
      allow: [fileURLToPath(new URL("..", import.meta.url))],
    },
    proxy: {
      // 前端开发服务器把 /api 转发给本地后端（计划 T0.2/T0.5）
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
        // S6.6（SEC-02 配套）：把真实来源注入 X-Real-IP，后端据此判定是否需要令牌
        // （后端只在直连 peer 为回环时采信该头，LAN 客户端伪造无效）
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq, req) => {
            const remote = req.socket?.remoteAddress || "";
            if (remote) proxyReq.setHeader("X-Real-IP", remote.replace(/^::ffff:/, ""));
          });
        },
      },
    },
  },
});
