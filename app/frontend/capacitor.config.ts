import type { CapacitorConfig } from "@capacitor/cli";

/** S6：Capacitor 壳配置（Web 产物 dist；androidScheme=http 允许局域网明文访问 PC 后端） */
const config: CapacitorConfig = {
  appId: "com.cettalker.app",
  appName: "Chinese-English Talker",
  webDir: "dist",
  server: {
    androidScheme: "http",
  },
  android: {
    allowMixedContent: true,
  },
};

export default config;
