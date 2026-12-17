/**
 * Orquestrador do motor — portagem do Pine "BTC EXTREME BUY SELL SCORE v3.3".
 *
 * Alinha 1D / 4H / 1H / 1W sem lookahead: para o candle 1H `t`, usa o último candle
 * de cada timeframe cujo `closeTime <= closeTime(t)` (somente barras FECHADAS).
 *
 * v3.3: score BUY e score SELL únicos com níveis 3/4; GUARDA DE TENDENCIA SEMANAL
 * bloqueia vendas enquanto o ciclo de alta estiver intacto (exceção: divergência
 * regular diária); máquinas de estado com reset por setup (<35) ou preço 15% além
 * do último sinal + cooldown de 12 barras de 1H.
 */
import { computeFeatures, recent, type Features } from "../indicators";
import type { Candle, Regime } from "../types";
import { buyDailyLayer, buyH1Layer, buyH4Layer, evaluateBuy, type BuyEval } from "./buy";
import { ENGINE_CONFIG } from "./config";
import { fearGreed } from "./fng";
import { belowCountFromDist, guardDecision, turnFreshOk, type GuardState } from "./guard";
import { detectRegime, type RegimeResult } from "./regime";
import { evaluateSellPartial, evaluateSellTop, sellDailyLayer, sellH1Layer, sellH4Layer, type SellEval } from "./sell";
import { closedOnly, type Layer } from "./util";

const DV = ENGINE_CONFIG.div;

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
  memo: Map<string, unknown>;
}

export interface GuardInfo extends GuardState {
  weeksBelow: number;
  weeklyRoc: number;
  turnOk: boolean;
}

export interface Evaluation {
  t: number;
  time: number;
  iD: number;
  i4: number;
  regime: RegimeResult;
  buy: BuyEval;
  partial: SellEval;
  top: SellEval;
  guard: GuardInfo;
}

export type SignalKind = "BUY3" | "BUY4" | "SELL_PARTIAL" | "SELL_TOP";

export interface SignalEvent {
  kind: SignalKind;
  t: number;
  time: number;
  price: number;
  score: number;
}

export type BuyStatus = "SEM OPORTUNIDADE" | "MONITORANDO" | "BUY 3 — EXTREMO" | "BUY 4 — EXCEPCIONAL";
export type PartialStatus = "SEM SETUP" | "MONITORANDO" | "CONFIRMAÇÃO PENDENTE" | "SELL PARCIAL CONFIRMADO";
export type TopStatus = "SEM SETUP" | "MONITORANDO" | "EXAUSTÃO EM FORMAÇÃO" | "SELL TOPO CONFIRMADO";

export const BUY_MONITOR_FROM = ENGINE_CONFIG.levels.monitor;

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
  guard: GuardInfo | null;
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
    memo: new Map(),
  };
}

function memo<T>(ctx: Context, key: string, fn: () => T): T {
  if (ctx.memo.has(key)) return ctx.memo.get(key) as T;
  const v = fn();
  ctx.memo.set(key, v);
  return v;
}

export function regimeAt(ctx: Context, iD: number): RegimeResult | null {
  return memo(ctx, `reg:${iD}`, () => detectRegime(ctx.d, iD));
}

/** Avalia o estado no fechamento do candle 1H de índice t. Retorna null se faltarem dados. */
export function evaluateAt(ctx: Context, t: number): Evaluation | null {
  const iD = ctx.mapD[t];
  const i4 = ctx.map4[t];
  const iW = ctx.mapW[t];
  const M = ENGINE_CONFIG.minIndex;
  if (iD < M.daily || i4 < M.h4 || t < M.h1 || iW < M.w) return null;
  const regime = regimeAt(ctx, iD);
  if (!regime) return null;
  const L = <T>(k: string, F: Features, i: number, fn: (F: Features, i: number) => T | null): T | null =>
    memo<T | null>(ctx, `${k}:${i}`, () => fn(F, i));

  const buyH4 = L("bh4", ctx.h4, i4, buyH4Layer);
  const buyH1 = L("bh1", ctx.h1, t, buyH1Layer);
  if (!buyH4 || !buyH1) return null;
  const buy = evaluateBuy({
    dailyAt: (i) => L("bd", ctx.d, i, buyDailyLayer),
    iD,
    d: ctx.d,
    h4: buyH4,
    h1: buyH1,
    h4F: ctx.h4,
    i4,
  });
  const sD = L("sd", ctx.d, iD, sellDailyLayer);
  const s4 = L("s4", ctx.h4, i4, sellH4Layer);
  const s1 = L("s1", ctx.h1, t, sellH1Layer);
  if (!buy || !sD || !s4 || !s1) return null;

  // ----- GUARDA DE TENDENCIA SEMANAL (v3.3) + virada de momentum -----
  const regSellM = recent(ctx.d.div.bearRegular, iD, DV.validity);
  const g = guardDecision({
    weeksBelow: ctx.belowW[iW],
    weeklyRoc: ctx.w.roc[iW],
    dailyDist: ctx.d.distEma50[iD],
    dailyRoc: ctx.d.roc[iD],
    bearDivDaily: regSellM,
  });
  const guardOk = !g.blocked || regSellM;
  const turnOk = !ENGINE_CONFIG.sell.needTurn || turnFreshOk(ctx.d.rsi, iD, ENGINE_CONFIG.sell.turnBars) || regSellM;
  const guard: GuardInfo = {
    ...g,
    blocked: g.blocked && !regSellM ? true : g.blocked,
    weeksBelow: ctx.belowW[iW],
    weeklyRoc: ctx.w.roc[iW],
    turnOk,
  };

  const sellArgs = {
    dailyAt: (i: number) => L("sd", ctx.d, i, sellDailyLayer),
    iD,
    d: ctx.d,
    h4F: ctx.h4,
    i4,
    guardOk,
    turnOk,
    regime: regime.regime,
  };
  const partial = evaluateSellPartial({ daily: sD, h4: s4, h1: s1, ...sellArgs });
  const top = evaluateSellTop({ daily: sD, h4: s4, h1: s1, ...sellArgs });

  return { t, time: ctx.h1.candles[t].closeTime, iD, i4, regime, buy, partial, top, guard };
}

interface Side {
  locked: boolean;
  lastEmit: number;
  lastTier: 0 | 3 | 4;
  lastPx: number;
}

export interface ReplayState {
  buy: Side;
  sell: Side;
}

const newSide = (): Side => ({ locked: false, lastEmit: -1, lastTier: 0, lastPx: NaN });

export const initialState = (): ReplayState => ({ buy: newSide(), sell: newSide() });

/**
 * Máquinas de estado candle a candle (somente passado), regras do Pine v3.3:
 *  - um sinal por ciclo; ciclo termina quando o setup diário < resetMacro OU o preço
 *    anda stepPct% além do último sinal; cooldown de cooldownBars1h entre sinais;
 *  - venda bloqueada durante o ciclo de compra (blockInBuyCycle).
 * Ordem idêntica ao Pine: evento (se ciclo livre) tem prioridade sobre o reset.
 */
export function replay(ctx: Context, from = 0) {
  const events: SignalEvent[] = [];
  const st = initialState();
  const B = ENGINE_CONFIG.buy;
  const S = ENGINE_CONFIG.sell;
  const n = ctx.h1.candles.length;
  let last: Evaluation | null = null;
  for (let t = from; t < n; t++) {
    const ev = evaluateAt(ctx, t);
    if (!ev) continue;
    last = ev;
    const price = ctx.h1.close[t];
    const time = ev.time;

    // ---- BUY ----
    const cdBuy = st.buy.lastEmit < 0 || t - st.buy.lastEmit >= B.cooldownBars1h;
    if (ev.buy.tier > 0 && !st.buy.locked && cdBuy) {
      st.buy.locked = true;
      st.buy.lastEmit = t;
      st.buy.lastTier = ev.buy.tier;
      st.buy.lastPx = price;
      events.push({ kind: ev.buy.tier === 4 ? "BUY4" : "BUY3", t, time, price, score: ev.buy.score });
    } else if (st.buy.locked) {
      const setupLow = ev.buy.dailyMemory < B.resetMacro;
      const stepped = price <= st.buy.lastPx * (1 - B.stepPct / 100);
      if (setupLow || stepped) st.buy.locked = false;
    }

    // ---- SELL (níveis 3/4 do v3.3) ----
    const sellTier: 0 | 3 | 4 = ev.top.tier === 4 ? 4 : ev.partial.tier === 3 ? 3 : 0;
    const cdSell = st.sell.lastEmit < 0 || t - st.sell.lastEmit >= S.cooldownBars1h;
    const blockedByBuy = S.blockInBuyCycle && st.buy.locked;
    if (sellTier > 0 && !st.sell.locked && !blockedByBuy && cdSell) {
      st.sell.locked = true;
      st.sell.lastEmit = t;
      st.sell.lastTier = sellTier;
      st.sell.lastPx = price;
      events.push({ kind: sellTier === 4 ? "SELL_TOP" : "SELL_PARTIAL", t, time, price, score: ev.partial.score });
    } else if (st.sell.locked) {
      const setupLow = ev.partial.dailyMemory < S.resetMacro;
      const stepped = price >= st.sell.lastPx * (1 + S.stepPct / 100);
      if (setupLow || stepped) st.sell.locked = false;
    }
  }
  return { events, state: st, last };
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
    topStatus: "SEM SETUP",
    locks: { buy: false, partial: false, top: false },
    fng: null,
    guard: null,
    ctx: null,
  };
}

/** Análise completa a partir de candles BRUTOS da Binance (fechados). */
export function analyze(raw: { h1: Candle[]; h4: Candle[]; d: Candle[]; w: Candle[] }, now = Date.now()): AnalysisResult {
  const h1 = closedOnly(raw.h1, now);
  const h4 = closedOnly(raw.h4, now);
  const d = closedOnly(raw.d, now);
  const w = closedOnly(raw.w, now);
  const counts = { h1: h1.length, h4: h4.length, d: d.length, w: w.length };
  const M = ENGINE_CONFIG.minIndex;
  if (d.length <= M.daily || h4.length <= M.h4 || h1.length <= M.h1 || w.length <= M.w) {
    return emptyResult(
      `Dados insuficientes: precisamos de ao menos ${M.daily + 1} candles diários (${d.length}), ${M.h4 + 1} de 4H (${h4.length}), ${M.h1 + 1} de 1H (${h1.length}) e ${M.w + 1} semanais (${w.length}).`,
      counts,
    );
  }
  const ctx = buildContext(h1, h4, d, w);
  const { events, state, last } = replay(ctx);
  const t = h1.length - 1;
  if (!last || last.t !== t) {
    return { ...emptyResult("Indicadores ainda sem valores válidos no último candle.", counts), ctx };
  }
  return {
    ready: true,
    counts,
    asOf: last.time,
    price: ctx.h1.close[t],
    evaluation: last,
    events,
    ...deriveStatus(last, state, t),
    locks: { buy: state.buy.locked, partial: state.sell.locked, top: state.sell.locked },
    fng: fearGreed(ctx.d, last.iD),
    guard: last.guard,
    ctx,
  };
}

export function deriveStatus(ev: Evaluation, st: ReplayState, t: number) {
  const B = ENGINE_CONFIG.buy;
  const S = ENGINE_CONFIG.sell;
  const LV = ENGINE_CONFIG.levels;
  let buyStatus: BuyStatus = "SEM OPORTUNIDADE";
  if (st.buy.lastEmit >= 0 && t - st.buy.lastEmit <= B.activeWindowBars1h) {
    buyStatus = st.buy.lastTier === 4 ? "BUY 4 — EXCEPCIONAL" : "BUY 3 — EXTREMO";
  } else if (ev.buy.score >= LV.monitor) buyStatus = "MONITORANDO";

  let partialStatus: PartialStatus = "SEM SETUP";
  if (st.sell.lastEmit >= 0 && t - st.sell.lastEmit <= S.activeWindowBars1h) partialStatus = "SELL PARCIAL CONFIRMADO";
  else if (st.sell.locked) partialStatus = ev.partial.score >= S.monitorFrom ? "MONITORANDO" : "SEM SETUP";
  else if (ev.partial.confirmed) partialStatus = "CONFIRMAÇÃO PENDENTE";
  else if (ev.partial.score >= S.monitorFrom) partialStatus = "MONITORANDO";

  let topStatus: TopStatus = "SEM SETUP";
  if (st.sell.lastEmit >= 0 && st.sell.lastTier === 4 && t - st.sell.lastEmit <= S.activeWindowBars1h) topStatus = "SELL TOPO CONFIRMADO";
  else if (st.sell.locked && st.sell.lastTier === 4) topStatus = ev.top.score >= S.monitorFrom ? "MONITORANDO" : "SEM SETUP";
  else if (ev.top.confirmed) topStatus = "EXAUSTÃO EM FORMAÇÃO";
  else if (ev.top.score >= S.monitorFrom) topStatus = "MONITORANDO";

  return { buyStatus, partialStatus, topStatus };
}

export type { Regime };
