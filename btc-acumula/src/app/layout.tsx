import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/Providers";
import "@fontsource/archivo/400.css";
import "@fontsource/archivo/500.css";
import "@fontsource/archivo/600.css";
import "@fontsource/archivo/700.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "./globals.css";

// Prefixo para hospedagem em subpath (GitHub Pages /BTC-ACUMULA). Vazio no local/APK.
const BP = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const metadata: Metadata = {
  title: "BTC ACUMULA",
  description: "Assistente pessoal de acumulação de Bitcoin com dados públicos da Binance. Ferramenta informativa.",
  manifest: `${BP}/manifest.webmanifest`,
  icons: {
    icon: [{ url: `${BP}/icon-512.png`, type: "image/png" }],
    apple: [{ url: `${BP}/icon-512.png` }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0c0d0f",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" data-theme="dark">
      <body className="antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
