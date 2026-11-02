import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // 计划 T0.2：dev 关、build 开，避免 dev 模式误注册 SW
      devOptions: { enabled: false },
      includeAssets: ["favicon.svg", "icons/icon-192.png", "icons/icon-512.png"],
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
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    host: "127.0.0.1",
    proxy: {
      // 前端开发服务器把 /api 转发给本地后端（计划 T0.2/T0.5）
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
