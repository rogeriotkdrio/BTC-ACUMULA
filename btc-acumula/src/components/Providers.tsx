"use client";

import type { ReactNode } from "react";
import { AppProvider } from "@/context/app";
import { MarketProvider } from "@/context/market";
import { Shell } from "./Shell";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AppProvider>
      <MarketProvider>
        <Shell>{children}</Shell>
      </MarketProvider>
    </AppProvider>
  );
}
