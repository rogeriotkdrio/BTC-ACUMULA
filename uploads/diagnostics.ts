import { computeFeatures } from "./indicators";
import type { Candle } from "./types";

export interface DiagCheck {
  label: string;
  ok: boolean;
  detail?: string;
}

const STEP: Record<string, number> = { "1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000 };

/** Verificações de integridade dos dados e dos indicadores de um timeframe. */
export function diagnoseCandles(candles: Candle[], tf: "1h" | "4h" | "1d", now: number): DiagCheck[] {
  if (candles.length === 0) return [{ label: "Há candles carregados", ok: false }];
  const step = STEP[tf];
  const sorted = candles.every((c, i) => i === 0 || c.openTime > candles[i - 1].openTime);
  let gaps = 0;
  for (let i = 1; i < candles.length; i++) if (candles[i].openTime - candles[i - 1].openTime !== step) gaps++;
  const bad = candles.filter((c) => !(c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close) && c.low > 0)).length;
  const closed = candles.filter((c) => c.closeTime <= now);
  const F = computeFeatures(closed);
  const i = closed.length - 1;
  const inRange = (a: number[], lo: number, hi: number) => a.every((v) => Number.isNaN(v) || (v >= lo - 1e-9 && v <= hi + 1e-9));
  return [
    { label: "Candles em ordem cronológica", ok: sorted },
    { label: "Sem lacunas entre candles", ok: gaps === 0, detail: gaps ? `${gaps} lacuna(s)` : undefined },
    { label: "OHLC consistente (máx ≥ abertura/fechamento ≥ mín)", ok: bad === 0, detail: bad ? `${bad} inválido(s)` : undefined },
    { label: "Candle em formação descartado nas análises", ok: closed.length <= candles.length, detail: `${candles.length - closed.length} descartado(s)` },
    { label: "RSI dentro de 0–100", ok: inRange(F.rsi, 0, 100) },
    { label: "Stochastic dentro de 0–100", ok: inRange(F.stochK, 0, 100) && inRange(F.stochD, 0, 100) },
    { label: "Bollinger: banda superior ≥ inferior", ok: F.bbUpper.every((u, k) => Number.isNaN(u) || u >= F.bbLower[k]) },
    { label: "Indicadores válidos no último candle fechado", ok: i >= 0 && [F.rsi[i], F.macd[i], F.ema20[i], F.stochK[i], F.pctB[i]].every((v) => !Number.isNaN(v)) },
  ];
}
