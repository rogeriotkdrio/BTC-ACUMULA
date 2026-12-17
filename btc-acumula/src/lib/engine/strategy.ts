/**
 * ACUMULA-1 — núcleo de decisão do BTC ACUMULA (v4.0, substitui o score 40/40/20 do Pine v3.3).
 *
 * Cada regra abaixo foi submetida a backtest com dados reais da Binance (2017-08→2026-12) e
 * validação walk-forward (dev 2018-2022, OOS 2023-2026) — ver research/RELATORIO_FINAL.md.
 * Resumo da evidência:
 *  - Compra dirigida por regime: RSI<30 com regime BULL/TRANS é o gatilho de compra com melhor
 *    estatística (mediana 180d +97,7% vs +35,2% do baseline; n=48). F&G baixo ISOLADO não tem
 *    vantagem (medianas negativas) — entra só como contexto.
 *  - SELL PARCIAL (exaustão parabólica): regime BULL + idade pós-halving > 250d + preço > EMA50
 *    +26% + RSI > 74. Nos 5 disparos históricos, o preço caiu nos 90d seguintes em 5/5
 *    (MAE mediano −20%). Seguido com disciplina, acumulou +3,3% BTC e +3,4% R$ vs DCA puro,
 *    com drawdown máximo 5,6 p.p. menor (−69,1% vs −74,7%).
 *  - SELL TOPO (alerta estrutural, NÃO automático): idade > 300d + drawdown do ATH < −20% +
 *    regime ≠ BULL. Vender tudo nesse ponto historicamente NÃO supera o DCA (vende tarde);
 *    o alerta orienta realização máxima PARCIAL e reentrada.
 *  - MANTER é o estado default: comprar e segurar (DCA) foi o benchmark mais difícil de bater
 *    em BTC acumulado e em R$ — nenhum timing testado superou de forma robusta.
 *
 * Integridade: funções puras, somente candles FECHADOS, nenhum uso de informação futura.
 * O app nunca executa ordens — todo sinal é informativo.
 */
import type { Candle, Regime } from "../types";
import { fac, layer, type Check, type Factor } from "./util";
import { detectRegime, type RegimeResult } from "./regime";
import type { Features } from "../indicators";

/** Datas dos halvings (UTC). Idade do ciclo = dias desde o último halving anterior ao candle. */
export const HALVINGS_UTC = [
  "2012-11-28",
  "2016-07-09",
  "2020-05-11",
  "2024-04-19",
  // próximos: 2028-04 (estimativa — não usado para idade)
];

export const STRATEGY_CONFIG = {
  /** SELL PARCIAL — exaustão parabólica (evidência: 5/5 precedidas de queda; platô 22-30% × 72-76 × 0,10-0,20 × 200-350d). */
  para: { distEma50Pct: 26, rsi: 74, minCycleAgeDays: 250, sellFraction: 0.15, cooldownDays: 45 },
  /** Alerta estrutural (advisory): não é ordem; orienta parcelas pequenas + reentrada. */
  top: { minCycleAgeDays: 300, drawdownPct: -20 },
  /** Compra em dip com estrutura intacta (melhor gatilho do study2). */
  dip: { rsi: 30, regimeOk: ["BULL", "TRANS"] as Regime[], cooldownDays: 7 },
  /** CAPITULAÇÃO (a versão lucrativa de "comprar no medo"): lavagem aguda + queda profunda.
   *  Evidência (RELATORIO_FINAL.md §8b): RSI≤25 & dd365≤−50% → mediana 180d +44,4% / 365d +66,3%
   *  (n=51, inclui fundos em BEAR). O F&G≤10 cruza NÃO funciona (180d −3,4% a −17,7%): medo
   *  persiste durante a queda; RSI baixo marca a lavagem aguda que antecede o quique. */
  capitulation: { rsi: 25, ddPct: -50 },
  /** Regime diário: mesmo critério simples do app (EMA200/EMA50/slope). */
  minDailyCandles: 365,
} as const;

export type SignalKind = "BUY_DIP" | "SELL_PARCIAL" | "SELL_TOP";

export interface SignalEvent {
  kind: SignalKind;
  time: number;
  price: number;
  /** score da camada no candle de emissão */
  score: number;
  /** texto curto do motivo (já em linguagem humana) */
  reason: string;
}

export type BuyStatus = "SEM OPORTUNIDADE" | "MONITORANDO" | "JANELA DE ACUMULAÇÃO" | "DIP CONFIRMADO";
export type PartialStatus = "SEM SETUP" | "MONITORANDO" | "EXAUSTÃO EM FORMAÇÃO" | "SELL PARCIAL SUGERIDO";
export type TopStatus = "SEM ALERTA" | "MONITORANDO" | "ESTRUTURA EM DETERIORAÇÃO" | "ALERTA ESTRUTURAL ATIVO";

/** Idade do ciclo (dias desde o último halving) na data do candle diário i. */
export function halvingAgeAt(candleTimeMs: number): number | null {
  const d = new Date(candleTimeMs).toISOString().slice(0, 10);
  const past = HALVINGS_UTC.filter((h) => h <= d);
  if (past.length === 0) return null;
  const last = new Date(past[past.length - 1] + "T00:00:00Z").getTime();
  return Math.floor((candleTimeMs - last) / 86_400_000);
}

/** Razão PI-cycle (111SMA / 2×350SMA): ≥1 = zona que antecedeu os topos de 2017 e 2021-04 (não disparou em 2021-11/2025). Contexto apenas. */
export function piRatioAt(d: Features, i: number): number | null {
  const closes = d.close;
  if (i < 349) return null;
  const sma = (n: number) => {
    let s = 0;
    for (let j = i - n + 1; j <= i; j++) s += closes[j];
    return s / n;
  };
  const s111 = sma(111);
  const s350 = sma(350);
  return s350 > 0 ? s111 / (2 * s350) : null;
}

export interface StrategyEval {
  regime: RegimeResult;
  /** idade do ciclo em dias (desde o último halving) */
  cycleAge: number | null;
  /** drawdown % do fechamento vs máxima rolling de 365d (close) */
  dd365: number;
  /** distância % da EMA50 */
  distE50: number;
  rsi: number;
  fng: number | null;
  piRatio: number | null;
  buy: { score: number; layer: ReturnType<typeof layer>; checks: Check[]; action: string; confirmed: boolean; capitulation: boolean };
  partial: { score: number; layer: ReturnType<typeof layer>; checks: Check[]; action: string; confirmed: boolean; fraction: number };
  top: { score: number; layer: ReturnType<typeof layer>; checks: Check[]; action: string; confirmed: boolean };
}

/** Avaliação da estratégia no candle DIÁRIO fechado de índice i (somente passado). */
export function evaluateStrategy(d: Features, i: number, fng: number | null): StrategyEval | null {
  const C = STRATEGY_CONFIG;
  const regime = detectRegime(d, i);
  if (!regime) return null;
  if (i < C.minDailyCandles - 1) return null;
  const rsi = d.rsi[i];
  const dist = d.distEma50[i];
  const dd = d.drawdown365[i];
  const close = d.close[i];
  if ([rsi, dist, dd, close].some((v) => Number.isNaN(v))) return null;
  const cycleAge = halvingAgeAt(d.candles[i].closeTime);
  const pi = piRatioAt(d, i);

  // ---------------- BUY — janela de acumulação (regime intacto + sobrevenda) ----------------
  const regimeOkBuy = C.dip.regimeOk.includes(regime.regime);
  const rsiDepth = Math.max(0, (C.dip.rsi + 6 - rsi) / (C.dip.rsi + 6)); // 0 em RSI=36, 1 em RSI≤0
  const fngFear = fng !== null ? Math.max(0, (45 - fng) / 45) : 0;
  const noExhaustion = !(regime.regime === "BULL" && cycleAge !== null && cycleAge > C.para.minCycleAgeDays && dist > C.para.distEma50Pct && rsi > C.para.rsi);
  // Rota 1 (dip clássico): RSI<30 com regime BULL/TRANS intacto
  const dipRoute = regimeOkBuy && rsi < C.dip.rsi && noExhaustion;
  // Rota 2 (capitulação): RSI≤25 + queda > 50% — válida MESMO em BEAR (evidência §8b)
  const capRoute = rsi <= C.capitulation.rsi && dd <= C.capitulation.ddPct;
  const buyChecks: Check[] = capRoute
    ? [
        { label: `RSI diário ≤ ${C.capitulation.rsi} (lavagem aguda: ${rsi.toFixed(0)})`, ok: true },
        { label: `Queda > ${-C.capitulation.ddPct}% da máxima de 365d (${dd.toFixed(0)}%)`, ok: true },
        { label: "Padrão de capitulação histórica — mediana +44% em 180d (n=51)", ok: true },
      ]
    : [
        { label: `Regime ${regime.regime} (estrutura de alta/transição intacta)`, ok: regimeOkBuy },
        { label: `RSI diário < ${C.dip.rsi} (sobrevenda com regime preservado)`, ok: rsi < C.dip.rsi },
        { label: "Sem sinal de exaustão ativo", ok: noExhaustion },
      ];
  const buyLayer = layer([
    fac("rsi", "RSI diário em sobrevenda", 45, rsiDepth),
    fac("regime", "Regime de alta/transição preservado", 30, regimeOkBuy ? 1 : 0),
    fac("fng", "Medo no índice real (contexto)", 15, fngFear),
    fac("dd", "Desconto vs máxima de 365d", 10, Math.max(0, -dd / 50)),
  ]);
  const buyOk = dipRoute || capRoute;
  const buy = {
    score: buyLayer.score,
    layer: buyLayer,
    checks: buyChecks,
    confirmed: buyOk,
    capitulation: capRoute,
    action: buyOk
      ? capRoute
        ? "CAPITULAÇÃO HISTÓRICA — acumulação escalonada (aporte + reserva em 2-3 parcelas), mesmo em mercado baixista"
        : "JANELA DE ACUMULAÇÃO — aporte do mês + até 50% da reserva de oportunidade"
      : rsi < C.dip.rsi + 12 && regimeOkBuy
        ? "MONITORANDO dip — aguarde confirmação"
        : "Sem janela de acumulação",
  };

  // ---------------- SELL PARCIAL — exaustão parabólica em bull avançado ----------------
  const ageOkP = cycleAge !== null && cycleAge > C.para.minCycleAgeDays;
  const distOk = dist > C.para.distEma50Pct;
  const rsiOkP = rsi > C.para.rsi;
  const isBull = regime.regime === "BULL";
  const paraConfirmed = isBull && ageOkP && distOk && rsiOkP;
  const partialChecks: Check[] = [
    { label: `Regime BULL (realização só em alta — nunca em queda)`, ok: isBull },
    { label: `Idade do ciclo > ${C.para.minCycleAgeDays}d pós-halving (${cycleAge ?? "—"}d)`, ok: ageOkP },
    { label: `Preço > +${C.para.distEma50Pct}% da EMA50 (esticamento parabólico)`, ok: distOk },
    { label: `RSI diário > ${C.para.rsi} (momentum em exaustão)`, ok: rsiOkP },
  ];
  const partialLayer = layer([
    fac("dist", "Extensão sobre a EMA50", 35, (dist - C.para.distEma50Pct * 0.6) / (C.para.distEma50Pct * 1.6)),
    fac("rsi", "RSI diário em zona de exaustão", 35, (rsi - C.para.rsi * 0.8) / (C.para.rsi * 0.4)),
    fac("age", "Idade avançada do ciclo", 20, ageOkP ? 1 : Math.max(0, (cycleAge ?? 0) / C.para.minCycleAgeDays)),
    fac("fng", "Ganância (contexto)", 10, fng !== null ? Math.max(0, (fng - 55) / 45) : 0),
  ]);
  const partial = {
    score: partialLayer.score,
    layer: partialLayer,
    checks: partialChecks,
    action: paraConfirmed
      ? `SELL PARCIAL SUGERIDO — realizar ${C.para.sellFraction * 100}% da posição (caixa volta à reserva de oportunidade)`
      : isBull && ageOkP && (distOk || rsiOkP)
        ? "EXAUSTÃO EM FORMAÇÃO — monitorando"
        : "Sem setup de realização (manter posição)",
    confirmed: paraConfirmed,
    fraction: C.para.sellFraction,
  };

  // ---------------- SELL TOPO — alerta estrutural (advisory) ----------------
  const ageOkT = cycleAge !== null && cycleAge > C.top.minCycleAgeDays;
  const ddOk = dd < C.top.drawdownPct;
  const regimeBroken = regime.regime !== "BULL";
  const topConfirmed = ageOkT && ddOk && regimeBroken;
  const topChecks: Check[] = [
    { label: `Idade do ciclo > ${C.top.minCycleAgeDays}d (ciclo avançado)`, ok: ageOkT },
    { label: `Drawdown do ATH < ${C.top.drawdownPct}% (deterioração real, não ruído)`, ok: ddOk },
    { label: "Regime ≠ BULL (estrutura de alta quebrada)", ok: regimeBroken },
  ];
  const topLayer = layer([
    fac("dd", "Drawdown desde a máxima", 40, Math.min(1, -dd / 40)),
    fac("regime", "Regime fora de BULL", 35, regimeBroken ? 1 : 0),
    fac("age", "Idade do ciclo", 25, ageOkT ? 1 : Math.max(0, (cycleAge ?? 0) / C.top.minCycleAgeDays)),
  ]);
  const top = {
    score: topLayer.score,
    layer: topLayer,
    checks: topChecks,
    action: topConfirmed
      ? "ALERTA ESTRUTURAL ATIVO — ciclo avançado rompido. Núcleo permanece; realização máxima em parcelas pequenas; reentrada quando regime voltar a BULL acima da EMA200 (ou RSI < 45)"
      : regimeBroken && ageOkT
        ? "ESTRUTURA EM DETERIORAÇÃO — monitorando quebra"
        : "Sem alerta estrutural",
    confirmed: topConfirmed,
  };

  return { regime, cycleAge, dd365: dd, distE50: dist, rsi, fng, piRatio: pi, buy, partial, top };
}

/**
 * Replay diário com máquinas de estado (cooldowns por DIA, não por candle 1H):
 * emite no máximo 1 evento por tipo dentro da janela de cooldown; nunca repete o mesmo
 * evento consecutivo sem reset. Somente candles fechados — sem repaint.
 */
export interface StrategyState {
  lastDip: number;
  lastPara: number;
  lastTop: number;
  dipArmed: boolean;
}

export const initialStrategyState = (): StrategyState => ({ lastDip: -(10**9), lastPara: -(10**9), lastTop: -(10**9), dipArmed: false });

export function replayStrategy(d: Features, from = 0): { events: SignalEvent[]; state: StrategyState; last: { i: number; ev: StrategyEval } | null } {
  const events: SignalEvent[] = [];
  const st = initialStrategyState();
  const C = STRATEGY_CONFIG;
  let last: { i: number; ev: StrategyEval } | null = null;
  for (let i = Math.max(from, C.minDailyCandles - 1); i < d.close.length; i++) {
    const ev = evaluateStrategy(d, i, null);
    if (!ev) continue;
    last = { i, ev };
    const time = d.candles[i].closeTime;
    const price = d.close[i];
    // BUY_DIP: rota dip clássica (regime intacto) ou capitulação (RSI≤25 + dd>50%)
    if (ev.buy.confirmed && i - st.lastDip >= C.dip.cooldownDays) {
      st.lastDip = i;
      events.push({
        kind: "BUY_DIP",
        time,
        price,
        score: ev.buy.score,
        reason: ev.buy.capitulation
          ? `Capitulação: RSI ${ev.rsi.toFixed(0)} com queda ${ev.dd365.toFixed(0)}% — padrão histórico de fundo (+44% mediano em 180d)`
          : `RSI ${ev.rsi.toFixed(0)} com ${ev.regime.regime} intacto — janela de acumulação`,
      });
    }
    // SELL_PARCIAL: exaustão confirmada com cooldown
    if (ev.partial.confirmed && i - st.lastPara >= C.para.cooldownDays) {
      st.lastPara = i;
      events.push({
        kind: "SELL_PARCIAL",
        time,
        price,
        score: ev.partial.score,
        reason: `Exaustão parabólica: +${ev.distE50.toFixed(0)}% vs EMA50, RSI ${ev.rsi.toFixed(0)}, ciclo ${ev.cycleAge}d — sugerido realizar 15%`,
      });
    }
    // SELL_TOP: alerta estrutural (uma vez por episódio; rearme quando volta a BULL)
    if (ev.top.confirmed && i - st.lastTop >= 30) {
      st.lastTop = i;
      events.push({
        kind: "SELL_TOP",
        time,
        price,
        score: ev.top.score,
        reason: `Alerta estrutural: ciclo ${ev.cycleAge}d com queda de ${(-ev.dd365).toFixed(0)}% e regime ${ev.regime.regime}`,
      });
    }
  }
  return { events, state: st, last };
}

// ---------------- Aporte dinâmico por Medo & Ganância (OPCIONAL, default OFF) ----------------
/**
 * ESTUDO COMPLETO: research/RELATORIO_FINAL.md §10 (DCA Puro vs DCA Dinâmico, replicado
 * com dados validados 2018-2026, taxas 0,20%, F&G defasado, reserva contabilizada).
 * Resultado: NENHUMA escala testada (8 variantes) superou o aporte fixo em valor final
 * e BTC em janela alguma — as alegações de ROI maior do TradingView vêm de investir
 * MENOS (reserva parada não contabilizada), não de inteligência de timing.
 * A escala abaixo (linear suave) foi a de MENOR custo (−0,1% em 9 anos ≈ grátis) e é
 * oferecida como camada COMPORTAMENTAL opcional: reduz o aporte na ganância extrema
 * (anti-FOMO) e reforça no medo extremo sacando da reserva acumulada (disciplina).
 * Sempre desligada por padrão — o DCA fixo continua sendo a recomendação base.
 */
export const DYNAMIC_DCA = {
  maxMult: 1.5, // F&G 0 (medo extremo)
  minMult: 0.5, // F&G 100 (ganância extrema)
} as const;

export interface DynamicDcaSuggestion {
  /** multiplicador aplicado ao aporte mensal */
  mult: number;
  /** total sugerido para este mês (aporte + uso da reserva, já capado pela reserva disponível) */
  suggestedTotal: number;
  /** quanto deste total sai da reserva de oportunidade (0 se mult <= 1) */
  extraFromReserve: number;
  /** quanto do aporte normal vai para a reserva (mult < 1) */
  toReserve: number;
  /** rótulo do nível de sentimento */
  label: string;
  /** nota honesta exibida na UI */
  note: string;
}

/** Sugestão de aporte dinâmico (função pura). `fng` = valor real do dia anterior (sem lookahead). */
export function dynamicDcaSuggestion(fng: number | null, monthlyAmount: number, reserveAvailable: number): DynamicDcaSuggestion {
  const base = Math.max(0, monthlyAmount);
  const reserve = Math.max(0, reserveAvailable);
  if (fng === null || !Number.isFinite(fng) || base === 0) {
    return {
      mult: 1,
      suggestedTotal: base,
      extraFromReserve: 0,
      toReserve: 0,
      label: fng === null ? "sem F&G" : "",
      note: "Sem índice de Medo & Ganância válido: manter o aporte fixo do mês.",
    };
  }
  const f = Math.max(0, Math.min(100, fng));
  const mult = Math.round((DYNAMIC_DCA.maxMult - (f / 100) * (DYNAMIC_DCA.maxMult - DYNAMIC_DCA.minMult)) * 100) / 100;
  const label = f <= 25 ? "MEDO EXTREMO" : f <= 45 ? "MEDO" : f < 55 ? "NEUTRO" : f < 75 ? "GANÂNCIA" : "GANÂNCIA EXTREMA";
  let suggestedTotal = base * mult;
  let extraFromReserve = 0;
  let toReserve = 0;
  if (mult > 1) {
    extraFromReserve = Math.min(suggestedTotal - base, reserve);
    suggestedTotal = base + extraFromReserve;
  } else if (mult < 1) {
    toReserve = base - suggestedTotal;
  }
  return {
    mult,
    suggestedTotal: Math.round(suggestedTotal * 100) / 100,
    extraFromReserve: Math.round(extraFromReserve * 100) / 100,
    toReserve: Math.round(toReserve * 100) / 100,
    label,
    note:
      mult > 1
        ? `F&G ${f} (${label}): reforço de ${mult.toFixed(2)}× no aporte${extraFromReserve > 0 ? `, usando ${extraFromReserve.toFixed(0)} da reserva` : ""}.`
        : mult < 1
          ? `F&G ${f} (${label}): aporte reduzido para ${mult.toFixed(2)}× e ${toReserve.toFixed(0)} vão para a reserva (anti-FOMO).`
          : `F&G ${f} (${label}): aporte normal.`,
  };
}
