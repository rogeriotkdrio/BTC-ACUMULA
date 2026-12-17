/**
 * LÓGICA SELL — portagem FIEL do Pine Script "BTC EXTREME BUY SELL SCORE v3.3".
 *
 * SELL único com dois níveis (não dois scores independentes):
 *  - Camada diária (setup, memória 10): RSI 25 | Proximidade da máxima 20 | Dist. EMA50 20 | Bollinger 20 | ROC 15
 *  - Camada 4H (confirmação): RSI 20 | Stochastic 25 | MACD 15 | Volume/candle 20 | Reversão 20
 *  - Camada 1H (gatilho): Stochastic 40 | RSI 30 | Candle 30
 * score = 0.40*memória + 0.40*4H + 0.20*1H + bônus divergência regular (8 diária + 10 no 4H)
 *
 * Nível 3: score>=65 + setup>=40 + 4H>=30 + gatilho (cruzamento + candle de venda)
 *          + VIRADA de momentum diário + GUARDA semanal liberada
 * Nível 4: score>=80 + setup>=60 + 4H>=45 + DIVERGÊNCIA regular obrigatória
 *          + gatilho + virada + guarda
 *
 * As funções evaluateSellPartial/evaluateSellTop mantêm a interface original
 * (compatível com UI/testes) mas avaliam os níveis 3 e 4 do v3.3.
 */
import { recent, type Features } from "../indicators";
import type { Regime } from "../types";
import { ENGINE_CONFIG } from "./config";
import { fs, revSellAt, stSellActive } from "./buy";
import { fac, layer, pts, type Check, type Layer } from "./util";

const C = ENGINE_CONFIG.sell;
const S = ENGINE_CONFIG.stoch;
const DV = ENGINE_CONFIG.div;
const LV = ENGINE_CONFIG.levels;
const F = ENGINE_CONFIG.filters;

/** RSI composto de venda: escala de sobrecompra + divergência oculta (+30). */
const rsiCompS = (Ft: Features, i: number, hid: boolean): number => {
  const base = fs(Ft.rsi[i], ENGINE_CONFIG.rsi.ob - 15, ENGINE_CONFIG.rsi.obx);
  if (Number.isNaN(base)) return NaN;
  return Math.max(0, Math.min(100, base + (hid ? DV.hidPoints : 0)));
};

/** SETUP DIÁRIO — extensão para cima com risco de reversão. */
export function sellDailyLayer(Ft: Features, i: number): Layer | null {
  const w = C.weights.daily;
  const r = rsiCompS(Ft, i, recent(Ft.div.bearHidden, i, DV.validity));
  const ddPos = -Ft.drawdown365[i]; // distância % da máxima de 365 dias (Pine mDD)
  const dist = Ft.distEma50[i];
  const b = Ft.pctB[i];
  const roc = Ft.roc[i];
  if (anyNaNX(r, ddPos, dist, b, roc)) return null;
  return layer([
    fac("rsi", "RSI diário em sobrecompra (+divergência oculta)", w.rsi, r / 100),
    fac("proxMax", "Preço próximo da máxima de 365 dias", w.proxMax, fs(ddPos, 12, 1) / 100),
    fac("distEma", "Preço esticado acima da EMA 50", w.distEma, fs(dist, 5, 30) / 100),
    fac("bb", "Preço na banda superior de Bollinger", w.bb, fs(b, 0.8, 1.05) / 100),
    fac("roc", "ROC(30) positivo (alta acelerada)", w.roc, fs(roc, 8, 40) / 100),
  ]);
}

/** CONFIRMACAO 4H — perda de momentum da alta. */
export function sellH4Layer(Ft: Features, i: number): Layer | null {
  const w = C.weights.h4;
  if (i < 5 || anyNaNX(Ft.rsi[i], Ft.macd[i], Ft.macdSignal[i], Ft.macdHist[i], Ft.macdHist[i - 1])) return null;
  const hid = recent(Ft.div.bearHidden, i, DV.validity);
  const r = rsiCompS(Ft, i, hid);
  const act = stSellActive(Ft, i);
  const stScore = act ? 100 : fs(Ft.stochK[i], S.ob - 20, S.ob + 5) * 0.5;
  const h = Ft.macdHist;
  const xDn = i > 0 && Ft.macd[i - 1] >= Ft.macdSignal[i - 1] && Ft.macd[i] < Ft.macdSignal[i];
  const macdC = xDn && Ft.macd[i] > 0 ? 100 : h[i] > 0 && h[i] < h[i - 1] ? 70 : h[i] > 0 ? 30 : 0;
  let vol = 0;
  for (let j = Math.max(0, i - 2); j <= i; j++) {
    const range = Ft.high[j] - Ft.low[j];
    const upWick = range > 0 ? (Ft.high[j] - Math.max(Ft.open[j], Ft.close[j])) / range : 0;
    const v = (fs(Ft.relVol[j], 1, 2) + fs(upWick, 0.2, 0.6)) / 2;
    if (!Number.isNaN(v) && v > vol) vol = v;
  }
  const rev = revSellAt(Ft, i);
  if (anyNaNX(r, stScore, macdC, vol, rev)) return null;
  return layer([
    fac("rsi", "RSI 4H em sobrecompra perdendo força", w.rsi, r / 100),
    fac("stoch", "Stochastic 4H cruzando para baixo (>80)", w.stoch, stScore / 100),
    fac("macd", "MACD 4H perdendo força", w.macd, macdC / 100),
    fac("volume", "Volume alto com pavio de venda", w.volume, vol / 100),
    fac("candle", "Candle de reversão de baixa (2 barras)", w.candle, rev / 100),
  ]);
}

/** GATILHO 1H — execução. */
export function sellH1Layer(Ft: Features, i: number): Layer | null {
  const w = C.weights.h1;
  if (i < 9 || anyNaNX(Ft.rsi[i], Ft.rsi[i - 1])) return null;
  const act = stSellActive(Ft, i);
  let rec = 0;
  for (let j = Math.max(1, i - S.validity + 1); j <= i; j++) {
    const cross = Ft.rsi[j - 1] >= ENGINE_CONFIG.rsi.ob && Ft.rsi[j] < ENGINE_CONFIG.rsi.ob;
    const v = cross ? 100 : Ft.rsi[j] < Ft.rsi[j - 1] && winMax8(Ft.rsi, j) > ENGINE_CONFIG.rsi.ob - 8 ? 60 : 0;
    if (v > rec) rec = v;
  }
  const rev = revSellAt(Ft, i);
  if (anyNaNX(rec, rev)) return null;
  return layer([
    fac("stoch", "Stochastic 1H cruzando para baixo (>80)", w.stoch, act ? 1 : 0),
    fac("rsi", "RSI 1H perdendo a sobrecompra", w.rsi, rec / 100),
    fac("candle", "Candle de venda confirmado (exigido)", w.candle, rev / 100),
  ]);
}

function winMax8(a: number[], j: number): number {
  let m = -Infinity;
  for (let k = Math.max(0, j - 7); k <= j; k++) if (!Number.isNaN(a[k])) m = Math.max(m, a[k]);
  return m;
}
const anyNaNX = (...v: number[]) => v.some((x) => Number.isNaN(x) || x === undefined);

export interface SellEval {
  score: number;
  daily: Layer;
  dailyMemory: number;
  h4: Layer;
  h1: Layer;
  checks: Check[];
  /** Todos os filtros do nível satisfeitos. */
  confirmed: boolean;
  evidence?: number;
  tier: 0 | 3 | 4;
}

interface SellArgs {
  daily: Layer;
  h4: Layer;
  h1: Layer;
  /** Contexto v3.3 (presente quando chamado pelo engine; opcional em testes legados). */
  dailyAt?: (i: number) => Layer | null;
  iD?: number;
  d?: Features;
  h4F?: Features;
  i4?: number;
  /** true = guarda semanal liberada e virada ok; default true (compat/testes). */
  guardOk?: boolean;
  turnOk?: boolean;
  /** Compat: ignorados (o v3.3 não usa regime/pullback como filtro). */
  regime?: Regime;
  pullbackPct?: number;
  pullback60Pct?: number;
}

/** Monta o score + memória + flags comuns e devolve as checagens do nível pedido. */
function evaluate(args: SellArgs, level: 3 | 4): SellEval {
  const { daily, h4, h1 } = args;
  // Compat/testes: sem contexto v3.3 completo, memória = nota atual e flags livres.
  const dailyAt = args.dailyAt ?? (() => daily);
  const iD = args.iD ?? 0;
  const d = args.d;
  const h4F = args.h4F;
  const i4 = args.i4 ?? 0;
  const guardOk = args.guardOk ?? true;
  const turnOk = args.turnOk ?? true;

  let mem = daily.score;
  for (let j = iD - C.memoryBars + 1; j < iD; j++) {
    const l = j >= 0 ? dailyAt(j) : null;
    if (l) mem = Math.max(mem, l.score);
  }
  const regSellM = !!d && recent(d.div.bearRegular, iD, DV.validity);
  const regSellC = !!h4F && recent(h4F.div.bearRegular, i4, DV.validity);
  const bonus = (regSellM ? DV.bonusDaily : 0) + (regSellC ? DV.bonus4h : 0);
  const W = ENGINE_CONFIG.tfWeights;
  const score = Math.round((W.daily * mem + W.h4 * h4.score + W.h1 * h1.score + bonus) * 10) / 10;

  const stochF = h1.factors.find((x) => x.key === "stoch");
  const candleF = h1.factors.find((x) => x.key === "candle");
  const stochOk = !!stochF && stochF.points >= stochF.max;
  const candleOk = !C.needCandle || (!!candleF && candleF.points >= candleF.max * 0.6); // revSell >= 60
  const trigOk = stochOk && h1.score >= F.trigMin && candleOk;
  const evidence = daily.factors.filter((x) => x.points >= x.max * 0.5).length;

  const common: Check[] = [
    { label: `Setup diário ≥ ${level === 4 ? C.minDaily4 : C.setupMinDaily} (memória ${C.memoryBars})`, ok: mem >= (level === 4 ? C.minDaily4 : C.setupMinDaily) },
    { label: `Confirmação 4H ≥ ${level === 4 ? C.minH44 : C.minH4}`, ok: h4.score >= (level === 4 ? C.minH44 : C.minH4) },
    { label: "Gatilho 1H: cruzamento do Stochastic + candle de venda + ≥ trigMin", ok: trigOk },
    { label: "Virada de momentum diário (RSI caindo) ou divergência regular diária", ok: turnOk },
    { label: "Guarda de tendência semanal: liberada", ok: guardOk },
    { label: `Score ≥ ${level === 4 ? LV.exceptional : LV.extreme}`, ok: score >= (level === 4 ? LV.exceptional : LV.extreme) },
  ];
  const checks: Check[] =
    level === 4
      ? [...common, { label: "Divergência regular de venda (diária ou 4H) obrigatória", ok: regSellM || regSellC }]
      : common;
  const confirmed = checks.every((c) => c.ok);
  return {
    score,
    daily,
    dailyMemory: mem,
    h4,
    h1,
    checks,
    confirmed,
    evidence,
    tier: confirmed ? level : 0,
  };
}

/** Nível 3 — SELL EXTREMO (interface original mantida). */
export function evaluateSellPartial(args: SellArgs): SellEval {
  return evaluate(args, 3);
}

/** Nível 4 — SELL EXCEPCIONAL (interface original mantida). */
export function evaluateSellTop(args: SellArgs): SellEval {
  return evaluate(args, 4);
}
