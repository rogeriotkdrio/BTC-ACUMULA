/**
 * Detecção de regime de mercado (calculada no gráfico DIÁRIO, candle fechado).
 *
 * Critérios documentados:
 *  - BULL MARKET : fechamento > EMA200  E  EMA50 > EMA200  E  EMA200 em alta (inclinação > 0 em 20 candles).
 *  - BEAR MARKET : fechamento < EMA200  E  EMA50 < EMA200  E  EMA200 em queda (inclinação < 0 em 20 candles).
 *  - TRANSIÇÃO   : qualquer outra combinação (ex.: correção profunda dentro de bull, ou recuperação dentro de bear).
 *
 * Um fechamento abaixo da EMA50 isoladamente NÃO muda o regime.
 */
import type { Features } from "../indicators";
import type { Regime } from "../types";
import { ENGINE_CONFIG } from "./config";

export interface RegimeResult {
  regime: Regime;
  label: string;
  reasons: string[];
}

export const REGIME_LABEL: Record<Regime, string> = {
  BULL: "BULL MARKET",
  TRANSICAO: "TRANSIÇÃO",
  BEAR: "BEAR MARKET",
};

export function detectRegime(d: Features, i: number): RegimeResult | null {
  const k = ENGINE_CONFIG.regime.slopeBars;
  if (i < k) return null;
  const c = d.close[i];
  const e50 = d.ema50[i];
  const e200 = d.ema200[i];
  const e200Prev = d.ema200[i - k];
  if ([c, e50, e200, e200Prev].some((v) => Number.isNaN(v))) return null;
  const aboveE200 = c > e200;
  const e50Above = e50 > e200;
  const slopeUp = e200 > e200Prev;
  const slopeDown = e200 < e200Prev;
  const reasons = [
    `Preço ${aboveE200 ? "acima" : "abaixo"} da média de 200 dias`,
    `Média de 50 dias ${e50Above ? "acima" : "abaixo"} da média de 200 dias`,
    `Média de 200 dias ${slopeUp ? "subindo" : slopeDown ? "caindo" : "estável"}`,
  ];
  let regime: Regime = "TRANSICAO";
  if (aboveE200 && e50Above && slopeUp) regime = "BULL";
  else if (!aboveE200 && !e50Above && slopeDown) regime = "BEAR";
  return { regime, label: REGIME_LABEL[regime], reasons };
}
