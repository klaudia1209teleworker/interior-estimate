import os from "node:os";
import type { NextConfig } from "next";

/** Next 16 預設擋非 localhost 的 /_next/hmr；127.0.0.1／區網 IP 開頁會白屏或無法 hydration */
function allowedDevHosts(): string[] {
  const hosts = new Set<string>(["127.0.0.1"]);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets ?? []) {
      if (net.family === "IPv4" && !net.internal) hosts.add(net.address);
    }
  }
  return [...hosts];
}

const nextConfig: NextConfig = {
  // 本機 SPA 式工具（IndexedDB）；不啟用 Cache Components，避免動態路由 prerender 阻斷
  allowedDevOrigins: allowedDevHosts(),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
