/**
 * Testes do BANCO DE ANALOGIAS no app (EXP-9 · research/analogs_study.py).
 * Verifica parsing do banco embutido, sanidade do matching e agregados honestos.
 */
import { describe, expect, it } from "vitest";
import { ANALOGOS_CSV } from "./analogos-data";
import { daysSinceAthFromCandles, findAnalogues, type AnalogSnapshot } from "./analogos";

describe("banco embutido (analogos-data.ts)", () => {
  it("tem ~5.400 linhas com 15 campos e datas ordenadas desde 2012", () => {
    expect(ANALOGOS_CSV.length).toBeGreaterThan(5000);
    const first = ANALOGOS_CSV[0].split("|");
    const last = ANALOGOS_CSV[ANALOGOS_CSV.length - 1].split("|");
    expect(first).toHaveLength(15);
    expect(first[0]).toMatch(/^2012-/);
    expect(last[0]).toBe("2026-12-16"); // último dia do dataset QA'd
    for (let i = 1; i < ANALOGOS_CSV.length; i++) {
      if (ANALOGOS_CSV[i - 1] >= ANALOGOS_CSV[i]) throw new Error(`datas fora de ordem em ${i}`);
    }
  });

  it("linha de referência: 2022-11-21 (fundo do bear) presente com dd ≈ −76", () => {
    const row = ANALOGOS_CSV.find((l) => l.startsWith("2022-11-21|"));
    expect(row).toBeDefined();
    const dd = Number(row!.split("|")[1]);
    expect(dd).toBeLessThan(-70);
  });
});

describe("findAnalogues (matching KNN)", () => {
  const hoje: AnalogSnapshot = {
    // estado aproximado de 2026-12-16: dd −64,7 · 436d da máxima · F&G 6 · RSI 27 · −37% EMA200
    dd: -64.7,
    dur: 436,
    fng: 6,
    rsi: 27,
    d200: -37.3,
    roc: -21,
    vol: 81,
  };

  it("devolve K análogos ordenados por distância crescente e SEM auto-matching (últimos 45 dias fora)", () => {
    const r = findAnalogues(hoje, 40);
    expect(r.top).toHaveLength(40);
    for (let i = 1; i < r.top.length; i++) expect(r.top[i].dist!).toBeGreaterThanOrEqual(r.top[i - 1].dist!);
    const cutoff = new Date("2026-12-16");
    cutoff.setDate(cutoff.getDate() - 45);
    for (const x of r.top) expect(new Date(x.date).getTime()).toBeLessThan(cutoff.getTime());
  });

  it("agregados completos e honestos (7/30/90/180/365 + mdd180)", () => {
    const r = findAnalogues(hoje, 40);
    for (const k of ["f7", "f30", "f90", "f180", "f365", "mdd180"] as const) {
      expect(r.agg[k].n).toBeGreaterThan(0);
      expect(r.agg[k].mediana).not.toBeNull();
    }
    // mediana de 365d dos estados como o atual: positivo (estudo: +44,3%)
    expect(r.agg.f365.mediana!).toBeGreaterThan(0);
    // mas o curto prazo é tipicamente negativo (estudo: 180d −18,4%) — honestidade do banco
    expect(r.agg.f180.mediana!).toBeLessThan(r.agg.f365.mediana!);
    expect(r.agg.mdd180.mediana!).toBeLessThan(0);
  });

  it("inclui os piores análogos (não cherrypicking) e matchings do bear 2014/2022", () => {
    const r = findAnalogues(hoje, 40);
    expect(r.worst.length).toBeGreaterThan(0);
    const dates = r.top.map((x) => x.date.slice(0, 4));
    expect(dates.some((y) => y === "2014" || y === "2022" || y === "2018")).toBe(true);
  });

  it("estado eufórico não casa com fundos de bear", () => {
    const topo: AnalogSnapshot = { dd: -5, dur: 30, fng: 85, rsi: 78, d200: 30, roc: 25, vol: 40 };
    const r = findAnalogues(topo, 20);
    expect(r.top[0].dd).toBeGreaterThan(-30);
  });
});

describe("daysSinceAthFromCandles", () => {
  it("conta dias desde o pico correto", () => {
    expect(daysSinceAthFromCandles([100, 90, 80, 85], 3)).toBe(3); // pico no índice 0
    expect(daysSinceAthFromCandles([100, 90, 120, 110, 125, 118], 5)).toBe(1); // pico no índice 4
    expect(daysSinceAthFromCandles([100, 120, 130, 140], 3)).toBe(0); // máxima hoje
  });
});
