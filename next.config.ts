import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  ...(basePath ? { basePath, assetPrefix: basePath } : {}),
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  // Ошибки типов обязаны ронять сборку — это единственный автоматический
  // контроль контрактов на границах моста. Отдельно: `bun run typecheck`.
  reactStrictMode: true,
};

export default nextConfig;
