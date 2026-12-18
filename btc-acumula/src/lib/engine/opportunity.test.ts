/**
 * Testes do MOTOR DE OPORTUNIDADE ACUMULA-2 (missão 2026-12-18 · EXP-9/10/11).
 * Especificação idêntica ao estudo research/opportunity_engine_study.py.
 */
import { describe, expect, it } from "vitest";
import { adaptiveMonthly, BUY_BASE, classifyOpportunity, isStabilizing, LEVEL_MULT, buyScoreParts, type OpportunityInput } from "./opportunity";

const base: OpportunityInput = {
  ddAth: -15,
  rsi: 45,
  rsiPrev: 43,
  close: 50000,
  closePrev: 49000,
  distE50: 5,
  roc7: 2,
  vol30: 45,
  fng: 50,
  regime: "BULL",
};

describe("classifyOpportunity — níveis calibrados no EXP-10", () => {
  it("mercado normal: NORMAL com multiplicador 1×", () => {
    const o = classifyOpportunity(base);
    expect(o.level).toBe("NORMAL");
    expect(o.mult).toBe(1);
    expect(o.trancheAllowed).toBe(false);
    expect(o.verdict).toContain("DCA integral");
  });

  it("BOA: dd −45% com estabilização (RSI↑ e fechamento↑)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -45, regime: "BEAR" });
    expect(o.level).toBe("BOA");
    expect(o.trancheAllowed).toBe(true);
    expect(o.awaitingStabilization).toBe(false);
  });

  it("FORTE: dd −55% em BEAR mesmo sem estabilização (refinamento divulgado — classe n=1.255)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -55, regime: "BEAR", rsi: 32, rsiPrev: 33, close: 49000, closePrev: 50000 });
    expect(o.level).toBe("FORTE");
    expect(o.trancheAllowed).toBe(true);
    expect(o.awaitingStabilization).toBe(true);
  });

  it("FORTE: capitulação (RSI≤25 em dd≤−50) mesmo sem estabilização", () => {
    const o = classifyOpportunity({ ...base, ddAth: -55, regime: "BEAR", rsi: 24, rsiPrev: 30, close: 49000, closePrev: 50000 });
    expect(o.level).toBe("FORTE");
  });

  it("EXCEPCIONAL: dd≤−60 com estabilização (classe n=876 · mdd −9,2% · 94% positivos)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -64, regime: "BEAR" });
    expect(o.level).toBe("EXCEPCIONAL");
    expect(o.mult).toBe(2.0);
    expect(o.verdict).toContain("excepcional");
  });

  it("EXCEPCIONAL: dd≤−65 mesmo sem estabilização", () => {
    const o = classifyOpportunity({ ...base, ddAth: -70, regime: "BEAR", rsi: 30, rsiPrev: 31, close: 48000, closePrev: 50000 });
    expect(o.level).toBe("EXCEPCIONAL");
    expect(o.awaitingStabilization).toBe(false);
  });

  it("AGUARDAR_EXTRA: perto da máxima, esticado e ganancioso (anti-FOMO)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -10, distE50: 25, fng: 72, regime: "BULL" });
    expect(o.level).toBe("AGUARDAR_EXTRA");
    expect(o.mult).toBe(0.6);
    expect(o.trancheAllowed).toBe(false);
  });

  it("ALERTA_RISCO: choque ativo (queda 7d ≤ −10% com vol alta, sem estabilização)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -30, roc7: -12, vol30: 90, regime: "BEAR", rsi: 33, rsiPrev: 38, close: 47000, closePrev: 50000 });
    expect(o.level).toBe("ALERTA_RISCO");
    expect(o.verdict).toContain("CAUTELA");
    expect(o.risks).toContain("choque");
  });

  it("ALERTA_RISCO: euforia pós-crash (F&G ≥ 75 e dist EMA50 ≥ +25% com dd relevante)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -25, distE50: 28, fng: 82, regime: "BULL" });
    expect(o.level).toBe("ALERTA_RISCO");
  });

  it("euforia pura perto da máxima cai em AGUARDAR_EXTRA (anti-FOMO, ordem do estudo)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -5, distE50: 28, fng: 82, regime: "BULL" });
    expect(o.level).toBe("AGUARDAR_EXTRA");
    expect(o.mult).toBe(0.6);
  });

  it("REGRAS INVIOLÁVEIS: F&G sozinho NUNCA cria nível de reforço nem libera tranche", () => {
    const medoExtremo = { ...base, ddAth: -25, fng: 5, regime: "BEAR" as const };
    expect(classifyOpportunity(medoExtremo).level).toBe("NORMAL");
    expect(classifyOpportunity(medoExtremo).trancheAllowed).toBe(false);
    const ganancia = { ...base, ddAth: -25, fng: 85, regime: "BULL" as const };
    expect(classifyOpportunity(ganancia).level).toBe("NORMAL");
  });

  it("REGRAS INVIOLÁVEIS: em ALERTA_RISCO o aporte-base segue (verdict nunca cancela DCA)", () => {
    const o = classifyOpportunity({ ...base, ddAth: -30, roc7: -12, vol30: 90, regime: "BEAR", rsi: 33, rsiPrev: 38, close: 47000, closePrev: 50000 });
    expect(o.verdict).toContain("NUNCA é cancelado");
  });
});

describe("BUY_BASE e decomposição (auditoria EXP-15)", () => {
  it("bases em ordem crescente e EXCEPCIONAL = 90 para que base + moduladores = 100 exatos", () => {
    expect(BUY_BASE.ALERTA_RISCO).toBeLessThan(BUY_BASE.AGUARDAR_EXTRA);
    expect(BUY_BASE.AGUARDAR_EXTRA).toBeLessThan(BUY_BASE.NORMAL);
    expect(BUY_BASE.NORMAL).toBeLessThan(65); // BOA = 65
    expect((BUY_BASE as unknown as Record<string, number>).BOA).toBe(65);
    expect(BUY_BASE.FORTE).toBeLessThan(BUY_BASE.EXCEPCIONAL);
    expect(BUY_BASE.EXCEPCIONAL).toBe(90);
    for (const L of ["ALERTA_RISCO", "AGUARDAR_EXTRA", "NORMAL", "BOA", "FORTE", "EXCEPCIONAL"] as const) {
      const parts = buyScoreParts({ stabil: true, capitulation: true, volHi: true, euphoria: false });
      const total = BUY_BASE[L] + parts.stabil + parts.capitulation + parts.volHi;
      expect(total).toBeLessThanOrEqual(100); // nenhum estado passa de 100 sem clamp
    }
  });
});

describe("isStabilizing / adaptiveMonthly", () => {
  it("estabilização = RSI↑ e fechamento↑", () => {
    expect(isStabilizing(base)).toBe(true);
    expect(isStabilizing({ ...base, rsiPrev: 46, closePrev: 51000 })).toBe(false);
  });

  it("mult adaptativo autofinanciado: reforço limitado pela reserva; anti-FOMO gera reserva", () => {
    const a = adaptiveMonthly("EXCEPCIONAL", 3000, 1000);
    expect(a.buy).toBe(4000); // 3000 + min(3000, 1000) — reserva limita o reforço
    expect(a.fromReserve).toBe(1000);
    const full = adaptiveMonthly("EXCEPCIONAL", 3000, 3000);
    expect(full.buy).toBe(6000); // 2× com reserva suficiente
    const b = adaptiveMonthly("AGUARDAR_EXTRA", 3000, 0);
    expect(b.buy).toBeCloseTo(1800, 9);
    expect(b.toReserve).toBeCloseTo(1200, 9);
    const c = adaptiveMonthly("NORMAL", 3000, 0);
    expect(c.buy).toBe(3000);
  });

  it("tabela de multiplicadores = política P5 validada", () => {
    expect(LEVEL_MULT.EXCEPCIONAL).toBe(2.0);
    expect(LEVEL_MULT.FORTE).toBe(1.5);
    expect((LEVEL_MULT as Record<string, number>).BOAS).toBeUndefined();
    expect(LEVEL_MULT.NORMAL).toBe(1.0);
    expect(LEVEL_MULT.AGUARDAR_EXTRA).toBe(0.6);
    expect(LEVEL_MULT.ALERTA_RISCO).toBe(0.8);
  });
});
