/**
 * Testes da camada on-chain INFORMATIVA (orientação 2026-12-17).
 * Apenas funções puras — a coleta (refreshOnchain) usa IndexedDB/fetch e não roda aqui.
 */
import { describe, expect, it } from "vitest";
import {
  mergeOnchain,
  onchainContextLabel,
  parseBgeometrics,
  parseCoinMetrics,
  parseMempool,
  shouldRefresh,
  TTL_MS,
  type OnchainSnapshot,
} from "./onchain";

describe("parseCoinMetrics (valores vêm como string)", () => {
  it("usa a última linha válida da janela", () => {
    const j = {
      data: [
        { time: "2026-12-15T00:00:00.000000000Z", CapMVRVCur: "0.8746", PriceUSD: "44323.17" },
        { time: "2026-12-17T00:00:00.000000000Z", CapMVRVCur: "0.9012", PriceUSD: "44877.31" },
      ],
    };
    const r = parseCoinMetrics(j);
    expect(r?.mvrv.value).toBeCloseTo(0.9012, 9);
    expect(r?.mvrv.date).toBe("2026-12-17");
    expect(r?.priceUsd.value).toBeCloseTo(44877.31, 6);
  });

  it("ignora linha inválida e devolve null sem dados", () => {
    expect(parseCoinMetrics({ data: [{ time: "2026-12-16T00:00:00Z" }] })).toBeNull();
    expect(parseCoinMetrics({})).toBeNull();
    expect(parseCoinMetrics({ data: [] })).toBeNull();
  });
});

describe("parseBgeometrics (array {d, unixTs, <métrica>})", () => {
  it("extrai o último dia pelo campo conhecido", () => {
    const j = [
      { d: "2026-12-10", unixTs: 1765324800, nupl: -0.05 },
      { d: "2026-12-11", unixTs: 1765411200, nupl: -0.09 },
    ];
    expect(parseBgeometrics(j, "nupl")?.value).toBeCloseTo(-0.09, 9);
    expect(parseBgeometrics(j, "nupl")?.date).toBe("2026-12-11");
  });

  it("fallback genérico para campo desconhecido (mvrv-zscore)", () => {
    const j = [{ d: "2026-12-11", unixTs: 1765411200, mvrvZscore: -0.13 }];
    expect(parseBgeometrics(j, "mvrv-zscore")?.value).toBeCloseTo(-0.13, 9);
  });

  it("nunca escolhe coluna de data/preço e rejeita vazio", () => {
    expect(parseBgeometrics([{ d: "2026-12-11", unixTs: 1, usd: 44000 }], "sopr")).toBeNull();
    expect(parseBgeometrics([], "sopr")).toBeNull();
  });
});

describe("parseMempool (H/s → EH/s)", () => {
  it("converte corretamente (946 EH/s)", () => {
    const j = {
      currentHashrate: 9.46e20,
      currentDifficulty: 134676186573113.9,
      hashrates: [{ timestamp: 1797379200, avgHashrate: 9.1e20 }],
    };
    const r = parseMempool(j);
    expect(r?.hashrateEhs.value).toBeCloseTo(946, 0);
    expect(r?.hashrateEhs.date).toBe("2026-12-16");
    expect(r?.difficulty.value).toBeCloseTo(134676186573113.9, 3);
  });

  it("rejeita payload inválido", () => {
    expect(parseMempool({})).toBeNull();
    expect(parseMempool({ currentHashrate: -1, currentDifficulty: 1 })).toBeNull();
  });
});

describe("onchainContextLabel — rótulos FIXOS da orientação (contexto, não decisão)", () => {
  const snap = (values: OnchainSnapshot["values"]): OnchainSnapshot => ({ values, fetchedAt: 0 });

  it("MVRV ≥ 2,5 ⇒ euforia (contexto, não venda)", () => {
    const r = onchainContextLabel(snap({ mvrv: { value: 2.85, source: "coinmetrics", fetchedAt: 0, stale: false } }));
    expect(r?.kind).toBe("euforia");
    expect(r?.text).toContain("contexto, não venda");
  });

  it("NUPL ≥ 0,7 ⇒ euforia mesmo sem MVRV", () => {
    const r = onchainContextLabel(snap({ nupl: { value: 0.75, source: "bgeometrics", fetchedAt: 0, stale: false } }));
    expect(r?.kind).toBe("euforia");
  });

  it("preço abaixo da realized price ⇒ prejuízo agregado (reforça o DCA)", () => {
    const r = onchainContextLabel(
      snap({
        priceUsd: { value: 44038, source: "coinmetrics", fetchedAt: 0, stale: false },
        realizedPriceUsd: { value: 51066, source: "bgeometrics", fetchedAt: 0, stale: false },
      }),
    );
    expect(r?.kind).toBe("prejuizo");
    expect(r?.text).toContain("reforça o DCA");
  });

  it("MVRV < 1 também caracteriza prejuízo agregado (equivalência, dado mais fresco)", () => {
    const r = onchainContextLabel(snap({ mvrv: { value: 0.90, source: "coinmetrics", fetchedAt: 0, stale: false } }));
    expect(r?.kind).toBe("prejuizo");
  });

  it("zona neutra e ausência de dados", () => {
    expect(onchainContextLabel(snap({ mvrv: { value: 1.5, source: "coinmetrics", fetchedAt: 0, stale: false } }))?.kind).toBe("neutra");
    expect(onchainContextLabel(snap({}))).toBeNull();
    expect(onchainContextLabel(null)).toBeNull();
  });
});

describe("cache diário (BGeometrics: máx 1×/dia)", () => {
  const snap: OnchainSnapshot = { values: {}, fetchedAt: 1000 };

  it("fresh: não refaz; antigo (≥ TTL): refaz; ausente: refaz", () => {
    expect(shouldRefresh(snap, 1000 + TTL_MS - 1)).toBe(false);
    expect(shouldRefresh(snap, 1000 + TTL_MS)).toBe(true);
    expect(shouldRefresh(null)).toBe(true);
  });

  it("merge: novo substitui; falha mantém o anterior com stale=true (fallback silencioso)", () => {
    const prev: OnchainSnapshot = {
      values: {
        mvrv: { value: 0.9, date: "2026-12-16", source: "coinmetrics", fetchedAt: 1, stale: false },
        nupl: { value: -0.09, date: "2026-12-10", source: "bgeometrics", fetchedAt: 1, stale: false },
      },
      fetchedAt: 1,
    };
    const ok = mergeOnchain(prev, { mvrv: { value: 0.91, date: "2026-12-17", source: "coinmetrics" } }, 5);
    expect(ok.values.mvrv?.value).toBe(0.91);
    expect(ok.values.mvrv?.stale).toBe(false);
    expect(ok.values.nupl?.value).toBe(-0.09);
    expect(ok.values.nupl?.stale).toBe(true);

    const empty = mergeOnchain(prev, {}, 6);
    expect(empty.values.mvrv?.value).toBe(0.9);
    expect(empty.values.mvrv?.stale).toBe(true);
  });
});
