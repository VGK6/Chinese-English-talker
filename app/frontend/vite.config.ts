import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath } from "node:url";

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
  server: {
    port: 5173,
    strictPort: true,
    // FIX-05a：监听所有网卡，手机（同一 Wi-Fi/热点）可访问 http://<PC-IP>:5173
    host: "0.0.0.0",
    // Vite 5.4.12+：允许局域网 IP 访问（仅开发服务器）
    allowedHosts: true,
    fs: {
      // 允许读取 app/shared（contracts 与生成词包来源）
      allow: [fileURLToPath(new URL("..", import.meta.url))],
    },
    proxy: {
      // 前端开发服务器把 /api 转发给本地后端（计划 T0.2/T0.5）
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
