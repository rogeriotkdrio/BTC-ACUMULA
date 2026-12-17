import type { NextConfig } from "next";

// NEXT_OUTPUT=export gera a pasta `out/` (usada pelo Capacitor para o APK).
// NEXT_PUBLIC_BASE_PATH=/BTC-ACUMULA prefixna as rotas/ativos para o GitHub Pages
// (https://<user>.github.io/BTC-ACUMULA/). Local e APK ficam sem basePath. Ver docs/DEPLOY.md.
const isExport = process.env.NEXT_OUTPUT === "export";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  ...(isExport ? { output: "export", trailingSlash: true, images: { unoptimized: true } } : {}),
  ...(basePath ? { basePath, assetPrefix: basePath } : {}),
};

export default nextConfig;
