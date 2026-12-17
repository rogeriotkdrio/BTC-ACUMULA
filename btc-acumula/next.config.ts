import type { NextConfig } from "next";

// NEXT_OUTPUT=export gera a pasta `out/` (usada pelo Capacitor para o APK). Ver README.md.
const nextConfig: NextConfig = process.env.NEXT_OUTPUT === "export" ? { output: "export", trailingSlash: true, images: { unoptimized: true } } : {};

export default nextConfig;
