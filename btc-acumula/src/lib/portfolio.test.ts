import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { applyTx, completeTriplet, computePosition, equitySeries, emptyPosition, validateTransactions, valuate } from "./portfolio";
import { goalProgress, simulate, splitMonthly, summarizeReserve, validateReserve } from "./planning";
import { emptyData, exportBackup, kvClear, loadAll, parseBackup, saveAll } from "./storage";
import type { Transaction } from "./types";

const tx = (o: Partial<Transaction> & Pick<Transaction, "type" | "qty" | "brl">): Transaction => ({
  id: Math.random().toString(36), date: "2024-01-01", fee: 0, price: o.brl / o.qty, ...o,
});

describe("carteira", () => {
  it("preço médio ponderado com taxas", () => {
    const p = computePosition([
      tx({ type: "buy", qty: 0.01, brl: 3000, date: "2024-01-01" }),
      tx({ type: "buy", qty: 0.01, brl: 5000, fee: 10, date: "2024-02-01" }),
    ]);
    expect(p.qty).toBeCloseTo(0.02, 12);
    expect(p.costBasis).toBe(8010);
    expect(p.avgPrice).toBeCloseTo(400500, 6);
  });
  it("posição inicial + compra recalcula quantidade, custo e preço médio", () => {
    const p = computePosition([tx({ type: "initial", qty: 0.5, brl: 100000 }), tx({ type: "buy", qty: 0.1, brl: 30000, date: "2024-03-01" })]);
    expect(p.qty).toBeCloseTo(0.6, 12);
    expect(p.avgPrice).toBeCloseTo(130000 / 0.6, 6);
  });
  it("patrimônio, lucro/prejuízo e rentabilidade", () => {
    const p = computePosition([tx({ type: "buy", qty: 0.1, brl: 30000 })]);
    const up = valuate(p, 400000);
    expect(up.value).toBe(40000);
    expect(up.unrealized).toBe(10000);
    expect(up.unrealizedPct).toBeCloseTo(33.3333, 3);
    const down = valuate(p, 200000);
    expect(down.unrealized).toBe(-10000);
    expect(down.unrealizedPct).toBeCloseTo(-33.3333, 3);
    expect(valuate(emptyPosition(), 1).unrealizedPct).toBe(0);
  });
  it("venda: resultado realizado, baixa proporcional do custo e preço médio preservado", () => {
    const p = computePosition([
      tx({ type: "buy", qty: 0.2, brl: 40000, date: "2024-01-01" }),
      tx({ type: "sell", qty: 0.05, brl: 15000, fee: 50, date: "2024-02-01" }),
    ]);
    expect(p.qty).toBeCloseTo(0.15, 12);
    expect(p.avgPrice).toBeCloseTo(200000, 6);
    expect(p.costBasis).toBeCloseTo(30000, 6);
    expect(p.realized).toBeCloseTo(15000 - 50 - 10000, 6);
  });
  it("não permite vender mais do que possui", () => {
    expect(() => applyTx(emptyPosition(), tx({ type: "sell", qty: 1, brl: 1 }))).toThrow();
    expect(validateTransactions([tx({ type: "buy", qty: 0.1, brl: 1000 }), tx({ type: "sell", qty: 0.2, brl: 1, date: "2024-05-01" })])).toMatch(/maior/);
  });
  it("completa o terceiro campo (qtd, valor, preço)", () => {
    expect(completeTriplet({ qty: 0.01, brl: 3000 })!.price).toBe(300000);
    expect(completeTriplet({ brl: 3000, price: 300000 })!.qty).toBeCloseTo(0.01, 12);
    expect(completeTriplet({ qty: 0.01, price: 300000 })!.brl).toBe(3000);
    expect(completeTriplet({ qty: 1 })).toBeNull();
  });
  it("evolução patrimonial só começa após a primeira transação", () => {
    const daily = [1, 2, 3, 4].map((d) => ({ date: `2024-01-0${d}`, close: 100 * d }));
    const s = equitySeries([tx({ type: "buy", qty: 2, brl: 150, date: "2024-01-02" })], daily, "all");
    expect(s.map((x) => x.date)).toEqual(["2024-01-02", "2024-01-03", "2024-01-04"]);
    expect(s[2].value).toBe(800);
    expect(s[2].invested).toBe(150);
    expect(equitySeries([], daily, "all")).toEqual([]);
  });
});

describe("planejamento", () => {
  it("divisão do aporte, reserva e validação de retirada", () => {
    expect(splitMonthly(1000, 50)).toEqual({ immediate: 500, reserve: 500 });
    const entries = [
      { id: "1", kind: "deposit" as const, date: "2024-01-01", brl: 500 },
      { id: "2", kind: "withdraw" as const, date: "2024-01-10", brl: 200 },
    ];
    const s = summarizeReserve(entries, 700);
    expect(s.balance).toBe(300);
    expect(s.used).toBe(200);
    expect(s.pctOfStrategyCapital).toBeCloseTo(30, 6);
    expect(validateReserve([...entries, { id: "3", kind: "withdraw", date: "2024-02-01", brl: 400 }])).toMatch(/maior/);
  });
  it("simulador de aportes", () => {
    const r = simulate({ btcNow: 0.1, walletValueBrl: 0, monthlyBrl: 1000, avgBuyPriceUsd: 100000, futurePriceUsd: 180000, months: 12, usdBrl: 5 })!;
    expect(r.investedContributions).toBe(12000);
    expect(r.btcFromContributions).toBeCloseTo(0.024, 9);
    expect(r.btcTotal).toBeCloseTo(0.124, 9);
    expect(r.futureContributionsValueBrl).toBeCloseTo(0.024 * 180000 * 5, 6);
    expect(r.returnPct).toBeCloseTo(80, 6);
    expect(simulate({ btcNow: 0, walletValueBrl: 0, monthlyBrl: 1, avgBuyPriceUsd: 0, futurePriceUsd: 1, months: 1, usdBrl: 5 })).toBeNull();
  });
  it("metas", () => {
    const g = goalProgress({ id: "g", title: "10k", kind: "brl", target: 10000, hypotheticalPriceUsd: 200000 }, 0.01, 4000, 5);
    expect(g.pct).toBe(40);
    expect(g.remaining).toBe(6000);
    expect(g.btcNeeded).toBeCloseTo(0.01, 9);
    expect(g.projectedValueBrl).toBeCloseTo(10000, 6);
    expect(g.reachedAtHypothetical).toBe(true);
  });
});

describe("persistência (IndexedDB)", () => {
  beforeEach(async () => {
    await kvClear();
  });
  it("grava, recarrega e exporta/importa backup sem perda", async () => {
    const d = emptyData();
    d.transactions = [tx({ type: "buy", qty: 0.1, brl: 30000 })];
    d.settings = { ...d.settings, monthlyAmount: 1234 };
    await saveAll(d);
    const back = await loadAll();
    expect(back.transactions).toHaveLength(1);
    expect(back.settings.monthlyAmount).toBe(1234);
    const restored = parseBackup(exportBackup(back));
    expect(restored.transactions[0].qty).toBe(0.1);
    expect(() => parseBackup("{}")).toThrow();
    expect(() => parseBackup("não é json")).toThrow();
  });
  it("limpar dados esvazia o armazenamento", async () => {
    await saveAll({ ...emptyData(), transactions: [tx({ type: "buy", qty: 1, brl: 1 })] });
    await kvClear();
    expect((await loadAll()).transactions).toHaveLength(0);
  });
});
