import { describe, expect, it } from "vitest";
import { bollinger, computeFeatures, drawdownFromHigh, ema, findPivots, macd, roc, rsi, rsiDivergences, sma, stochastic } from "./index";
import { generateHourly, SCENARIOS } from "../synthetic";
import { toDaily } from "../market/aggregate";

const near = (a: number, b: number, d = 0.15) => expect(Math.abs(a - b)).toBeLessThan(d);

describe("indicadores", () => {
  it("SMA e EMA (semente SMA)", () => {
    expect(sma([1, 2, 3, 4], 2).slice(1)).toEqual([1.5, 2.5, 3.5]);
    const e = ema([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3);
    expect(e[1]).toBeNaN();
    expect(e[2]).toBe(2);
    expect(e[3]).toBe(3);
    expect(e[4]).toBe(4);
    expect(ema(new Array(30).fill(5), 10)[29]).toBe(5);
  });

  it("RSI de Wilder bate com a tabela clássica (StockCharts)", () => {
    const c = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64];
    const r = rsi(c, 14);
    near(r[14], 70.53);
    near(r[15], 66.32);
    near(r[16], 66.55);
    near(r[17], 69.41);
    near(r[18], 66.36);
    near(r[19], 57.97);
    expect(r[13]).toBeNaN();
  });

  it("RSI = 100 em alta contínua e 0 em queda contínua", () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up, 14)[29]).toBe(100);
    expect(rsi(up.map((x) => 200 - x), 14)[29]).toBe(0);
  });

  it("MACD = EMA12 − EMA26, histograma = linha − sinal", () => {
    const c = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 5) * 10 + i * 0.3);
    const m = macd(c, 12, 26, 9);
    const e12 = ema(c, 12);
    const e26 = ema(c, 26);
    expect(m.line[25]).toBeCloseTo(e12[25] - e26[25], 10);
    expect(m.line[24]).toBeNaN();
    expect(m.signal[32]).toBeNaN();
    expect(m.signal[33]).not.toBeNaN();
    expect(m.hist[50]).toBeCloseTo(m.line[50] - m.signal[50], 10);
  });

  it("Stochastic 14,1,3", () => {
    const high = Array.from({ length: 20 }, (_, i) => 10 + i);
    const low = high.map((h) => h - 2);
    const close = high.slice();
    const s = stochastic(high, low, close, 14, 1, 3);
    // HH=29, LL=(16-2)=14 → (29-14)/(29-14)=100
    expect(s.k[19]).toBe(100);
    expect(s.d[19]).toBe(100);
    expect(s.k[12]).toBeNaN();
    const flat = stochastic([5, 5, 5, 5], [5, 5, 5, 5], [5, 5, 5, 5], 2, 1, 2);
    expect(flat.k[3]).toBe(50);
  });

  it("Bollinger 20,2 e %B", () => {
    const c = Array.from({ length: 20 }, (_, i) => i + 1);
    const b = bollinger(c, 20, 2);
    expect(b.mid[19]).toBe(10.5);
    near(b.upper[19], 10.5 + 2 * Math.sqrt((20 * 20 - 1) / 12), 1e-9);
    near(b.pctB[19], (20 - b.lower[19]) / (b.upper[19] - b.lower[19]), 1e-9);
    expect(bollinger(new Array(25).fill(7))["pctB"][24]).toBe(0.5);
  });

  it("ROC 30 e Drawdown 365", () => {
    const c = Array.from({ length: 40 }, (_, i) => 100 + i);
    near(roc(c, 30)[30], 30, 1e-9);
    expect(roc(c, 30)[29]).toBeNaN();
    const high = new Array(400).fill(100);
    high[10] = 200;
    const close = new Array(400).fill(100);
    expect(drawdownFromHigh(high, close, 365)[364]).toBe(-50);
    expect(drawdownFromHigh(high, close, 365)[375]).toBe(0);
    expect(drawdownFromHigh(high, close, 365)[363]).toBeNaN();
  });

  it("Pivôs e divergências RSI só aparecem no candle de CONFIRMAÇÃO", () => {
    const low = new Array(30).fill(20);
    low[5] = 10;
    low[15] = 9; // fundo mais baixo
    const high = low.map((l) => l + 3);
    const rsiArr = new Array(30).fill(50);
    rsiArr[5] = 30;
    rsiArr[15] = 40; // RSI mais alto → bullish regular
    const piv = findPivots(low, 2, 2, "low");
    expect(piv.map((p) => p.index)).toContain(5);
    expect(piv.find((p) => p.index === 15)!.confirmIndex).toBe(17);
    const d = rsiDivergences(high, low, rsiArr, 2, 2, 5, 60);
    expect(d.bullRegular[17]).toBe(true);
    expect(d.bullRegular[15]).toBe(false);
    expect(d.bullRegular[16]).toBe(false);
    expect(d.bearRegular.some(Boolean)).toBe(false);
    // oculta: preço fundo mais alto, RSI fundo mais baixo
    const low2 = low.slice();
    low2[15] = 11;
    const rsi2 = rsiArr.slice();
    rsi2[15] = 25;
    const d2 = rsiDivergences(low2.map((l) => l + 3), low2, rsi2, 2, 2, 5, 60);
    expect(d2.bullHidden[17]).toBe(true);
  });

  it("divergência bearish regular nos topos", () => {
    const high = new Array(30).fill(10);
    high[5] = 20;
    high[15] = 25;
    high[5] = 20;
    high[15] = 25;
    const low = high.map((h) => h - 5);
    const r = new Array(30).fill(50);
    r[5] = 80;
    r[15] = 70;
    const d = rsiDivergences(high, low, r, 2, 2, 5, 60);
    expect(d.bearRegular[17]).toBe(true);
  });

  it("PROTEÇÃO CONTRA REPAINT: valores em i não mudam quando chegam candles futuros", () => {
    const h1 = generateHourly([{ days: 500, driftPct: 0.05 }, { days: 100, driftPct: -0.3 }]);
    const daily = toDaily(h1);
    const full = computeFeatures(daily);
    const cut = 450;
    const part = computeFeatures(daily.slice(0, cut));
    const keys = ["rsi", "stochK", "stochD", "macd", "macdSignal", "macdHist", "ema20", "ema50", "ema200", "pctB", "roc", "drawdown365", "distEma50", "relVol"] as const;
    for (const k of keys) {
      for (let i = 0; i < cut; i++) {
        const a = full[k][i];
        const b = part[k][i];
        if (Number.isNaN(a)) expect(b).toBeNaN();
        else expect(b).toBeCloseTo(a, 9);
      }
    }
    for (const k of ["bullRegular", "bullHidden", "bearRegular", "bearHidden"] as const) {
      for (let i = 0; i < cut; i++) expect(part.div[k][i]).toBe(full.div[k][i]);
    }
    for (let i = 0; i < cut; i++) {
      expect(part.structure.breakDown[i]).toBe(full.structure.breakDown[i]);
      expect(part.structure.breakUp[i]).toBe(full.structure.breakUp[i]);
    }
    expect(Object.keys(SCENARIOS).length).toBeGreaterThan(5);
  });
});
