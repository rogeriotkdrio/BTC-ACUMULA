import { describe, expect, it } from "vitest";
import { generateHourly, SCENARIOS } from "../synthetic";
import { to4h, toDaily, toWeekly } from "../market/aggregate";
import { ENGINE_CONFIG } from "./config";
import { analyze, buildContext, evaluateAt, regimeAt, replay, type SignalEvent } from "./engine";
import { belowCountFromDist, guardDecision } from "./guard";
import { evaluateSellPartial } from "./sell";
import { fac, layer } from "./util";

const run = (name: string) => {
  const h1 = generateHourly(SCENARIOS[name]);
  const d = toDaily(h1);
  const ctx = buildContext(h1, to4h(h1), d, toWeekly(d));
  const { events } = replay(ctx);
  const count = (k: string) => events.filter((e) => e.kind === k).length;
  return { h1, ctx, events, count, endRegime: regimeAt(ctx, ctx.d.close.length - 1)?.regime };
};

const cache: Record<string, ReturnType<typeof run>> = {};
const get = (n: string) => (cache[n] ??= run(n));

describe("cenários históricos sintéticos (regressão do comportamento SELL — v3.3)", () => {
  it("bull market forte: guarda semanal BLOQUEADA no fim e nenhum SELL_TOP", () => {
    const r = get("bullStrong");
    expect(r.endRegime).toBe("BULL");
    expect(r.count("SELL_TOP")).toBe(0);
    expect(r.count("SELL_PARTIAL")).toBeLessThanOrEqual(4);
    const ev = evaluateAt(r.ctx, r.h1.length - 1);
    expect(ev?.guard.blocked).toBe(true);
  });
  it("correções dentro de bull: guarda segue bloqueada e nenhum SELL_TOP", () => {
    const r = get("bullWithCorrections");
    expect(r.count("SELL_TOP")).toBe(0);
    expect(r.count("SELL_PARTIAL")).toBeLessThanOrEqual(4);
    const ev = evaluateAt(r.ctx, r.h1.length - 1);
    expect(ev?.guard.trendDown).toBe(false);
  });
  it("lateral e transição: SELL TOPO ausente", () => {
    expect(get("sideways").count("SELL_TOP")).toBe(0);
    expect(get("transition").count("SELL_TOP")).toBe(0);
  });
  it("topo de ciclo: SELL_TOP só depois do topo de preço (quando emitido)", () => {
    const r = get("cycleTop");
    const tops = r.events.filter((e) => e.kind === "SELL_TOP");
    expect(tops.length).toBeGreaterThanOrEqual(1);
    expect(tops.length).toBeLessThanOrEqual(2);
    let pk = 0;
    r.ctx.d.high.forEach((h, i) => {
      if (h > r.ctx.d.high[pk]) pk = i;
    });
    expect(tops[0].t / 24).toBeGreaterThanOrEqual(pk);
  });
  it("bear market: regime BEAR no fim, guarda LIBERADA e nenhum SELL_TOP", () => {
    const r = get("bear");
    expect(r.endRegime).toBe("BEAR");
    expect(r.count("SELL_TOP")).toBe(0);
    const ev = evaluateAt(r.ctx, r.h1.length - 1);
    expect(ev?.guard.blocked).toBe(false);
    expect(ev?.guard.trendDown).toBe(true);
  });
});

describe("proteção contra sinais repetidos e filtros obrigatórios", () => {
  const gapOk = (events: SignalEvent[], kind: string, min: number) => {
    const ts = events.filter((e) => e.kind === kind).map((e) => e.t);
    for (let i = 1; i < ts.length; i++) expect(ts[i] - ts[i - 1]).toBeGreaterThanOrEqual(min);
  };
  it("respeita o cooldown entre sinais do mesmo tipo (12 barras de 1H)", () => {
    const cd = ENGINE_CONFIG.buy.cooldownBars1h;
    for (const n of Object.keys(SCENARIOS)) {
      const r = get(n);
      gapOk(r.events, "SELL_PARTIAL", cd);
      gapOk(r.events, "SELL_TOP", cd);
      gapOk(r.events, "BUY3", cd);
      gapOk(r.events, "BUY4", cd);
    }
  });
  it("todo sinal emitido satisfaz TODOS os filtros obrigatórios no candle de emissão", () => {
    for (const n of Object.keys(SCENARIOS)) {
      const r = get(n);
      for (const e of r.events) {
        const ev = evaluateAt(r.ctx, e.t)!;
        if (e.kind === "SELL_PARTIAL") expect(ev.partial.checks.every((c) => c.ok)).toBe(true);
        if (e.kind === "SELL_TOP") expect(ev.top.checks.every((c) => c.ok)).toBe(true);
        if (e.kind === "BUY3") expect(ev.buy.tier).toBeGreaterThanOrEqual(3);
        if (e.kind === "BUY4") expect(ev.buy.tier).toBe(4);
        if (e.kind === "SELL_PARTIAL") expect(ev.partial.score).toBeGreaterThanOrEqual(ENGINE_CONFIG.sell.threshold);
        if (e.kind === "SELL_TOP") expect(ev.top.score).toBeGreaterThanOrEqual(ENGINE_CONFIG.sell.threshold4);
      }
    }
  });
  it("Stochastic isolado nunca gera SELL nível 3 (mesmo com score alto)", () => {
    const daily = layer([fac("rsi", "x", 25, 1), fac("proxMax", "x", 20, 1), fac("distEma", "x", 20, 1), fac("bb", "x", 20, 1), fac("roc", "x", 15, 1)]);
    const h4 = layer([fac("rsi", "x", 20, 1), fac("stoch", "x", 25, 1), fac("macd", "x", 15, 1), fac("volume", "x", 20, 1), fac("candle", "x", 20, 1)]);
    const h1 = layer([fac("stoch", "x", 40, 1), fac("rsi", "x", 30, 0), fac("candle", "x", 30, 0)]);
    const r = evaluateSellPartial({ daily, h4, h1, regime: "TRANSICAO", pullbackPct: 20 });
    expect(r.score).toBeGreaterThanOrEqual(65);
    expect(r.confirmed).toBe(false); // exige candle de venda no gatilho
  });
  it("nível 4 não é gerado automaticamente pelo nível 3", () => {
    const r = get("bullStrong");
    const withPartial = r.events.find((e) => e.kind === "SELL_PARTIAL");
    if (withPartial) {
      const ev = evaluateAt(r.ctx, withPartial.t)!;
      expect(ev.partial.confirmed).toBe(true);
      expect(ev.top.confirmed).toBe(false);
    } else {
      expect(r.count("SELL_TOP")).toBe(0);
    }
  });
});

describe("sem lookahead / sem repaint no motor", () => {
  it("avaliação em t é idêntica com ou sem candles futuros", () => {
    const h1 = generateHourly(SCENARIOS.bullWithCorrections);
    const dAll = toDaily(h1);
    const full = buildContext(h1, to4h(h1), dAll, toWeekly(dAll));
    const cut = 24 * 520 + 7;
    const h1c = h1.slice(0, cut);
    const dPart = toDaily(h1c);
    const part = buildContext(h1c, to4h(h1c), dPart, toWeekly(dPart));
    for (const t of [24 * 410, 24 * 450 + 5, 24 * 497, 24 * 505 + 11, cut - 1]) {
      const a = evaluateAt(full, t)!;
      const b = evaluateAt(part, t)!;
      expect(b.buy.score).toBeCloseTo(a.buy.score, 9);
      expect(b.partial.score).toBeCloseTo(a.partial.score, 9);
      expect(b.top.score).toBeCloseTo(a.top.score, 9);
      expect(b.guard.blocked).toBe(a.guard.blocked);
      expect(b.regime.regime).toBe(a.regime.regime);
    }
  });
  it("analyze() descarta o candle em formação", () => {
    const h1 = generateHourly(SCENARIOS.bullStrong);
    const d = toDaily(h1);
    const last = h1[h1.length - 1];
    const now = last.closeTime - 1000;
    const res = analyze({ h1, h4: to4h(h1), d, w: toWeekly(d) }, now);
    expect(res.counts.h1).toBe(h1.length - 1);
  });
  it("sem dados suficientes: análise indisponível e nenhum sinal", () => {
    const h1 = generateHourly([{ days: 30, driftPct: 0.1 }]);
    const d = toDaily(h1);
    const res = analyze({ h1, h4: to4h(h1), d, w: toWeekly(d) }, Date.now() + 1e12);
    expect(res.ready).toBe(false);
    expect(res.events).toHaveLength(0);
    expect(res.buyStatus).toBe("SEM OPORTUNIDADE");
  });
});

describe("guarda de tendência semanal (v3.3)", () => {
  it("belowCountFromDist conta estilo barssince (0 quando acima)", () => {
    expect(belowCountFromDist([5, 2, -1, -2, 3, -4])).toEqual([0, 0, 1, 2, 0, 1]);
    expect(belowCountFromDist([NaN, -1])).toEqual([NaN, 1]);
  });
  it("decisão: alta forte bloqueia; tendência quebrada libera; calor bloqueia; divergência excepciona", () => {
    const base = { weeksBelow: 0, weeklyRoc: 20, dailyDist: 12, dailyRoc: 30, bearDivDaily: false };
    expect(guardDecision(base).blocked).toBe(true);
    const down = guardDecision({ weeksBelow: 3, weeklyRoc: -10, dailyDist: -5, dailyRoc: -20, bearDivDaily: false });
    expect(down.blocked).toBe(false);
    expect(down.trendDown).toBe(true);
    const heat = guardDecision({ weeksBelow: 3, weeklyRoc: -10, dailyDist: 10, dailyRoc: 20, bearDivDaily: false });
    expect(heat.blocked).toBe(true);
    expect(heat.heat).toBe(true);
    const div = guardDecision({ ...base, bearDivDaily: true });
    expect(div.blocked).toBe(true);
    expect(div.releasedByDiv).toBe(true);
    const off = guardDecision(base, { ...ENGINE_CONFIG.guard, on: false });
    expect(off.blocked).toBe(false);
  });
  it("semanas abaixo da EMA50 com ROC semanal negativo liberam a venda", () => {
    const rel = guardDecision({ weeksBelow: 2, weeklyRoc: -5, dailyDist: -3, dailyRoc: -8, bearDivDaily: false });
    expect(rel.blocked).toBe(false);
    expect(rel.trendDown).toBe(true);
  });
});

describe("regime e BUY", () => {
  it("BUY em bear market sobrevendido: scores dentro de 0..100 e tiers coerentes", () => {
    const r = get("bear");
    for (let t = 24 * 420; t < r.h1.length; t += 37) {
      const ev = evaluateAt(r.ctx, t);
      if (!ev) continue;
      for (const s of [ev.buy.score, ev.partial.score, ev.top.score]) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100);
      }
      if (ev.buy.tier === 4) expect(ev.buy.score).toBeGreaterThanOrEqual(ENGINE_CONFIG.buy.buy4Score);
      if (ev.buy.tier === 3) expect(ev.buy.score).toBeGreaterThanOrEqual(ENGINE_CONFIG.buy.buy3Score);
    }
    expect(r.count("BUY3") + r.count("BUY4")).toBeGreaterThan(0);
  });
  it("pesos multi-timeframe somam 100%", () => {
    const w = ENGINE_CONFIG.tfWeights;
    expect(w.daily + w.h4 + w.h1).toBeCloseTo(1, 10);
  });
});
