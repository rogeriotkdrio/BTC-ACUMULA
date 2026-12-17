/**
 * GUARDA DE TENDENCIA SEMANAL (v3.3) — anti-venda-prematura em alta forte.
 *
 * Regra: a VENDA só é liberada quando a tendência SEMANAL está quebrada:
 *   (1) >= N semanas FECHADAS abaixo da EMA50 semanal (contagem estilo barssince)
 *   (2) ROC(30) semanal negativo (opcional)
 * Enquanto isso: BLOQUEADA. Exceção: divergência regular de venda DIARIA
 * confirmada (topo de estouro) libera mesmo em alta forte.
 * Bloqueio extra (v3.2): calor diário extremo (preço > EMA50+8% E ROC(30) > +15%).
 *
 * Tudo em velas FECHADAS (a série semanal chega via candles já fechados).
 */
import { ENGINE_CONFIG } from "./config";

export interface GuardValue {
  /** Semanas (barras semanais fechadas) desde a última vez que o fechamento ficou ACIMA da EMA50 semanal. */
  weeksBelow: number;
  /** ROC(30) em % da barra semanal fechada mapeada. */
  weeklyRoc: number;
  /** Distância % do fechamento diário em relação à EMA50 diária. */
  dailyDist: number;
  /** ROC(30) diário em %. */
  dailyRoc: number;
  /** Divergência regular de venda diária ativa (janela de validade). */
  bearDivDaily: boolean;
}

export interface GuardState {
  blocked: boolean;
  trendDown: boolean;
  heat: boolean;
  releasedByDiv: boolean;
}

/** Contagem estilo ta.barssince(dist > 0): 0 quando acima, senão anterior + 1. NaN propagado. */
export function belowCountFromDist(dist: number[]): number[] {
  const out = new Array<number>(dist.length).fill(NaN);
  for (let i = 0; i < dist.length; i++) {
    const v = dist[i];
    if (Number.isNaN(v)) continue;
    if (v > 0) out[i] = 0;
    else out[i] = i > 0 && !Number.isNaN(out[i - 1]) ? out[i - 1] + 1 : 1;
  }
  return out;
}

export function guardDecision(v: GuardValue, cfg = ENGINE_CONFIG.guard): GuardState {
  const okWeeks = !Number.isNaN(v.weeksBelow) && v.weeksBelow >= cfg.weeks;
  const okRoc = !cfg.useRoc || (!Number.isNaN(v.weeklyRoc) && v.weeklyRoc < cfg.rocMax);
  const trendDown = okWeeks && okRoc;
  const heat =
    cfg.heatOn &&
    !Number.isNaN(v.dailyDist) &&
    !Number.isNaN(v.dailyRoc) &&
    v.dailyDist > cfg.heatDist &&
    v.dailyRoc > cfg.heatRoc;
  const blocked = cfg.on && (!trendDown || heat);
  return { blocked, trendDown, heat, releasedByDiv: blocked && v.bearDivDaily };
}

/** Virada de momentum: RSI diário abaixo do valor de `turnBars` barras atrás (Pine: rsiM < rsiM[turnBars]). */
export function turnFreshOk(rsi: number[], i: number, turnBars: number): boolean {
  if (i - turnBars < 0) return false;
  const a = rsi[i];
  const b = rsi[i - turnBars];
  return !Number.isNaN(a) && !Number.isNaN(b) && a < b;
}
