/**
 * Motor de indicadores técnicos (TypeScript puro, sem dependências).
 *
 * Convenções:
 *  - Todas as funções retornam arrays do mesmo tamanho da entrada.
 *  - Posições sem dados suficientes valem NaN (nunca inventamos valores).
 *  - Nenhuma função usa informação futura: o valor em `i` depende somente de índices <= i.
 *    (Pivôs são a exceção documentada: o pivô em `p` só é CONFIRMADO em `p + right`,
 *    e o campo `confirmIndex` deve ser usado para consumir o sinal sem repaint.)
 */
import type { Candle } from "../types";

export const nanArray = (n: number): number[] => new Array<number>(n).fill(NaN);

export function sma(values: number[], period: number): number[] {
  const out = nanArray(values.length);
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    let ok = true;
    for (let j = i - period + 1; j <= i; j++) {
      const v = values[j];
      if (Number.isNaN(v)) {
        ok = false;
        break;
      }
      sum += v;
    }
    if (ok) out[i] = sum / period;
  }
  return out;
}

/** EMA semeada com SMA (mesma convenção do ta.ema do TradingView). */
export function ema(values: number[], period: number): number[] {
  const out = nanArray(values.length);
  let start = values.findIndex((v) => !Number.isNaN(v));
  if (start < 0 || start + period > values.length) return out;
  let seed = 0;
  for (let j = start; j < start + period; j++) seed += values[j];
  seed /= period;
  const k = 2 / (period + 1);
  let prev = seed;
  out[start + period - 1] = seed;
  for (let i = start + period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** RSI de Wilder (RMA). */
export function rsi(close: number[], period = 14): number[] {
  const out = nanArray(close.length);
  if (close.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = close[i] - close[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const calc = () => (avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss));
  out[period] = calc();
  for (let i = period + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = calc();
  }
  return out;
}

export function rollingMax(values: number[], period: number): number[] {
  const out = nanArray(values.length);
  for (let i = period - 1; i < values.length; i++) {
    let m = -Infinity;
    for (let j = i - period + 1; j <= i; j++) m = Math.max(m, values[j]);
    out[i] = m;
  }
  return out;
}

export function rollingMin(values: number[], period: number): number[] {
  const out = nanArray(values.length);
  for (let i = period - 1; i < values.length; i++) {
    let m = Infinity;
    for (let j = i - period + 1; j <= i; j++) m = Math.min(m, values[j]);
    out[i] = m;
  }
  return out;
}

/** Stochastic (kLen, smoothK, dLen). Padrão do app: 14,1,3. */
export function stochastic(high: number[], low: number[], close: number[], kLen = 14, smoothK = 1, dLen = 3) {
  const hh = rollingMax(high, kLen);
  const ll = rollingMin(low, kLen);
  const raw = close.map((c, i) => {
    const range = hh[i] - ll[i];
    if (Number.isNaN(range)) return NaN;
    return range === 0 ? 50 : (100 * (c - ll[i])) / range;
  });
  const k = smoothK > 1 ? sma(raw, smoothK) : raw;
  const d = sma(k, dLen);
  return { k, d };
}

/** MACD (fast, slow, signal). Padrão: 12,26,9. */
export function macd(close: number[], fast = 12, slow = 26, signalLen = 9) {
  const f = ema(close, fast);
  const s = ema(close, slow);
  const line = close.map((_, i) => f[i] - s[i]);
  const signal = ema(line, signalLen);
  const hist = line.map((v, i) => v - signal[i]);
  return { line, signal, hist };
}

/** Bandas de Bollinger (desvio padrão populacional, como o ta.stdev do Pine). */
export function bollinger(close: number[], period = 20, mult = 2) {
  const mid = sma(close, period);
  const upper = nanArray(close.length);
  const lower = nanArray(close.length);
  const pctB = nanArray(close.length);
  for (let i = period - 1; i < close.length; i++) {
    if (Number.isNaN(mid[i])) continue;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (close[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
    const w = upper[i] - lower[i];
    pctB[i] = w === 0 ? 0.5 : (close[i] - lower[i]) / w;
  }
  return { mid, upper, lower, pctB };
}

/** Rate of change em %. Padrão: 30 períodos. */
export function roc(close: number[], period = 30): number[] {
  const out = nanArray(close.length);
  for (let i = period; i < close.length; i++) out[i] = (100 * (close[i] - close[i - period])) / close[i - period];
  return out;
}

/** Drawdown (%, <= 0) do fechamento em relação à máxima dos últimos `period` candles. */
export function drawdownFromHigh(high: number[], close: number[], period = 365): number[] {
  const hh = rollingMax(high, period);
  return close.map((c, i) => (Number.isNaN(hh[i]) ? NaN : (100 * (c - hh[i])) / hh[i]));
}

/** Drawdown (%) do fechamento vs máxima histórica da série carregada (cummax — profundidade REAL de ciclo). */
export function drawdownFromAllTimeHigh(close: number[]): number[] {
  let mx = -Infinity;
  return close.map((c) => {
    if (Number.isNaN(c)) return NaN;
    mx = Math.max(mx, c);
    return mx > 0 ? (100 * (c - mx)) / mx : NaN;
  });
}

/** Distância percentual do preço em relação a uma média. */
export function distancePct(close: number[], avg: number[]): number[] {
  return close.map((c, i) => (Number.isNaN(avg[i]) || avg[i] === 0 ? NaN : (100 * (c - avg[i])) / avg[i]));
}

/** Volume relativo: volume / média móvel simples do volume. */
export function relativeVolume(volume: number[], period = 20): number[] {
  const avg = sma(volume, period);
  return volume.map((v, i) => (Number.isNaN(avg[i]) || avg[i] === 0 ? NaN : v / avg[i]));
}

// ---------------------------------------------------------------------------
// Pivôs e divergências
// ---------------------------------------------------------------------------

export interface Pivot {
  index: number;
  /** índice do candle em que o pivô passa a ser conhecido (index + right). */
  confirmIndex: number;
  value: number;
}

export function findPivots(series: number[], left: number, right: number, kind: "low" | "high"): Pivot[] {
  const res: Pivot[] = [];
  for (let p = left; p < series.length - right; p++) {
    const v = series[p];
    if (Number.isNaN(v)) continue;
    let ok = true;
    for (let j = p - left; j <= p + right && ok; j++) {
      if (j === p) continue;
      const o = series[j];
      if (Number.isNaN(o)) ok = false;
      else if (kind === "low" ? o < v : o > v) ok = false;
      // desempate: empate à esquerda invalida (mantém o primeiro extremo)
      else if (j < p && o === v) ok = false;
    }
    if (ok) res.push({ index: p, confirmIndex: p + right, value: v });
  }
  return res;
}

export interface Divergences {
  bullRegular: boolean[];
  bullHidden: boolean[];
  bearRegular: boolean[];
  bearHidden: boolean[];
}

/**
 * Divergências RSI. Cada flag fica `true` SOMENTE no candle de confirmação do pivô
 * (pivô + right), nunca no candle do pivô — portanto não há repaint.
 *  - Bullish regular: preço faz fundo mais baixo, RSI faz fundo mais alto.
 *  - Bullish oculta : preço faz fundo mais alto, RSI faz fundo mais baixo.
 *  - Bearish regular: preço faz topo mais alto, RSI faz topo mais baixo.
 *  - Bearish oculta : preço faz topo mais baixo, RSI faz topo mais alto.
 */
export function rsiDivergences(
  high: number[],
  low: number[],
  rsiArr: number[],
  left = 5,
  right = 5,
  minBars = 5,
  maxBars = 60,
): Divergences {
  const n = rsiArr.length;
  const mk = () => new Array<boolean>(n).fill(false);
  const res: Divergences = { bullRegular: mk(), bullHidden: mk(), bearRegular: mk(), bearHidden: mk() };
  const lows = findPivots(low, left, right, "low");
  const highs = findPivots(high, left, right, "high");
  for (let k = 1; k < lows.length; k++) {
    const a = lows[k - 1];
    const b = lows[k];
    const gap = b.index - a.index;
    if (gap < minBars || gap > maxBars) continue;
    const ra = rsiArr[a.index];
    const rb = rsiArr[b.index];
    if (Number.isNaN(ra) || Number.isNaN(rb)) continue;
    if (b.value < a.value && rb > ra) res.bullRegular[b.confirmIndex] = true;
    if (b.value > a.value && rb < ra) res.bullHidden[b.confirmIndex] = true;
  }
  for (let k = 1; k < highs.length; k++) {
    const a = highs[k - 1];
    const b = highs[k];
    const gap = b.index - a.index;
    if (gap < minBars || gap > maxBars) continue;
    const ra = rsiArr[a.index];
    const rb = rsiArr[b.index];
    if (Number.isNaN(ra) || Number.isNaN(rb)) continue;
    if (b.value > a.value && rb < ra) res.bearRegular[b.confirmIndex] = true;
    if (b.value < a.value && rb > ra) res.bearHidden[b.confirmIndex] = true;
  }
  return res;
}

/** Algum flag verdadeiro nos últimos `bars` candles (inclui i). */
export function recent(flags: boolean[], i: number, bars: number): boolean {
  for (let j = Math.max(0, i - bars + 1); j <= i; j++) if (flags[j]) return true;
  return false;
}

/** Cruzamento: a cruzou acima de b entre i-1 e i. */
export const crossUp = (a: number[], b: number[], i: number) =>
  i > 0 && a[i - 1] <= b[i - 1] && a[i] > b[i];
export const crossDown = (a: number[], b: number[], i: number) =>
  i > 0 && a[i - 1] >= b[i - 1] && a[i] < b[i];

// ---------------------------------------------------------------------------
// Estrutura (pivôs 3/3) — quebra de fundos e topos
// ---------------------------------------------------------------------------

export function structureFlags(close: number[], high: number[], low: number[], left = 3, right = 3) {
  const n = close.length;
  const pl = findPivots(low, left, right, "low");
  const ph = findPivots(high, left, right, "high");
  const breakDown = new Array<boolean>(n).fill(false);
  const breakUp = new Array<boolean>(n).fill(false);
  const lowerHigh = new Array<boolean>(n).fill(false);
  const lastPivotLow = nanArray(n);
  let a = -1;
  let b = -1;
  for (let i = 0; i < n; i++) {
    while (a + 1 < pl.length && pl[a + 1].confirmIndex <= i) a++;
    while (b + 1 < ph.length && ph[b + 1].confirmIndex <= i) b++;
    if (a >= 0) {
      lastPivotLow[i] = pl[a].value;
      breakDown[i] = close[i] < pl[a].value;
    }
    if (b >= 0) breakUp[i] = close[i] > ph[b].value;
    if (b >= 1) lowerHigh[i] = ph[b].value < ph[b - 1].value;
  }
  return { breakDown, breakUp, lowerHigh, lastPivotLow };
}

// ---------------------------------------------------------------------------
// Pacote de indicadores por timeframe
// ---------------------------------------------------------------------------

export interface Features {
  candles: Candle[];
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  volume: number[];
  rsi: number[];
  stochK: number[];
  stochD: number[];
  macd: number[];
  macdSignal: number[];
  macdHist: number[];
  ema20: number[];
  ema50: number[];
  ema200: number[];
  bbUpper: number[];
  bbLower: number[];
  pctB: number[];
  roc: number[];
  drawdown365: number[];
  /** Drawdown (%) vs máxima histórica DENTRO da janela carregada (diário: ~2,7 anos). */
  drawdownATH: number[];
  distEma50: number[];
  relVol: number[];
  div: Divergences;
  structure: ReturnType<typeof structureFlags>;
}

export function computeFeatures(candles: Candle[]): Features {
  const open = candles.map((c) => c.open);
  const high = candles.map((c) => c.high);
  const low = candles.map((c) => c.low);
  const close = candles.map((c) => c.close);
  const volume = candles.map((c) => c.volume);
  const rsiArr = rsi(close, 14);
  const st = stochastic(high, low, close, 14, 1, 3);
  const m = macd(close, 12, 26, 9);
  const e20 = ema(close, 20);
  const e50 = ema(close, 50);
  const e200 = ema(close, 200);
  const bb = bollinger(close, 20, 2);
  return {
    candles,
    open,
    high,
    low,
    close,
    volume,
    rsi: rsiArr,
    stochK: st.k,
    stochD: st.d,
    macd: m.line,
    macdSignal: m.signal,
    macdHist: m.hist,
    ema20: e20,
    ema50: e50,
    ema200: e200,
    bbUpper: bb.upper,
    bbLower: bb.lower,
    pctB: bb.pctB,
    roc: roc(close, 30),
    drawdown365: drawdownFromHigh(high, close, 365),
    drawdownATH: drawdownFromAllTimeHigh(close),
    distEma50: distancePct(close, e50),
    relVol: relativeVolume(volume, 20),
    div: rsiDivergences(high, low, rsiArr, 5, 5, 5, 60),
    structure: structureFlags(close, high, low, 3, 3),
  };
}
