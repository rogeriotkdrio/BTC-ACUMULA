import type { Candle } from "../types";

export interface Factor {
  key: string;
  label: string;
  points: number;
  max: number;
}

export interface Layer {
  score: number;
  factors: Factor[];
}

export interface Check {
  label: string;
  ok: boolean;
}

/** Cria um fator: `frac` (0..1) é a fração do peso atingida. */
export const fac = (key: string, label: string, max: number, frac: number): Factor => ({
  key,
  label,
  max,
  points: Math.round(max * Math.max(0, Math.min(1, frac)) * 100) / 100,
});

export const layer = (factors: Factor[]): Layer => ({
  factors,
  score: Math.round(factors.reduce((s, f) => s + f.points, 0) * 10) / 10,
});

export const pts = (l: Layer, key: string) => l.factors.find((f) => f.key === key)?.points ?? 0;
export const active = (l: Layer, key: string, minFrac = 0.5) => {
  const f = l.factors.find((x) => x.key === key);
  return !!f && f.points >= f.max * minFrac && f.points > 0;
};

export const anyNaN = (...v: number[]) => v.some((x) => Number.isNaN(x) || x === undefined);

/** Mínimo de arr[from..to] (inclusivo). */
export function winMin(arr: number[], from: number, to: number): number {
  let m = Infinity;
  for (let j = Math.max(0, from); j <= to; j++) m = Math.min(m, arr[j]);
  return m;
}
export function winMax(arr: number[], from: number, to: number): number {
  let m = -Infinity;
  for (let j = Math.max(0, from); j <= to; j++) m = Math.max(m, arr[j]);
  return m;
}

export const upperWickRatio = (c: Candle) => {
  const range = c.high - c.low;
  return range <= 0 ? 0 : (c.high - Math.max(c.open, c.close)) / range;
};

/** Remove candles ainda em formação (closeTime no futuro). Evita repaint. */
export function closedOnly(candles: Candle[], now: number): Candle[] {
  return candles.filter((c) => c.closeTime <= now);
}

/** Contagem estilo barssince: nº de barras desde a última acima de 0 (usado na EMA50 semanal). */
export function belowCountFromDist(dist: number[]): number[] {
  const out: number[] = new Array(dist.length).fill(0);
  let n = 0;
  let init = false;
  for (let i = 0; i < dist.length; i++) {
    const v = dist[i];
    if (!Number.isNaN(v)) {
      if (v > 0) n = 0;
      else n += 1;
      init = true;
    }
    out[i] = init ? n : 0;
  }
  return out;
}
