import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 本機 SPA 式工具（IndexedDB）；不啟用 Cache Components，避免動態路由 prerender 阻斷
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
