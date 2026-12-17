/**
 * LÓGICA BUY — portagem FIEL do Pine Script "BTC EXTREME BUY SELL SCORE v3.3".
 *
 * Camadas (pesos internos do Pine):
 *  - Diário (setup, com memória de 10 candles): RSI 25 | Dist. EMA50 20 | Drawdown 25 | Bollinger 15 | ROC 15
 *  - 4H (confirmação): RSI 20 | Stochastic 25 | MACD 15 | Volume/candle 20 | Reversão 20
 *  - 1H (gatilho): Stochastic 40 | RSI 30 | Candle 30
 * score = 0.40*memória diária + 0.40*4H + 0.20*1H + bônus divergência regular (8 diária + 10 no 4H)
 * Nível 3: score>=65, setup>=40, 4H>=30, gatilho OK
 * Nível 4: score>=80, setup>=60, 4H>=45, divergência regular (4H ou diária) + gatilho OK
 *
 * Todos os componentes usam apenas candles fechados e índices <= i (sem lookahead).
 */
import { crossDown, crossUp, recent, type Features } from "../indicators";
import { ENGINE_CONFIG } from "./config";
import { anyNaN, fac, layer, pts, winMax, winMin, type Check, type Layer } from "./util";

const C = ENGINE_CONFIG.buy;
const S = ENGINE_CONFIG.stoch;
const DV = ENGINE_CONFIG.div;

/** Espelha o f_scale do Pine: linear de a..b (inverso quando b<a), clamp 0..100. NaN entra, NaN sai. */
export const fs = (x: number, a: number, b: number): number => {
  if (Number.isNaN(x) || a === b) return NaN;
  return Math.max(0, Math.min(100, ((x - a) / (b - a)) * 100));
};

/** RSI composto (componente RSI do Pine): escala de sobrevenda + bônus da divergência oculta (+30). */
export const rsiCompB = (F: Features, i: number, hid: boolean): number => {
  const base = fs(F.rsi[i], ENGINE_CONFIG.rsi.os + 15, ENGINE_CONFIG.rsi.osx);
  if (Number.isNaN(base)) return NaN;
  return Math.max(0, Math.min(100, base + (hid ? DV.hidPoints : 0)));
};

/** Stochastic BUY: cruzamento de alta com %K mínima < 20 nos últimos 3 candles (barssince <= 3). */
export function stBuyActive(F: Features, i: number): boolean {
  for (let j = Math.max(1, i - S.validity + 1); j <= i; j++) {
    if (crossUp(F.stochK, F.stochD, j) && winMin(F.stochK, j - 2, j) < S.os) return true;
  }
  return false;
}

/** Stochastic SELL: cruzamento de baixa com %K máxima > 80 nos últimos 3 candles. */
export function stSellActive(F: Features, i: number): boolean {
  for (let j = Math.max(1, i - S.validity + 1); j <= i; j++) {
    if (crossDown(F.stochK, F.stochD, j) && winMax(F.stochK, j - 2, j) > S.ob) return true;
  }
  return false;
}

/** Candle de reversão (revBuy/revSell) com janela de 2 candles (ta.highest(x, 2)). */
export function revBuyAt(F: Features, i: number): number {
  let m = 0;
  for (let j = Math.max(1, i - 1); j <= i; j++) {
    const v = F.close[j] > F.high[j - 1] ? 100 : F.close[j] > F.open[j] && F.close[j] > F.close[j - 1] ? 60 : 0;
    if (v > m) m = v;
  }
  return m;
}
export function revSellAt(F: Features, i: number): number {
  let m = 0;
  for (let j = Math.max(1, i - 1); j <= i; j++) {
    const v = F.close[j] < F.low[j - 1] ? 100 : F.close[j] < F.open[j] && F.close[j] < F.close[j - 1] ? 60 : 0;
    if (v > m) m = v;
  }
  return m;
}

/** Volume + pavio do candle (candBuy/candSell) com janela de 3 candles. */
function candScore(F: Features, i: number, lower: boolean): number {
  let m = 0;
  for (let j = Math.max(0, i - 2); j <= i; j++) {
    const range = F.high[j] - F.low[j];
    const wick = range > 0 ? (lower ? Math.min(F.open[j], F.close[j]) - F.low[j] : F.high[j] - Math.max(F.open[j], F.close[j])) / range : 0;
    const v = (fs(F.relVol[j], 1, 2) + fs(wick, 0.2, 0.6)) / 2;
    if (!Number.isNaN(v) && v > m) m = v;
  }
  return m;
}

/** SETUP DIÁRIO (contexto) — mercado esticado para baixo. */
export function buyDailyLayer(F: Features, i: number): Layer | null {
  const w = C.weights.daily;
  const r = rsiCompB(F, i, recent(F.div.bullHidden, i, DV.validity));
  const dist = F.distEma50[i];
  const ddPos = -F.drawdown365[i]; // Pine mDD é positivo (queda % da máxima)
  const b = F.pctB[i];
  const roc = F.roc[i];
  if (anyNaN(r, dist, ddPos, b, roc)) return null;
  return layer([
    fac("rsi", "RSI diário em sobrevenda (+divergência oculta)", w.rsi, fs(r, 0, 100) / 100),
    fac("distEma", "Preço abaixo da EMA 50 (desconto)", w.distEma, fs(dist, -5, -25) / 100),
    fac("drawdown", "Queda em relação à máxima de 365 dias", w.drawdown, fs(ddPos, 15, 55) / 100),
    fac("bb", "Preço na banda inferior de Bollinger", w.bb, fs(b, 0.3, -0.05) / 100),
    fac("roc", "ROC(30) negativo acelerando", w.roc, fs(roc, -10, -35) / 100),
  ]);
}

/** CONFIRMACAO 4H — recuperação de momentum. */
export function buyH4Layer(F: Features, i: number): Layer | null {
  const w = C.weights.h4;
  if (i < 5 || anyNaN(F.rsi[i], F.macd[i], F.macdSignal[i], F.macdHist[i], F.macdHist[i - 1])) return null;
  const hid = recent(F.div.bullHidden, i, DV.validity);
  const r = rsiCompB(F, i, hid);
  const act = stBuyActive(F, i);
  const stScore = act ? 100 : fs(F.stochK[i], S.os + 20, S.os - 5) * 0.5;
  const h = F.macdHist;
  const xUp = crossUp(F.macd, F.macdSignal, i);
  const macdC = xUp && F.macd[i] < 0 ? 100 : h[i] < 0 && h[i] > h[i - 1] ? 70 : h[i] < 0 ? 30 : 0;
  const vol = candScore(F, i, true);
  const rev = revBuyAt(F, i);
  if (anyNaN(r, stScore, macdC, vol, rev)) return null;
  return layer([
    fac("rsi", "RSI 4H em zona de recompra do momentum", w.rsi, r / 100),
    fac("stoch", "Stochastic 4H cruzando para cima (<20)", w.stoch, stScore / 100),
    fac("macd", "MACD 4H ganhando força abaixo/negativo", w.macd, macdC / 100),
    fac("volume", "Volume acima da média com pavio de compra", w.volume, vol / 100),
    fac("candle", "Candle de reversão de alta (2 barras)", w.candle, rev / 100),
  ]);
}

/** GATILHO 1H — timing de entrada. */
export function buyH1Layer(F: Features, i: number): Layer | null {
  const w = C.weights.h1;
  if (i < 9 || anyNaN(F.rsi[i], F.rsi[i - 1])) return null;
  const act = stBuyActive(F, i);
  let rec = 0;
  for (let j = Math.max(1, i - ENGINE_CONFIG.stoch.validity + 1); j <= i; j++) {
    const cross = F.rsi[j - 1] <= ENGINE_CONFIG.rsi.os && F.rsi[j] > ENGINE_CONFIG.rsi.os;
    const v = cross ? 100 : F.rsi[j] > F.rsi[j - 1] && winMin(F.rsi, j - 7, j) < ENGINE_CONFIG.rsi.os + 8 ? 60 : 0;
    if (v > rec) rec = v;
  }
  const rev = revBuyAt(F, i);
  if (anyNaN(rec, rev)) return null;
  return layer([
    fac("stoch", "Stochastic 1H cruzando para cima (<20)", w.stoch, act ? 1 : 0),
    fac("rsi", "RSI 1H recuperando da sobrevenda", w.rsi, rec / 100),
    fac("candle", "Candle de reversão de alta (2 barras)", w.candle, rev / 100),
  ]);
}

export interface BuyEval {
  score: number;
  daily: Layer;
  dailyMemory: number;
  h4: Layer;
  h1: Layer;
  setupActive: boolean;
  tier: 0 | 3 | 4;
  checks: Check[];
}

export function evaluateBuy(args: {
  dailyAt: (i: number) => Layer | null;
  iD: number;
  d: Features;
  h4: Layer;
  h1: Layer;
  h4F?: Features;
  i4?: number;
}): BuyEval | null {
  const { dailyAt, iD, d, h4, h1, h4F, i4 } = args;
  const daily = dailyAt(iD);
  if (!daily) return null;
  // Memória do setup (Pine ta.highest(raw, 10)): maior nota diária dos últimos 10 candles fechados.
  let mem = daily.score;
  for (let j = iD - C.memoryBars + 1; j < iD; j++) {
    const l = j >= 0 ? dailyAt(j) : null;
    if (l) mem = Math.max(mem, l.score);
  }
  const regBuyM = recent(d.div.bullRegular, iD, DV.validity);
  const regBuyC = !!h4F && i4 !== undefined && recent(h4F.div.bullRegular, i4, DV.validity);
  const bonus = (regBuyM ? DV.bonusDaily : 0) + (regBuyC ? DV.bonus4h : 0);
  const W = ENGINE_CONFIG.tfWeights;
  const score = Math.round((W.daily * mem + W.h4 * h4.score + W.h1 * h1.score + bonus) * 10) / 10;
  const setupActive = mem >= C.setupMinDaily;
  const stochOk = pts(h1, "stoch") >= w1StochMax(h1);
  const trigOk = stochOk && h1.score >= C.buy3MinH1;

  const checks3: Check[] = [
    { label: `Setup diário armado (nota ≥ ${C.setupMinDaily})`, ok: setupActive },
    { label: `Confirmação 4H ≥ ${C.buy3MinH4}`, ok: h4.score >= C.buy3MinH4 },
    { label: `Gatilho 1H ≥ ${C.buy3MinH1} com cruzamento do Stochastic`, ok: trigOk },
    { label: `Score ≥ ${C.buy3Score}`, ok: score >= C.buy3Score },
  ];
  const checks4: Check[] = [
    { label: `Setup diário forte (≥ ${C.buy4MinDaily})`, ok: mem >= C.buy4MinDaily },
    { label: `Confirmação 4H ≥ ${C.buy4MinH4}`, ok: h4.score >= C.buy4MinH4 },
    { label: "Divergência regular de compra (diária ou 4H)", ok: regBuyM || regBuyC },
    { label: `Score ≥ ${C.buy4Score}`, ok: score >= C.buy4Score },
  ];
  const ok3 = checks3.every((c) => c.ok);
  const ok4 = ok3 && checks4.every((c) => c.ok);
  return {
    score,
    daily,
    dailyMemory: mem,
    h4,
    h1,
    setupActive,
    tier: ok4 ? 4 : ok3 ? 3 : 0,
    checks: [...checks3, ...checks4],
  };
}

/** Máximo do fator "stoch" (40) — o gatilho exige o cruzamento completo. */
function w1StochMax(h1: Layer): number {
  const f = h1.factors.find((x) => x.key === "stoch");
  return f ? f.max : 40;
}
