/**
 * Orquestrador do motor — ESTRATÉGIA ACUMULA-1 (v4.0).
 *
 * Substitui o score 40/40/20 do Pine v3.3, que o comitê + backtest reprovaram
 * (SELL disparava em correções de bull; BUY sem vantagem estatística).
 *
 * Decisão agora é DIÁRIA e baseada em evidência validada (research/RELATORIO_FINAL.md):
 *  - BUY: janela de acumulação em dips com regime BULL/TRANS intacto (RSI<30 ⇒ melhor
 *    gatilho do estudo; mediana 180d +97,7% vs +35,2% baseline);
 *  - SELL PARCIAL: exaustão parabólica em bull avançado (5/5 disparos históricos antes de queda);
 *  - SELL TOPO: alerta estrutural (advisory) — nunca venda automática total;
 *  - MANTER é o default: DCA foi o benchmark mais difícil de bater.
 *
 * Integridade: somente candles FECHADOS; alinhamento multi-TF sem lookahead
 * (para o candle 1H t usa o último candle de cada TF com closeTime <= closeTime(t)).
 * O app nunca executa ordens — todo sinal é informativo.
 */
import { computeFeatures, type Features } from "../indicators";
import type { Candle } from "../types";
import { fearGreed } from "./fng";
import { detectRegime, type RegimeResult } from "./regime";
import { evaluateStrategy, replayStrategy, STRATEGY_CONFIG, type StrategyEval, type StrategyState } from "./strategy";
import type { OpportunityLevel } from "./opportunity";
import { closedOnly, belowCountFromDist } from "./util";

export { STRATEGY_CONFIG };

export interface Context {
  d: Features;
  h4: Features;
  h1: Features;
  w: Features;
  mapD: number[];
  map4: number[];
  mapW: number[];
  /** Contagem estilo barssince: semanas fechadas desde a última acima da EMA50 semanal. */
  belowW: number[];
}

export type SignalKind = "BUY_DIP" | "SELL_PARCIAL" | "SELL_TOP";

export interface SignalEvent {
  kind: SignalKind;
  /** índice do candle diário que gerou o evento */
  t: number;
  time: number;
  price: number;
  score: number;
  reason: string;
}

export type BuyStatus =
  | "SEM OPORTUNIDADE"
  | "CAUTELA — SEM COMPRA EXTRA"
  | "AGUARDAR COMPRAS EXTRAS"
  | "DCA NORMAL"
  | "OPORTUNIDADE DE COMPRA"
  | "OPORTUNIDADE FORTE"
  | "OPORTUNIDADE EXCEPCIONAL";
export type PartialStatus = "SEM SETUP" | "MONITORANDO" | "EXAUSTÃO EM FORMAÇÃO" | "SELL PARCIAL SUGERIDO";
export type TopStatus = "SEM ALERTA" | "MONITORANDO" | "ESTRUTURA EM DETERIORAÇÃO" | "DRAWDOWN PROFUNDO — MODO ACUMULAÇÃO" | "ALERTA ESTRUTURAL ATIVO";

export interface Evaluation {
  t: number;
  time: number;
  iD: number;
  regime: RegimeResult;
  /** Avaliação ACUMULA-1 no candle diário fechado mais recente. */
  strat: StrategyEval;
  /** Atalhos de leitura (mesma referência de strat.buy/partial/top). */
  buy: StrategyEval["buy"];
  partial: StrategyEval["partial"];
  top: StrategyEval["top"];
}

export interface AnalysisResult {
  ready: boolean;
  reason?: string;
  counts: { h1: number; h4: number; d: number; w: number };
  asOf: number | null;
  price: number | null;
  evaluation: Evaluation | null;
  events: SignalEvent[];
  buyStatus: BuyStatus;
  partialStatus: PartialStatus;
  topStatus: TopStatus;
  locks: { buy: boolean; partial: boolean; top: boolean };
  /** Índice local de Medo e Ganância (0-100), só dados BTCUSDT. */
  fng: number | null;
  ctx: Context | null;
}

export function buildContext(h1c: Candle[], h4c: Candle[], dc: Candle[], wc: Candle[]): Context {
  const align = (src: Candle[]) => {
    const out: number[] = new Array(h1c.length).fill(-1);
    let p = -1;
    for (let t = 0; t < h1c.length; t++) {
      while (p + 1 < src.length && src[p + 1].closeTime <= h1c[t].closeTime) p++;
      out[t] = p;
    }
    return out;
  };
  const w = computeFeatures(wc);
  return {
    d: computeFeatures(dc),
    h4: computeFeatures(h4c),
    h1: computeFeatures(h1c),
    w,
    mapD: align(dc),
    map4: align(h4c),
    mapW: align(wc),
    belowW: belowCountFromDist(w.distEma50),
  };
}

/** Estado da estratégia após o replay (exposto para testes e transparência). */
export type ReplayState = StrategyState;
export const initialState = (): StrategyState => ({ lastDip: -(10**9), lastPara: -(10**9), lastTop: -(10**9), dipArmed: false });

/** Avalia o estado ACUMULA-1 no candle DIÁRIO fechado de índice iD. Retorna null se faltarem dados. */
export function evaluateAt(ctx: Context, iD: number, fngOverride: number | null = null): Evaluation | null {
  const M = STRATEGY_CONFIG.minDailyCandles;
  if (iD < M - 1) return null;
  const strat = evaluateStrategy(ctx.d, iD, fngOverride);
  if (!strat) return null;
  return {
    t: iD,
    time: ctx.d.candles[iD].closeTime,
    iD,
    regime: strat.regime,
    strat,
    buy: strat.buy,
    partial: strat.partial,
    top: strat.top,
  };
}

/**
 * Replay diário da estratégia (somente passado): eventos com cooldowns por candle DIÁRIO.
 * A decisão é diária — os timeframes 4H/1H/semanal permanecem no contexto para leitura
 * humana (gráficos/indicadores), não como portões da decisão.
 */
export function replay(ctx: Context, from = 0) {
  const { events, state, last } = replayStrategy(ctx.d, Math.max(from, STRATEGY_CONFIG.minDailyCandles - 1));
  const idxByTime = new Map(ctx.d.candles.map((c, i) => [c.closeTime, i] as const));
  const mapped: SignalEvent[] = events.map((e) => ({
    kind: e.kind,
    t: idxByTime.get(e.time) ?? -1,
    time: e.time,
    price: e.price,
    score: e.score,
    reason: e.reason,
  }));
  return { events: mapped, state, last: last ? { iD: last.i, ev: last.ev } : null };
}

export function emptyResult(reason: string, counts = { h1: 0, h4: 0, d: 0, w: 0 }): AnalysisResult {
  return {
    ready: false,
    reason,
    counts,
    asOf: null,
    price: null,
    evaluation: null,
    events: [],
    buyStatus: "SEM OPORTUNIDADE",
    partialStatus: "SEM SETUP",
    topStatus: "SEM ALERTA",
    locks: { buy: false, partial: false, top: false },
    fng: null,
    ctx: null,
  };
}

/** Análise completa a partir de candles BRUTOS da Binance (fechados). */
export function analyze(raw: { h1: Candle[]; h4: Candle[]; d: Candle[]; w: Candle[] }, now = Date.now(), fngReal?: number | null): AnalysisResult {
  const h1 = closedOnly(raw.h1, now);
  const h4 = closedOnly(raw.h4, now);
  const d = closedOnly(raw.d, now);
  const w = closedOnly(raw.w, now);
  const counts = { h1: h1.length, h4: h4.length, d: d.length, w: w.length };
  if (d.length < STRATEGY_CONFIG.minDailyCandles + 1) {
    return emptyResult(
      `Dados insuficientes: a decisão usa o gráfico diário e precisa de ao menos ${STRATEGY_CONFIG.minDailyCandles + 1} candles diários fechados (recebidos: ${d.length}).`,
      counts,
    );
  }
  if (h1.length < 60 || h4.length < 60) {
    return emptyResult("Dados insuficientes de 1H/4H para o contexto gráfico.", counts);
  }
  const ctx = buildContext(h1, h4, d, w);
  const { events, state } = replay(ctx);
  const iD = d.length - 1;
  // Medo & Ganância: valor REAL (alternative.me) quando disponível; proxy local derivado da Binance como fallback.
  const proxy = fearGreed(ctx.d, iD);
  const fng = fngReal ?? proxy;
  const ev = evaluateAt(ctx, iD, fng);
  if (!ev) {
    return { ...emptyResult("Indicadores ainda sem valores válidos no último candle diário.", counts), ctx, events, fng };
  }
  const lastDipAgo = iD - state.lastDip;
  const lastParaAgo = iD - state.lastPara;
  return {
    ready: true,
    counts,
    asOf: ev.time,
    price: ctx.d.close[iD],
    evaluation: ev,
    events,
    ...deriveStatus(ev, state, iD, lastDipAgo, lastParaAgo),
    locks: { buy: lastDipAgo <= 3, partial: lastParaAgo <= 3, top: false },
    fng,
    ctx,
  };
}

/** Statuses legíveis a partir da avaliação atual + estado do replay. */
export function deriveStatus(ev: Evaluation, st: StrategyState, iD: number, _lastDipAgo?: number, _lastParaAgo?: number) {
  void _lastDipAgo;
  void _lastParaAgo;
  const s = ev.strat;
  // BUY — estados derivados dos NÍVEIS do motor ACUMULA-2 (coerência total com o veredito;
  // o dip clássico promove DCA NORMAL a OPORTUNIDADE DE COMPRA sem inflar o score da zona)
  const opp = s.opp;
  let buyStatus: BuyStatus = "SEM OPORTUNIDADE";
  if (opp) {
    const MAP: Record<OpportunityLevel, BuyStatus> = {
      ALERTA_RISCO: "CAUTELA — SEM COMPRA EXTRA",
      AGUARDAR_EXTRA: "AGUARDAR COMPRAS EXTRAS",
      NORMAL: "DCA NORMAL",
      BOA: "OPORTUNIDADE DE COMPRA",
      FORTE: "OPORTUNIDADE FORTE",
      EXCEPCIONAL: "OPORTUNIDADE EXCEPCIONAL",
    };
    buyStatus = MAP[opp.level];
    if (s.buy.dip && opp.level === "NORMAL") buyStatus = "OPORTUNIDADE DE COMPRA";
  }
  // SELL PARCIAL
  let partialStatus: PartialStatus = "SEM SETUP";
  if (s.partial.confirmed) partialStatus = "SELL PARCIAL SUGERIDO";
  else if (s.regime.regime === "BULL" && s.cycleAge !== null && s.cycleAge > STRATEGY_CONFIG.para.minCycleAgeDays && (s.distE50 > STRATEGY_CONFIG.para.distEma50Pct * 0.75 || s.rsi > STRATEGY_CONFIG.para.rsi * 0.92)) partialStatus = "EXAUSTÃO EM FORMAÇÃO";
  else if (s.regime.regime === "BULL" && s.cycleAge !== null && s.cycleAge > 180 && s.distE50 > 15) partialStatus = "MONITORANDO";
  // SELL TOPO (alerta) — sensível à profundidade: em dd profundo vira MODO ACUMULAÇÃO (nunca venda)
  let topStatus: TopStatus = "SEM ALERTA";
  if (s.top.confirmed) topStatus = "ALERTA ESTRUTURAL ATIVO";
  else if (s.regime.regime !== "BULL" && s.ddAth <= -40) topStatus = "DRAWDOWN PROFUNDO — MODO ACUMULAÇÃO";
  else if (s.regime.regime !== "BULL" && s.cycleAge !== null && s.cycleAge > STRATEGY_CONFIG.top.minCycleAgeDays) topStatus = "ESTRUTURA EM DETERIORAÇÃO";
  else if (s.regime.regime !== "BULL" && s.ddAth < -15) topStatus = "MONITORANDO";
  return { buyStatus, partialStatus, topStatus };
}

export type { RegimeResult };
