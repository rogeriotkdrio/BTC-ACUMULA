/**
 * LÓGICA BUY — estrutura inspirada no BTC EXTREME BUY SELL SCORE v3.1.
 *
 * ⚠ O Pine Script original não foi fornecido. Esta implementação reproduz a ARQUITETURA descrita
 * (RSI + Stochastic, divergências bullish regulares/ocultas, setup diário com memória,
 * confirmação 4H, gatilho 1H, score ponderado, BUY 3 / BUY 4, ciclo anti-repetição), mas os pesos
 * numéricos são provisórios e NÃO foram validados contra o TradingView.
 * Este módulo está isolado para ser substituído por uma portagem fiel do Pine.
 *
 * Todas as funções usam apenas candles fechados e índices <= i (sem lookahead).
 */
import { crossUp, recent, type Features } from "../indicators";
import { ENGINE_CONFIG } from "./config";
import { anyNaN, fac, layer, winMin, type Check, type Layer } from "./util";

const C = ENGINE_CONFIG.buy;

/** CONTEXTO DIÁRIO — mercado esticado para baixo / fraqueza de preço. */
export function buyDailyLayer(F: Features, i: number): Layer | null {
  const w = C.weights.daily;
  const r = F.rsi[i];
  const k = F.stochK[i];
  const dd = F.drawdown365[i];
  const dist = F.distEma50[i];
  const b = F.pctB[i];
  if (anyNaN(r, k, dd, dist, b)) return null;
  return layer([
    fac("rsi", "RSI diário em região de sobrevenda", w.rsi, r <= 30 ? 1 : r <= 35 ? 0.8 : r <= 40 ? 0.5 : r <= 45 ? 0.2 : 0),
    fac("stoch", "Stochastic diário baixo", w.stoch, k < 20 ? 1 : k < 30 ? 0.5 : 0),
    fac("drawdown", "Queda em relação à máxima de 365 dias", w.drawdown, dd <= -30 ? 1 : dd <= -20 ? 0.7 : dd <= -10 ? 0.35 : 0),
    fac("distEma", "Preço abaixo da média de 50 dias", w.distEma, dist < -10 ? 1 : dist < -5 ? 0.5 : 0),
    fac("bb", "Preço na banda inferior de Bollinger", w.bb, b < 0.1 ? 1 : b < 0.2 ? 0.5 : 0),
    fac(
      "div",
      "Divergência de alta no RSI diário",
      w.divRegular,
      recent(F.div.bullRegular, i, 10) ? 1 : recent(F.div.bullHidden, i, 10) ? w.divHidden / w.divRegular : 0,
    ),
  ]);
}

/** CONFIRMAÇÃO 4H — recuperação de momentum. */
export function buyH4Layer(F: Features, i: number): Layer | null {
  const w = C.weights.h4;
  if (i < 8 || anyNaN(F.rsi[i], F.rsi[i - 1], F.macdHist[i], F.macdHist[i - 1], F.ema20[i], F.stochK[i])) return null;
  const minRsi = winMin(F.rsi, i - 5, i);
  const rsiTurn = F.rsi[i] > F.rsi[i - 1] && minRsi < 40;
  let stochCross = false;
  for (let j = i - 2; j <= i; j++) if (crossUp(F.stochK, F.stochD, j) && F.stochK[j] < 35) stochCross = true;
  const h = F.macdHist;
  const macdOk = h[i] > h[i - 1] && (h[i] < 0 || h[i - 1] < 0);
  const volOk = F.relVol[i] > 1.2 && F.close[i] > F.open[i];
  return layer([
    fac("rsi", "RSI 4H virando para cima em zona baixa", w.rsi, rsiTurn ? (minRsi < 35 ? 1 : 0.6) : 0),
    fac("stoch", "Stochastic 4H cruzando para cima", w.stoch, stochCross ? 1 : 0),
    fac("macd", "MACD 4H ganhando força", w.macd, macdOk ? 1 : 0),
    fac("ema", "Preço recuperou a média de 20 períodos (4H)", w.ema, F.close[i] > F.ema20[i] ? 1 : 0),
    fac(
      "div",
      "Divergência de alta no RSI 4H",
      w.divRegular,
      recent(F.div.bullRegular, i, 12) ? 1 : recent(F.div.bullHidden, i, 12) ? w.divHidden / w.divRegular : 0,
    ),
    fac("volume", "Volume acima da média em candle de alta", w.volume, volOk ? 1 : 0),
  ]);
}

/** GATILHO 1H — timing de entrada. */
export function buyH1Layer(F: Features, i: number): Layer | null {
  const w = C.weights.h1;
  if (i < 8 || anyNaN(F.rsi[i], F.rsi[i - 1], F.macdHist[i], F.macdHist[i - 1], F.macdHist[i - 2], F.stochK[i])) return null;
  let stochCross = false;
  for (let j = i - 2; j <= i; j++) if (crossUp(F.stochK, F.stochD, j) && F.stochK[j] < 35) stochCross = true;
  const rsiOk = F.rsi[i] > F.rsi[i - 1] && winMin(F.rsi, i - 5, i) < 40;
  const h = F.macdHist;
  const macdOk = h[i] > h[i - 1] && h[i - 1] > h[i - 2];
  const candleOk = F.close[i] > F.open[i] && F.close[i] > F.high[i - 1];
  return layer([
    fac("stoch", "Stochastic 1H cruzando para cima", w.stoch, stochCross ? 1 : 0),
    fac("rsi", "RSI 1H recuperando", w.rsi, rsiOk ? 1 : 0),
    fac("macd", "MACD 1H acelerando", w.macd, macdOk ? 1 : 0),
    fac("candle", "Candle 1H de confirmação de alta", w.candle, candleOk ? 1 : 0),
    fac("div", "Divergência de alta no RSI 1H", w.div, recent(F.div.bullRegular, i, 12) || recent(F.div.bullHidden, i, 12) ? 1 : 0),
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
}): BuyEval | null {
  const { dailyAt, iD, d, h4, h1 } = args;
  const daily = dailyAt(iD);
  if (!daily) return null;
  // Setup diário COM MEMÓRIA: maior nota diária nos últimos N candles diários fechados.
  let mem = daily.score;
  for (let j = iD - C.memoryBars + 1; j < iD; j++) {
    const l = dailyAt(j);
    if (l) mem = Math.max(mem, l.score);
  }
  const W = ENGINE_CONFIG.tfWeights;
  const score = Math.round((W.daily * mem + W.h4 * h4.score + W.h1 * h1.score) * 10) / 10;
  const setupActive = mem >= C.setupMinDaily;
  const minRsi5 = Math.min(...[0, 1, 2, 3, 4].map((o) => d.rsi[iD - o]).filter((x) => !Number.isNaN(x)));
  const strongDaily = minRsi5 <= C.buy4MaxDailyRsi && (recent(d.div.bullRegular, iD, 10) || d.drawdown365[iD] <= C.buy4DrawdownPct);

  const buy3Checks: Check[] = [
    { label: `Setup diário armado (nota ≥ ${C.setupMinDaily})`, ok: setupActive },
    { label: `Confirmação 4H ≥ ${C.buy3MinH4}`, ok: h4.score >= C.buy3MinH4 },
    { label: `Gatilho 1H ≥ ${C.buy3MinH1}`, ok: h1.score >= C.buy3MinH1 },
    { label: `Score ≥ ${C.buy3Score}`, ok: score >= C.buy3Score },
  ];
  const buy4Checks: Check[] = [
    { label: `Setup diário forte (≥ ${C.buy4MinDaily})`, ok: mem >= C.buy4MinDaily },
    { label: `Confirmação 4H ≥ ${C.buy4MinH4}`, ok: h4.score >= C.buy4MinH4 },
    { label: `Gatilho 1H ≥ ${C.buy4MinH1}`, ok: h1.score >= C.buy4MinH1 },
    { label: `Exaustão diária (RSI ≤ ${C.buy4MaxDailyRsi} + divergência ou queda ≥ 25%)`, ok: strongDaily },
    { label: `Score ≥ ${C.buy4Score}`, ok: score >= C.buy4Score },
  ];
  const ok3 = buy3Checks.every((c) => c.ok);
  const ok4 = ok3 && buy4Checks.every((c) => c.ok);
  return {
    score,
    daily,
    dailyMemory: mem,
    h4,
    h1,
    setupActive,
    tier: ok4 ? 4 : ok3 ? 3 : 0,
    checks: [...buy3Checks, ...buy4Checks],
  };
}
