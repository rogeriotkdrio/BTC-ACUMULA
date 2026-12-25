import { describe, expect, it } from "vitest";
import {
  breakerPrice,
  buildLadder,
  computeView,
  newShadowState,
  planAlerts,
  stepShadow,
  weightedAvg,
  type ShadowState,
  type StepInput,
} from "./colheita";
import type { Candle } from "./types";

const C = (o: number, h: number, l: number, c: number, t = 0): Candle => ({
  openTime: t,
  closeTime: t + 3_599_999,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: 1,
});

const flat = (t = 0): Candle => C(100, 100.5, 99.5, 100, t);

const inp = (p: Partial<StepInput> = {}): StepInput => ({
  now: 1_000_000,
  closed: flat(),
  forming: flat(),
  livePrice: 100,
  rsiClosed: 50,
  bbuClosed: 110,
  bblClosed: 90,
  ema20: 99,
  ret24h: 1,
  ...p,
});

const run = (st: ShadowState, ...inputs: StepInput[]): ShadowState => {
  let cur = st;
  for (const i of inputs) cur = stepShadow(cur, i).state;
  return cur;
};

describe("escada ponderada", () => {
  it("monta 4 camadas com pesos/offsets da spec (long espelha short)", () => {
    const L = buildLadder(100, "LONG");
    const S = buildLadder(100, "SHORT");
    L.forEach((r, i) => expect(r.price).toBeCloseTo([100, 98.5, 96.5, 94][i], 8));
    S.forEach((r, i) => expect(r.price).toBeCloseTo([100, 101.5, 103.5, 106][i], 8));
    L.forEach((r, i) => expect(r.margin).toBeCloseTo([20, 35, 55, 90][i], 8));
    expect(L.reduce((a, r) => a + r.weightPct, 0)).toBeCloseTo(100, 6);
    for (const r of L) expect(r.qty).toBeCloseTo(r.notional / r.price, 10);
  });

  it("médio projetado com escada cheia fica ~3,97% abaixo do gatilho (long)", () => {
    const avg = weightedAvg(buildLadder(100, "LONG"));
    expect((avg / 100 - 1) * 100).toBeCloseTo(-3.9709, 2);
  });

  it("disjuntor a ±8,5% da camada 1", () => {
    expect(breakerPrice(100, "LONG")).toBeCloseTo(91.5, 8);
    expect(breakerPrice(100, "SHORT")).toBeCloseTo(108.5, 8);
  });
});

describe("simulador-sombra: colheita via EMA20", () => {
  const opened = run(
    newShadowState(),
    inp({ closed: C(100, 101, 94.5, 95), forming: C(95, 95.5, 94.8, 95.1), rsiClosed: 16, bblClosed: 96, livePrice: 95.1 }),
  );
  const filled = run(
    opened,
    inp({ closed: C(95.1, 96, 92, 95.1), forming: C(95.1, 96, 88.5, 89), livePrice: 89, rsiClosed: 20 }),
  );

  it("abre ciclo LONG com camada 1 a mercado", () => {
    expect(opened.cycle).not.toBeNull();
    expect(opened.cycle?.side).toBe("LONG");
    expect(opened.cycle?.layers[0].filled).toBe(true);
    expect(opened.cycle?.layers[1].filled).toBe(false);
    expect(opened.cycle?.breaker).toBeCloseTo(95 * 0.915, 8);
    expect(opened.armed.LONG).toBe(false);
  });

  it("preenche todas as camadas no intrabar e calcula o médio harmônico", () => {
    expect(filled.cycle?.layers.every((L) => L.filled)).toBe(true);
    expect(filled.cycle?.avgPrice).toBeCloseTo(91.2294, 2);
    expect(filled.cycle?.filledQty).toBeCloseTo(10.9616, 3);
  });

  it("fecha por toque na EMA20 com ganho modesto (< ativação do trailing)", () => {
    const done = run(
      filled,
      inp({ closed: C(89, 92, 88.9, 91.8), forming: C(91.8, 92.1, 90.2, 92), livePrice: 92, ema20: 91.9, rsiClosed: 35 }),
    );
    expect(done.cycle).toBeNull();
    expect(done.harvests).toBe(1);
    const h = done.history[0];
    expect(h.reason).toBe("EMA20(1h)");
    expect(h.pnl).toBeGreaterThan(6);
    expect(h.pnl).toBeLessThan(10);
    expect(h.bankAfter).toBeCloseTo(400 + h.pnl, 6);
  });
});

describe("simulador-sombra: disjuntor + proteções de reentrada", () => {
  const opened = run(
    newShadowState(),
    inp({ closed: C(100, 101, 94.5, 95), forming: C(95, 95.5, 94.8, 95.1), rsiClosed: 16, bblClosed: 96, livePrice: 95.1 }),
  );
  const broken = run(
    opened,
    inp({ closed: C(95.1, 96, 92, 95.1), forming: C(95.1, 95.4, 86.5, 87.5), livePrice: 87, rsiClosed: 14 }),
  );

  it("dispara o disjuntor com perda ≈ −23,8% da margem do ciclo", () => {
    expect(broken.cycle).toBeNull();
    expect(broken.breakers).toBe(1);
    const h = broken.history[0];
    expect(h.reason).toBe("DISJUNTOR");
    expect(h.pnl).toBeGreaterThan(-50);
    expect(h.pnl).toBeLessThan(-45);
    expect(h.pnl / 200).toBeCloseTo(-0.238, 2);
    expect(broken.bank).toBeCloseTo(400 + h.pnl, 6);
    expect(broken.armed.LONG).toBe(false);
    expect(broken.cooldownUntil).toBeGreaterThan(1_000_000);
  });

  it("bloqueia reentrada imediata mesmo com sinal presente (histerese + cooldown)", () => {
    const again = run(
      broken,
      inp({ closed: C(95.1, 96, 93, 94.5), forming: C(94.5, 95, 93.5, 94.8), rsiClosed: 16, bblClosed: 96, livePrice: 94.8 }),
    );
    expect(again.cycle).toBeNull();
    expect(again.history.length).toBe(1);
  });

  it("rearma o lado quando o RSI volta a 40 (após cooldown) e permite novo ciclo", () => {
    const depoisDoCooldown = 1_000_000 + 21_600_000 + 1; // cooldown de 6h expirado
    const rearmed = run(
      broken,
      inp({
        now: depoisDoCooldown,
        closed: C(95.1, 96, 92, 95.1),
        forming: C(95.1, 95.6, 94.8, 95.4),
        rsiClosed: 42,
        livePrice: 95.4,
      }),
    );
    expect(rearmed.armed.LONG).toBe(true);
    expect(rearmed.cycle).toBeNull();
    const after = run(
      rearmed,
      inp({
        now: depoisDoCooldown,
        closed: C(95.1, 96, 93, 94.5),
        forming: C(94.5, 95, 93.5, 94.8),
        rsiClosed: 16,
        bblClosed: 96,
        livePrice: 94.8,
      }),
    );
    expect(after.cycle).not.toBeNull();
    expect(after.history.length).toBe(1);
  });
});

describe("simulador-sombra: trailing de overshoot", () => {
  const opened = run(
    newShadowState(),
    inp({ closed: C(100, 101, 94.5, 95), forming: C(95, 95.5, 94.8, 95.1), rsiClosed: 16, bblClosed: 96, livePrice: 95.1 }),
  );
  const filled = run(
    opened,
    inp({ closed: C(95.1, 96, 92, 95.1), forming: C(95.1, 96, 88.5, 89), livePrice: 89, rsiClosed: 20 }),
  );
  const armed = run(filled, inp({ closed: C(89, 92, 88.8, 91), forming: C(91, 92.8, 90.5, 92.6), livePrice: 92.6, ema20: 96.5, rsiClosed: 30 }));

  it("ativa o trailing a +1,2% do médio e cancela camadas restantes", () => {
    expect(armed.cycle?.trailOn).toBe(true);
    expect(armed.cycle?.peak).toBeCloseTo(92.6, 6);
  });

  it("fecha ao recuar 0,8% do pico com PnL positivo", () => {
    const done = run(armed, inp({ closed: C(92.6, 93, 91, 92.2), forming: C(92.2, 92.5, 91.4, 91.75), livePrice: 91.75, ema20: 96.5, rsiClosed: 32 }));
    expect(done.cycle).toBeNull();
    expect(done.harvests).toBe(1);
    const h = done.history[0];
    expect(h.reason).toBe("TRAILING");
    expect(h.pnl).toBeGreaterThan(3);
    expect(h.pnl).toBeLessThan(8);
  });
});

describe("guardas e gatilhos", () => {
  it("guarda de cascata bloqueia novo ciclo com |24h| > 12%", () => {
    const st = run(
      newShadowState(),
      inp({ closed: C(100, 101, 94.5, 95), forming: C(95, 95.5, 94.8, 95.1), rsiClosed: 16, bblClosed: 96, livePrice: 95.1, ret24h: -14 }),
    );
    expect(st.cycle).toBeNull();
  });

  it("não abre ciclo fora do extremo (RSI neutro)", () => {
    const st = run(newShadowState(), inp());
    expect(st.cycle).toBeNull();
  });
});

describe("view e alertas", () => {
  it("computeView exige histórico mínimo e devolve indicadores", () => {
    const many: Candle[] = Array.from({ length: 80 }, (_, i) => flat(i));
    const v = computeView(many, null);
    expect(v).not.toBeNull();
    expect(v?.rsiClosed).not.toBeNull();
    expect(computeView(many.slice(0, 30), null)).toBeNull();
  });

  it("planAlerts deduplica e limita a 1 por janela (um evento por vez, como a aba)", () => {
    const t = 5_000;
    const trig = { t, kind: "TRIGGER" as const, side: "LONG" as const, msg: "ciclo aberto" };
    const harv = { t: t + 10, kind: "HARVEST" as const, msg: "colhido", pnl: 4.2 };
    const r1 = planAlerts([trig], {}, t + 1, 60_000);
    expect(r1.alerts).toHaveLength(1);
    expect(r1.alerts[0].title).toContain("Gatilho LONG");
    const r2 = planAlerts([harv], r1.sent, t + 11, 60_000); // dentro da janela: suprimido
    expect(r2.alerts).toHaveLength(0);
    const r3 = planAlerts([harv], r2.sent, t + 70_000, 60_000); // fora da janela: colheita
    expect(r3.alerts).toHaveLength(1);
    expect(r3.alerts[0].title).toContain("Colheita");
    const r4 = planAlerts([harv], r3.sent, t + 80_000, 60_000); // mesmo evento: nunca repete
    expect(r4.alerts).toHaveLength(0);
  });
});
