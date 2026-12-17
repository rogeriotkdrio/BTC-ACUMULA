"use client";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import { fmtBrl, fmtUsd } from "./format";

/** Formata valores em BRL na moeda principal escolhida (BRL/USD). USD só se houver taxa de câmbio real. */
export function useMoney() {
  const { data } = useApp();
  const { usdBrl } = useMarket();
  const usd = data.settings.currency === "USD" && usdBrl != null;
  return {
    isUsd: usd,
    money: (brl: number | null | undefined, digits = 2) => (usd ? fmtUsd(brl == null ? null : brl / (usdBrl as number), digits) : fmtBrl(brl, digits)),
    alt: (brl: number | null | undefined, digits = 2) => (usd ? fmtBrl(brl, digits) : usdBrl != null ? fmtUsd(brl == null ? null : brl / usdBrl, digits) : "—"),
  };
}
