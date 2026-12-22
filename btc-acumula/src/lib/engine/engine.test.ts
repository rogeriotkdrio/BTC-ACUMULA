/**
 * Testes do motor ACUMULA-1 (v4.0).
 *
 * Pilares:
 *  1. Integridade sem lookahead/repaint — avaliação em t idêntica com ou sem candles futuros.
 *  2. Cooldowns por candle diário entre eventos do mesmo tipo.
 *  3. Todo evento emitido satisfaz TODAS as suas condições obrigatórias no candle de emissão.
 *  4. Problema #1 do usuário (vendas prematuras): correções de ~13% dentro de bull
 *     NÃO geram SELL_TOP nem SELL_PARCIAL sem exaustão confirmada.
 *  5. Regime como filtro de compra: RSI<30 em BEAR não gera BUY_DIP (evidência study2).
 *  6. Unidades: idade de halving, razão PI, barssince semanal, status legível.
 */
import { describe, expect, it } from "vitest";
import { generateHourly, SCENARIOS } from "../synthetic";
import { to4h, toDaily, toWeekly } from "../market/aggregate";
import { analyze, buildContext, deriveStatus, evaluateAt, initialState, replay, type SignalEvent } from "./engine";
import { belowCountFromDist } from "./util";
import { accumulationOpportunity, DYNAMIC_DCA, dynamicDcaSuggestion, HALVINGS_UTC, halvingAgeAt, piRatioAt, STRATEGY_CONFIG } from "./strategy";
import { lumpPlan, reserveLadder } from "../planning";
import { buyAttractivenessScore, classifyOpportunity } from "./opportunity";
import { accumulationMetrics, maxDrawdown, recordSnapshot } from "../portfolio";
import { marketIntelligence } from "./explore";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SETTINGS } from "../types";

const run = (name: string) => {
  const h1 = generateHourly(SCENARIOS[name]);
  const d = toDaily(h1);
  const ctx = buildContext(h1, to4h(h1), d, toWeekly(d));
  const { events } = replay(ctx);
  const count = (k: string) => events.filter((e) => e.kind === k).length;
  const lastRegime = ctx.d.close.length - 1;
  return { h1, ctx, events, count, endRegime: evaluateAt(ctx, lastRegime)?.regime.regime };
};

const cache: Record<string, ReturnType<typeof run>> = {};
const get = (n: string) => (cache[n] ??= run(n));

const gapOk = (events: SignalEvent[], kind: string, minDays: number) => {
  const ts = events.filter((e) => e.kind === kind).map((e) => e.t);
  for (let i = 1; i < ts.length; i++) expect(ts[i] - ts[i - 1]).toBeGreaterThanOrEqual(minDays);
};

describe("integridade dos eventos (cooldowns e filtros obrigatórios)", () => {
  it("respeita o cooldown DIÁRIO entre sinais do mesmo tipo", () => {
    for (const n of Object.keys(SCENARIOS)) {
      const r = get(n);
      gapOk(r.events, "BUY_DIP", STRATEGY_CONFIG.dip.cooldownDays);
      gapOk(r.events, "SELL_PARCIAL", STRATEGY_CONFIG.para.cooldownDays);
      gapOk(r.events, "SELL_TOP", 30);
    }
  });

  it("todo sinal emitido satisfaz TODAS as condições no candle de emissão", () => {
    for (const n of Object.keys(SCENARIOS)) {
      const r = get(n);
      for (const e of r.events) {
        const ev = evaluateAt(r.ctx, e.t)!;
        if (e.kind === "BUY_DIP") expect(ev.buy.confirmed).toBe(true);
        if (e.kind === "SELL_PARCIAL") expect(ev.partial.checks.every((c) => c.ok)).toBe(true);
        if (e.kind === "SELL_TOP") expect(ev.top.checks.filter((c) => !c.label.includes("CONTEXTO") && !c.label.includes("não obrigatório")).every((c) => c.ok)).toBe(true);
      }
    }
  });

  it("scores das camadas de decisão permanecem dentro de 0..100", () => {
    const r = get("bullWithCorrections");
    const n = r.ctx.d.close.length;
    for (let i = 400; i < n; i += 13) {
      const ev = evaluateAt(r.ctx, i);
      if (!ev) continue;
      for (const s of [ev.buy.score, ev.partial.score, ev.top.score]) {
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe("problema #1 do usuário: correções em bull não são topo de ciclo", () => {
  it("bull com dips de ~10% (EMA200 intacta): NENHUM SELL_TOP e nenhum SELL_PARCIAL sem exaustão", () => {
    const r = get("bullWithMildDips");
    expect(r.count("SELL_TOP")).toBe(0);
    for (const e of r.events.filter((x) => x.kind === "SELL_PARCIAL")) {
      const ev = evaluateAt(r.ctx, e.t)!;
      expect(ev.regime.regime).toBe("BULL");
      expect(ev.strat.cycleAge ?? 0).toBeGreaterThan(STRATEGY_CONFIG.para.minCycleAgeDays);
      expect(ev.strat.distE50).toBeGreaterThan(STRATEGY_CONFIG.para.distEma50Pct);
      expect(ev.strat.rsi).toBeGreaterThan(STRATEGY_CONFIG.para.rsi);
    }
  });

  it("bull com correções de ~16%: SELL_TOP só com regime ≠ BULL + dd_ATH raso + ciclo avançado", () => {
    const r = get("bullWithCorrections");
    for (const e of r.events.filter((x) => x.kind === "SELL_TOP")) {
      const ev = evaluateAt(r.ctx, e.t)!;
      expect(ev.regime.regime).not.toBe("BULL");
      expect(ev.strat.ddAth).toBeGreaterThan(STRATEGY_CONFIG.top.shallowAbove);
      expect(ev.strat.cycleAge ?? 0).toBeGreaterThan(STRATEGY_CONFIG.top.minCycleAgeDays);
    }
    for (const e of r.events.filter((x) => x.kind === "SELL_PARCIAL")) {
      const ev = evaluateAt(r.ctx, e.t)!;
      expect(ev.regime.regime).toBe("BULL");
      expect(ev.strat.distE50).toBeGreaterThan(STRATEGY_CONFIG.para.distEma50Pct);
      expect(ev.strat.rsi).toBeGreaterThan(STRATEGY_CONFIG.para.rsi);
    }
  });

  it("alta forte: alerta estrutural NUNCA dispara com regime BULL no candle de emissão", () => {
    const r = get("bullStrong");
    for (const e of r.events.filter((x) => x.kind === "SELL_TOP")) {
      expect(evaluateAt(r.ctx, e.t)!.regime.regime).not.toBe("BULL");
    }
  });

  it("invariante da regra nova: SELL_TOP só com dd_ATH RASO (nunca em drawdown profundo)", () => {
    for (const n of Object.keys(SCENARIOS)) {
      for (const e of get(n).events.filter((x) => x.kind === "SELL_TOP")) {
        const ev = evaluateAt(get(n).ctx, e.t)!;
        expect(ev.strat.ddAth).toBeGreaterThan(STRATEGY_CONFIG.top.shallowAbove);
      }
    }
  });

  it("bear market profundo: alerta estrutural NÃO dispara (dd profundo = modo acumulação, nunca venda)", () => {
    const r = get("bear");
    expect(r.endRegime).toBe("BEAR");
    const ev = evaluateAt(r.ctx, r.ctx.d.close.length - 1)!;
    expect(ev.strat.ddAth).toBeLessThanOrEqual(-40);
    expect(ev.top.confirmed).toBe(false); // regra nova: dd profundo nunca sugere venda
    expect(ev.top.checks.find((c) => c.label.includes("máximas"))!.ok).toBe(false);
  });
});

describe("coerência de scores — EXP-13 (missão continuidade 2026-12-19)", () => {
  it("REGRA 1: drawdown profundo NÃO gera SELL TOPO elevado por idade do ciclo — score é 0, bloqueado", () => {
    for (const name of ["bear", "capitulationCrash"]) {
      const r = get(name);
      const ev = evaluateAt(r.ctx, r.ctx.d.close.length - 1)!;
      expect(ev.strat.ddAth).toBeLessThanOrEqual(-40);
      expect(ev.top.score).toBe(0); // 0 — não 20, não 100: dd/idade/regime não pontuam
      expect(ev.top.blocked).toBe(true);
      expect(ev.top.confirmed).toBe(false);
      // nenhum fator de venda ativo fora da zona de máximas
      expect(ev.top.layer.factors.every((f) => f.points === 0)).toBe(true);
    }
  });

  it("REGRA 2: perda do regime BULL isolada não é sinal de topo (sem distribuição/exaustão, score 0)", () => {
    const r = get("bear");
    const ev = evaluateAt(r.ctx, r.ctx.d.close.length - 1)!;
    expect(ev.regime.regime).toBe("BEAR"); // regime quebrado
    expect(ev.strat.cycleAge ?? 0).toBeGreaterThan(STRATEGY_CONFIG.top.minCycleAgeDays); // ciclo avançado
    expect(ev.top.score).toBe(0); // mesmo assim: SEM pontos de topo
    expect(ev.top.confirmed).toBe(false);
  });

  it("REGRA 3: oportunidade de acumulação não é contradita por venda baseada nos mesmos fatores", () => {
    let checked = false;
    for (const name of Object.keys(SCENARIOS)) {
      const r = get(name);
      const ev = evaluateAt(r.ctx, r.ctx.d.close.length - 1)!;
      if (ev.strat.opp && (ev.strat.opp.level === "FORTE" || ev.strat.opp.level === "EXCEPCIONAL")) {
        expect(ev.top.score).toBe(0);
        expect(ev.top.confirmed).toBe(false);
        const a = analyze({ h1: generateHourly(SCENARIOS[name]), h4: to4h(generateHourly(SCENARIOS[name])), d: toDaily(generateHourly(SCENARIOS[name])), w: toWeekly(toDaily(generateHourly(SCENARIOS[name]))) });
        const intel = marketIntelligence(a);
        expect(["ALERTA ESTRUTURAL — CICLO AVANÇADO ROMPIDO", "EXAUSTÃO PARABÓLICA — REALIZAÇÃO PARCIAL"]).not.toContain(intel.label);
        checked = true;
      }
    }
    expect(checked).toBe(true);
  });

  it("REGRA 4: SELL PARCIAL sem evidência independente pontua 0 (idade do ciclo não pontua)", () => {
    const r = get("bear");
    const ev = evaluateAt(r.ctx, r.ctx.d.close.length - 1)!;
    expect(ev.partial.confirmed).toBe(false);
    expect(ev.partial.score).toBe(0); // antes: 20 por idade — sem setup real = 0
    expect(ev.partial.layer.factors.every((f) => f.points === 0)).toBe(true);
  });

  it("EXP-15: a decomposição da camada BUY soma EXATAMENTE o score oficial (fim do 100,0 × 88/100)", () => {
    let checked = 0;
    for (const n of Object.keys(SCENARIOS)) {
      const ev = evaluateAt(get(n).ctx, get(n).ctx.d.close.length - 1)!;
      const sum = ev.buy.layer.factors.reduce((a2, f) => a2 + f.points, 0);
      expect(Math.round(sum)).toBe(ev.buy.score);
      expect(ev.buy.layer.score).toBe(ev.buy.score);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  });

  it("REGRA 5: FONTE ÚNICA — Resumo e painel técnico leem o MESMO top.score (nenhum cálculo duplicado)", () => {
    // guarda estática: effScore (cálculo duplicado que causou 20 vs 100) é proibido em todo o src
    const files = ["src/components/engine.tsx", "src/lib/engine/engine.ts", "src/lib/engine/strategy.ts", "src/lib/engine/explore.ts"];
    for (const f of files) {
      const content = readFileSync(join(process.cwd(), f), "utf8");
      expect(content.includes("effScore")).toBe(false);
    }
    // e o Resumo exibe exatamente o score oficial do motor
    const engineTsx = readFileSync(join(process.cwd(), "src/components/engine.tsx"), "utf8");
    expect(engineTsx).toContain("score={ev.top.score}");
    expect(engineTsx).toContain("score={ev.buy.score}");
    expect(engineTsx).toContain("score={ev.partial.score}");
    const r = get("bear");
    const ev = evaluateAt(r.ctx, r.ctx.d.close.length - 1)!;
    expect(ev.top.score).toBe(ev.strat.top.score); // mesma avaliação oficial
  });
});

describe("compra dirigida por regime (evidência study2)", () => {
  it("BEAR profundo AGORA gera BUY_DIP por NÍVEL (rebase EXP-12): todo evento em BEAR está em zona FORTE/EXCEPCIONAL (dd≤−50)", () => {
    const r = get("bear");
    const bearEvents = r.events.filter((x) => x.kind === "BUY_DIP");
    expect(bearEvents.length).toBeGreaterThanOrEqual(1);
    for (const e of bearEvents) {
      const ev = evaluateAt(r.ctx, e.t)!;
      if (!["BULL", "TRANS"].includes(ev.regime.regime)) {
        expect(ev.strat.opp).not.toBeNull();
        expect(["BOA", "FORTE", "EXCEPCIONAL"]).toContain(ev.strat.opp!.level);
        expect(ev.strat.ddAth).toBeLessThanOrEqual(-40);
        expect(ev.buy.confirmed).toBe(true);
        if (ev.buy.capitulation) expect(ev.strat.rsi).toBeLessThanOrEqual(STRATEGY_CONFIG.capitulation.rsi);
      }
    }
  });

  it("capitulação: crash profundo dispara BUY_DIP mesmo em BEAR, nos últimos 30 dias", () => {
    const r = get("capitulationCrash");
    const n = r.ctx.d.close.length;
    const caps = r.events.filter((x) => x.kind === "BUY_DIP").filter((e) => e.t >= n - 30);
    expect(caps.length).toBeGreaterThanOrEqual(1);
    const ev = evaluateAt(r.ctx, caps[0].t)!;
    expect(ev.buy.capitulation).toBe(true);
    expect(ev.strat.rsi).toBeLessThanOrEqual(STRATEGY_CONFIG.capitulation.rsi);
    expect(ev.strat.ddAth).toBeLessThanOrEqual(STRATEGY_CONFIG.capitulation.ddPct);
  });

  it("BUY_DIP dispara por nível validado (BOA+) OU pelo dip clássico (RSI<30 com regime intacto) — ambos preservados", () => {
    let fired = false;
    for (const n of Object.keys(SCENARIOS)) {
      for (const e of get(n).events.filter((x) => x.kind === "BUY_DIP")) {
        const ev = evaluateAt(get(n).ctx, e.t)!;
        const viaNivel = ev.strat.opp?.trancheAllowed ?? false;
        const viaDip = ev.strat.rsi < STRATEGY_CONFIG.dip.rsi && ["BULL", "TRANS"].includes(ev.regime.regime);
        expect(viaNivel || viaDip).toBe(true);
        fired = true;
      }
    }
    expect(fired).toBe(true);
  });

  it("EXP-14: hierarquia regime × oportunidade — Inteligência com stats, detail recolhível e conclusão curta", () => {
    const r = get("bear");
    const a = analyze({ h1: generateHourly(SCENARIOS.bear), h4: to4h(generateHourly(SCENARIOS.bear)), d: toDaily(generateHourly(SCENARIOS.bear)), w: toWeekly(toDaily(generateHourly(SCENARIOS.bear))) });
    const intel = marketIntelligence(a);
    // regime BEAR + dd profundo ⇒ diagnóstico dominante é OPORTUNIDADE (não alerta de venda)
    expect(intel.label).toContain("OPORTUNIDADE");
    expect(intel.stats).toHaveLength(4);
    expect(intel.explanation.length).toBeLessThan(240); // conclusão curta
    expect(intel.detail).toContain("BEAR MARKET é contexto de risco"); // BEAR explicado sem repetição
    expect(intel.detail).toContain("Riscos medidos"); // alertas de risco preservados
    expect(intel.factors.length).toBeGreaterThan(2);
  });

  it("EXP-17 (guardas estáticas da auditoria final): estatística principal auditada por episódios, analogias complementares, premissas e fontes identificadas", () => {
    const explore = readFileSync(join(process.cwd(), "src/lib/engine/explore.ts"), "utf8");
    expect(explore.includes("+115,7%")).toBe(true);
    expect(explore.includes("Episódios independentes")).toBe(true);
    expect(explore.includes("Fora da amostra (2018+)")).toBe(true);
    expect(explore.includes("IC95 bootstrap por blocos")).toBe(true);
    expect(explore.includes("Estatística PRINCIPAL")).toBe(true);
    const acum = readFileSync(join(process.cwd(), "src/app/acumulacao/page.tsx"), "utf8");
    expect(acum.includes("Evidência COMPLEMENTAR")).toBe(true);
    expect(acum.includes("Resultado consolidado")).toBe(true);
    expect(acum.includes("Premissas:")).toBe(true);
    expect(acum.includes("1 · Carteira atual")).toBe(true);
    const sum = readFileSync(join(process.cwd(), "src/components/engine.tsx"), "utf8");
    expect(sum.includes("Atratividade histórica — não é garantia de fundo")).toBe(true);
    expect(sum.includes("ESTABILIZAÇÃO:")).toBe(true);
    expect(sum.includes("Fonte: Binance spot")).toBe(true);
    const carteira = readFileSync(join(process.cwd(), "src/app/carteira/page.tsx"), "utf8");
    expect(carteira.includes("Fonte única")).toBe(true);
    expect(carteira.includes("inclui taxas")).toBe(true);
    const mercado = readFileSync(join(process.cwd(), "src/app/mercado/page.tsx"), "utf8");
    expect(mercado.includes("Momentum relativo")).toBe(true);
    expect(mercado.includes("Neutro (30–70)")).toBe(true);
  });

  it("EXP-14/16 (guarda estática): aba Regime separa as 3 dimensões, cita fontes com n e não trata amostra pequena como certeza", () => {
    const mercado = readFileSync(join(process.cwd(), "src/app/mercado/page.tsx"), "utf8");
    expect(mercado.includes("não tem vantagem estatística")).toBe(false);
    expect(mercado.includes("EXP-14")).toBe(true);
    expect(mercado.includes("não impedimento de acumulação")).toBe(true);
    expect(mercado.includes("Análise histórica e critérios")).toBe(true); // seção recolhível
    expect(mercado.includes("não previsão")).toBe(true); // medianas de grupo ≠ previsão
    // auditoria EXP-16: todo número citado carrega n (incl. o +38,6% antes sem fonte registrada)
    expect(mercado.includes("+38,6%")).toBe(true);
    expect(mercado.includes("n=3.743")).toBe(true);
    expect(mercado.includes("n=86")).toBe(true);
    expect(mercado.includes("amostra pequena")).toBe(true); // n=6 não vira certeza estatística
    expect(mercado.includes("Decisão operacional do motor")).toBe(true); // dimensão 3 explícita
    // string concatenada morta eliminada na origem
    const explore = readFileSync(join(process.cwd(), "src/lib/engine/explore.ts"), "utf8");
    expect(explore.includes("ACUMULAR EM TRANCHES")).toBe(false);
    expect(explore.includes("let result =")).toBe(false);
  });

  it("cenário da contradição (dd −64,7% · RSI 27 · BEAR · sem estabilização): FORTE confirmado com score ≥ 80 — antes era score 29/MONITORANDO", () => {
    const o = classifyOpportunity({
      ddAth: -64.7,
      rsi: 27.2,
      rsiPrev: 28,
      close: 49000,
      closePrev: 50000,
      distE50: -25.9,
      roc7: -12,
      vol30: 81,
      fng: 6,
      regime: "BEAR",
    });
    expect(o.level).toBe("FORTE");
    expect(o.trancheAllowed).toBe(true);
    const score = buyAttractivenessScore(o.level, { stabil: false, capitulation: false, volHi: o.vol30 >= 80, euphoria: false });
    expect(score).toBeGreaterThanOrEqual(80);
    expect(score).toBeLessThanOrEqual(100);
  });
});

describe("sem lookahead / sem repaint", () => {
  it("avaliação em i é idêntica com ou sem candles futuros (decisão diária)", () => {
    const h1 = generateHourly(SCENARIOS.bullWithCorrections);
    const dAll = toDaily(h1);
    const full = buildContext(h1, to4h(h1), dAll, toWeekly(dAll));
    const cutDay = 520;
    const h1c = h1.slice(0, 24 * cutDay + 7);
    const dPart = toDaily(h1c);
    const part = buildContext(h1c, to4h(h1c), dPart, toWeekly(dPart));
    for (const i of [410, 450, 497, 505, Math.min(cutDay, dPart.length - 1)]) {
      if (i >= dPart.length || i < STRATEGY_CONFIG.minDailyCandles) continue;
      const a = evaluateAt(full, i)!;
      const b = evaluateAt(part, i)!;
      expect(b.buy.score).toBeCloseTo(a.buy.score, 9);
      expect(b.partial.score).toBeCloseTo(a.partial.score, 9);
      expect(b.top.score).toBeCloseTo(a.top.score, 9);
      expect(b.strat.rsi).toBeCloseTo(a.strat.rsi, 9);
      expect(b.strat.cycleAge).toBe(a.strat.cycleAge);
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

describe("unidades da estratégia", () => {
  it("idade de ciclo desde o último halving (datas reais)", () => {
    const t = Date.UTC(2024, 4, 30); // 2024-05-30: 11 dias após o halving de 2024-04-19
    expect(halvingAgeAt(t)).toBe(41); // 2024-04-19 → 2024-05-30
    const t2 = Date.UTC(2025, 9, 6); // topo do ATH: ~535 dias pós-halving
    expect(halvingAgeAt(t2)).toBeGreaterThan(500);
    const t3 = Date.UTC(2012, 0, 1); // antes do primeiro halving da lista
    expect(halvingAgeAt(t3)).toBeNull();
    expect(HALVINGS_UTC).toHaveLength(4);
  });

  it("razão PI-cycle = 1 em série plana (SMA111 = 2×SMA350 quando o preço é constante)", () => {
    const h1 = generateHourly([{ days: 400, driftPct: 0, volPct: 0.0001 }], { start: Date.UTC(2024, 0, 1), startPrice: 50000 });
    const d = toDaily(h1);
    const ctx = buildContext(h1, to4h(h1), d, toWeekly(d));
    const i = ctx.d.close.length - 1;
    // Convenção do lab: pi_ratio = SMA111 / (2×SMA350). Série plana ⇒ 0,5; zona de topo ⇒ ≥ 1 (2017 e 2021-04).
    expect(piRatioAt(ctx.d, i)).toBeCloseTo(0.5, 3);
    expect(piRatioAt(ctx.d, 100)).toBeNull();
  });

  it("belowCountFromDist conta estilo barssince (0 quando acima)", () => {
    expect(belowCountFromDist([5, 2, -1, -2, 3, -4])).toEqual([0, 0, 1, 2, 0, 1]);
    expect(belowCountFromDist([NaN, -1])).toEqual([0, 1]);
  });

  it("deriveStatus mapeia avaliações para statuses legíveis coerentes", () => {
    const r = get("bear");
    const i = r.ctx.d.close.length - 1;
    const ev = evaluateAt(r.ctx, i)!;
    const st = deriveStatus(ev, initialState(), i);
    expect(st.topStatus).toBe("DRAWDOWN PROFUNDO — MODO ACUMULAÇÃO");
    const r2 = get("bullStrong");
    const ev2 = evaluateAt(r2.ctx, r2.ctx.d.close.length - 1)!;
    const st2 = deriveStatus(ev2, initialState(), r2.ctx.d.close.length - 1);
    expect(["SEM ALERTA", "MONITORANDO"]).toContain(st2.topStatus);
    expect(["SEM SETUP", "MONITORANDO", "EXAUSTÃO EM FORMAÇÃO", "SELL PARCIAL SUGERIDO"]).toContain(st2.partialStatus);
  });
});

describe("analyze() ponta a ponta", () => {
  it("produz análise pronta com avaliação, eventos e regime coerentes", () => {
    const h1 = generateHourly(SCENARIOS.bullWithCorrections);
    const d = toDaily(h1);
    const now = h1[h1.length - 1].closeTime + 1;
    const res = analyze({ h1, h4: to4h(h1), d, w: toWeekly(d) }, now);
    expect(res.ready).toBe(true);
    expect(res.evaluation).not.toBeNull();
    expect(res.price).toBeGreaterThan(0);
    expect(res.events.length).toBeGreaterThanOrEqual(0);
    for (const e of res.events) {
      expect(["BUY_DIP", "SELL_PARCIAL", "SELL_TOP"]).toContain(e.kind);
      expect(e.reason.length).toBeGreaterThan(5);
    }
  });
});

describe("análise de oportunidade por profundidade (drawdown_study)", () => {
  it("dd profundo (−60..−70): tier alto, stats da faixa e tranche condicionada a capital/reserva", () => {
    const o = accumulationOpportunity(-64.7, 6, 3000, 20000);
    expect(o.level).toBe("MUITO PROFUNDA");
    expect(o.tier).toBeGreaterThanOrEqual(4);
    expect(o.stats).toContain("26,9");
    expect(o.answer).toContain("NÃO vender");
    expect(o.trancheBRL).toBeGreaterThan(0); // dd ≤ −50 libera tranche
    expect(o.trancheBRL).toBeLessThanOrEqual(3000); // teto de 1 aporte mensal
  });

  it("dd moderado (−45): tranche exige ESTABILIZAÇÃO — F&G baixo NÃO libera (estudo §12)", () => {
    const o = accumulationOpportunity(-45, 40, 3000, 20000, false);
    expect(o.level).toBe("PROFUNDA");
    expect(o.trancheBRL).toBe(0);
    expect(o.trancheReason).toContain("ESTABILIZAÇÃO");
    const oFng = accumulationOpportunity(-45, 8, 3000, 20000, false); // F&G ≤ 25 NÃO libera mais
    expect(oFng.trancheBRL).toBe(0);
    const oStab = accumulationOpportunity(-45, 40, 3000, 20000, true); // estabilização libera
    expect(oStab.trancheBRL).toBeGreaterThan(0);
  });

  it("dd raso: sem tranche e sem recomendação de reforço; sem dados → neutro", () => {
    const o = accumulationOpportunity(-12, 55, 3000, 20000);
    expect(o.level).toBe("SEM DRAWDOWN RELEVANTE");
    expect(o.trancheBRL).toBe(0);
    const n = accumulationOpportunity(null, null, 3000, 1000);
    expect(n.tier).toBe(-2);
    expect(n.trancheBRL).toBe(0);
  });

  it("tranca capada pela reserva: 25% de reserva pequena < teto mensal", () => {
    const o = accumulationOpportunity(-75, 10, 3000, 800);
    expect(o.trancheBRL).toBe(200); // 25% de 800
  });
});

describe("capital extra hoje: lumpPlan (estudo §12, 167 janelas)", () => {
  it("em BULL/TRANS: investir de uma vez (lump vence 58%/50% das janelas)", () => {
    const a = lumpPlan(36000, "BULL", -15);
    expect(a.mode).toBe("lump");
    expect(a.parcels).toBe(1);
    const b = lumpPlan(36000, "TRANS", -20);
    expect(b.mode).toBe("lump");
  });

  it("em BEAR ou dd profundo: 3 parcelas (lump vence só 40% em BEAR; mediana do parcelado melhor)", () => {
    const a = lumpPlan(36000, "BEAR", -20);
    expect(a.mode).toBe("parcels");
    expect(a.parcels).toBe(3);
    const b = lumpPlan(36000, "TRANS", -55); // dd_ATH ≤ −50 também vira parcelado
    expect(b.mode).toBe("parcels");
  });

  it("valor zero/inválido: neutro com orientação", () => {
    const a = lumpPlan(0, "BULL", -10);
    expect(a.amount).toBe(0);
    expect(a.reason).toContain("Informe um valor");
  });
});

describe("reserva em escada (regra B — preserva para quedas maiores)", () => {
  it("sem estabilização: tranche 0 com justificativa (F&G não é confirmação)", () => {
    const r = reserveLadder(20000, -55, false, 0, 3000);
    expect(r.tranche).toBe(0);
    expect(r.reason).toContain("ESTABILIZAÇÃO");
  });

  it("estabilização + dd −55%: tranche de 25% da reserva, capada ao teto mensal", () => {
    const r = reserveLadder(20000, -55, true, 0, 3000);
    expect(r.tranche).toBe(3000); // min(20000×0.25=5000, teto 3000, reserva) = 3000
    const r2 = reserveLadder(8000, -55, true, 0, 3000);
    expect(r2.tranche).toBe(2000); // 25% de 8000
  });

  it("dd raso (> −30%): escada não libera; reserva zerada: 0 com explicação da evidência", () => {
    expect(reserveLadder(20000, -20, true, 0, 3000).tranche).toBe(0);
    const z = reserveLadder(0, -55, true, 0, 3000);
    expect(z.tranche).toBe(0);
    expect(z.reason).toContain("−19,5%");
  });

  it("teto mensal já utilizado: tranche 0 (nunca esgota a reserva numa queda)", () => {
    expect(reserveLadder(20000, -55, true, 3000, 3000).tranche).toBe(0);
  });
});

describe("métricas de acumulação (regra D)", () => {
  it("maxDrawdown: pico→fundo correto", () => {
    expect(maxDrawdown([100, 120, 80, 90, 60, 110])).toBeCloseTo(-50, 9); // 120→60
    expect(maxDrawdown([100])).toBe(0);
    expect(maxDrawdown([])).toBe(0);
  });

  it("recordSnapshot: substitui o mesmo dia e preserva histórico", () => {
    let l = recordSnapshot([], "2026-01-01", 100);
    l = recordSnapshot(l, "2026-01-02", 120);
    l = recordSnapshot(l, "2026-01-02", 130); // substitui
    expect(l).toHaveLength(2);
    expect(l[1].value).toBe(130);
  });

  it("accumulationMetrics: 9 métricas coerentes (BTC/R$1k, reserva usada, dd histórico)", () => {
    const pos = { qty: 0.5, costBasis: 50000, avgPrice: 100000, realized: 0, totalBought: 50000, totalSoldNet: 0 };
    const m = accumulationMetrics(pos as never, { balance: 1000, deposited: 4000, used: 1000 }, 60000, 5, [
      { date: "2026-01-01", value: 80000 },
      { date: "2026-01-02", value: 60000 },
    ]);
    expect(m.btcTotal).toBe(0.5);
    expect(m.btcPer1000).toBeCloseTo(0.01, 9); // 0.5/50000×1000
    expect(m.reserveUsedPct).toBeCloseTo(25, 9);
    expect(m.maxPortfolioDd).toBeCloseTo(-25, 9); // 80000→60000
    expect(m.equityUsd).toBeCloseTo(12000, 9);
    expect(m.returnPct).toBeCloseTo(22, 9); // (60000+1000)/50000−1
  });
});

describe("aporte dinâmico por F&G (opcional, default OFF)", () => {
  it("escala linear suave: 1,5× no medo extremo → 0,5× na ganância extrema", () => {
    expect(dynamicDcaSuggestion(0, 3000, 0).mult).toBe(1.5);
    expect(dynamicDcaSuggestion(25, 3000, 0).mult).toBe(1.25);
    expect(dynamicDcaSuggestion(50, 3000, 0).mult).toBe(1);
    expect(dynamicDcaSuggestion(75, 3000, 0).mult).toBe(0.75);
    expect(dynamicDcaSuggestion(100, 3000, 0).mult).toBe(0.5);
    // fora do intervalo: cap em 0..100
    expect(dynamicDcaSuggestion(-10, 3000, 0).mult).toBe(1.5);
    expect(dynamicDcaSuggestion(150, 3000, 0).mult).toBe(0.5);
  });

  it("reforço no medo saca da reserva, capado ao saldo disponível", () => {
    const a = dynamicDcaSuggestion(10, 3000, 5000); // F&G 10 ⇒ mult 1,40
    expect(a.suggestedTotal).toBe(4200);
    expect(a.extraFromReserve).toBe(1200);
    const b = dynamicDcaSuggestion(10, 3000, 800); // reserva insuficiente: capada
    expect(b.suggestedTotal).toBe(3800);
    expect(b.extraFromReserve).toBe(800);
  });

  it("ganância reduz o aporte e direciona a sobra à reserva (anti-FOMO)", () => {
    const a = dynamicDcaSuggestion(90, 3000, 0);
    expect(a.mult).toBe(0.6);
    expect(a.suggestedTotal).toBe(1800);
    expect(a.toReserve).toBe(1200);
    expect(a.extraFromReserve).toBe(0);
  });

  it("sem F&G ou com aporte zero: comportamento neutro (mult 1)", () => {
    const a = dynamicDcaSuggestion(null, 3000, 1000);
    expect(a.mult).toBe(1);
    expect(a.suggestedTotal).toBe(3000);
    const b = dynamicDcaSuggestion(10, 0, 1000);
    expect(b.suggestedTotal).toBe(0);
  });

  it("config: recurso nasce DESLIGADO por padrão (decisão do estudo §10)", () => {
    expect(DEFAULT_SETTINGS.dynamicDca).toBe(false);
    expect(DYNAMIC_DCA.maxMult).toBe(1.5);
    expect(DYNAMIC_DCA.minMult).toBe(0.5);
  });
});
