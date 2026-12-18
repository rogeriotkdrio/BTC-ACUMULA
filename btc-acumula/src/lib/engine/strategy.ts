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
import { recent, type Features } from "../indicators";
import { assessFromFeatures, buyAttractivenessScore, buyScoreParts, BUY_BASE, type OpportunityAssessment, type OpportunityLevel } from "./opportunity";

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
  /** Alerta estrutural (advisory): só pode sugerir redução com preço PERTO das máximas
   *  (dd_ATH > shallowAbove). Em drawdown profundo NUNCA sugere venda — vira análise de
   *  acumulação (estudo research/drawdown_study.py: vender em quebra custou −5,5% BTC;
   *  idade do ciclo e profundidade nunca são motivo de venda). */
  top: { minCycleAgeDays: 300, drawdownPct: -20, shallowAbove: -25 },
  /** Compra em dip com estrutura intacta (melhor gatilho do study2). */
  dip: { rsi: 30, regimeOk: ["BULL", "TRANS"] as Regime[], cooldownDays: 7 },
  /** CAPITULAÇÃO (a versão lucrativa de "comprar no medo"): lavagem aguda + queda profunda.
   *  Evidência (RELATORIO_FINAL.md §8b): RSI≤25 & dd365≤−50% → mediana 180d +44,4% / 365d +66,3%
   *  (n=51, inclui fundos em BEAR). O F&G≤10 cruza NÃO funciona (180d −3,4% a −17,7%): medo
   *  persiste durante a queda; RSI baixo marca a lavagem aguda que antecede o quique. */
  capitulation: { rsi: 25, ddPct: -50 }, // dd medido vs MÁXIMA HISTÓRICA (drawdownATH), não janela de 365d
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

export type BuyStatus =
  | "SEM OPORTUNIDADE"
  | "CAUTELA — SEM COMPRA EXTRA"
  | "AGUARDAR COMPRAS EXTRAS"
  | "DCA NORMAL"
  | "OPORTUNIDADE DE COMPRA"
  | "OPORTUNIDADE FORTE"
  | "OPORTUNIDADE EXCEPCIONAL";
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
  /** drawdown % vs MÁXIMA HISTÓRICA da janela carregada (~2,7 anos no diário) — profundidade real de ciclo */
  ddAth: number;
  /** distância % da EMA50 */
  distE50: number;
  rsi: number;
  fng: number | null;
  piRatio: number | null;
  buy: { score: number; layer: ReturnType<typeof layer>; checks: Check[]; action: string; confirmed: boolean; capitulation: boolean; dip: boolean };
  partial: { score: number; layer: ReturnType<typeof layer>; checks: Check[]; action: string; confirmed: boolean; fraction: number };
  top: { score: number; layer: ReturnType<typeof layer>; checks: Check[]; action: string; confirmed: boolean; blocked: boolean };
  /** Motor de oportunidade ACUMULA-2 (EXP-10) no mesmo candle */
  opp: OpportunityAssessment | null;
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
  const ddAth = d.drawdownATH[i];
  const close = d.close[i];
  if ([rsi, dist, dd, ddAth, close].some((v) => Number.isNaN(v))) return null;
  const cycleAge = halvingAgeAt(d.candles[i].closeTime);
  const pi = piRatioAt(d, i);
  // Motor de oportunidade ACUMULA-2 (missão 2026-12-18; calibrado no EXP-10)
  const opp = assessFromFeatures(d, i, fng, regime.regime, ddAth);

  // ---------------- BUY — atratividade de acumulação (REBASE EXP-12) ----------------
  // O gate antigo era moldado por TENDÊNCIA (fator regime 30 pts zerava em BEAR; rota única
  // RSI<30 com BULL/TRANS): só 116 dias de janela em 14 anos e 98 dias de RSI<30 & dd≤−40 em
  // BEAR perdidos (mediana 365d +58,8%) — a contradição apontada pelo usuário em 2026-12-18.
  // AGORA: score/estados derivam dos NÍVEIS VALIDADOS (ACUMULA-2); BEAR é CONTEXTO DE RISCO,
  // não impedimento. A rota dip clássica (RSI<30 com regime intacto, +97,7% 180d) é PRESERVADA
  // como gatilho tático adicional; capitulação vira fator, não única rota.
  const stabil = opp ? opp.factors.some((f) => f.key === "stabil") : false;
  const capRoute = opp ? opp.factors.some((f) => f.key === "cap") : rsi <= C.capitulation.rsi && ddAth <= C.capitulation.ddPct;
  const noExhaustion = !(regime.regime === "BULL" && cycleAge !== null && cycleAge > C.para.minCycleAgeDays && dist > C.para.distEma50Pct && rsi > C.para.rsi);
  // EXP-14: o gate de regime do dip clássico é baseado em evidência, não em preconceito contra BEAR —
  // dip RASO em bear (queda <40%) continuou caindo em 10/10 casos históricos (365d −29,5%); o dip
  // PROFUNDO em BEAR já é coberto pelos níveis (FORTE, f365 +58,8%, 74% pos) — nada é proibido por regime.
  const dipRoute = C.dip.regimeOk.includes(regime.regime) && rsi < C.dip.rsi && noExhaustion;
  const volHi = opp ? opp.vol30 >= 80 : false;
  const euphoria = fng !== null && fng >= 75 && dist >= 25;
  const buyScore = buyAttractivenessScore(opp?.level ?? null, { stabil, capitulation: capRoute, volHi, euphoria });
  // CAMADA DE EXIBIÇÃO = a MESMA aritmética do score oficial (auditoria EXP-15): a soma dos
  // fatores abaixo É o buyScore — fim da divergência "Score 100,0" × "88/100" (a versão antiga
  // alocava pesos que somavam menos que o score quando um modulador estava inativo).
  const mods = buyScoreParts({ stabil, capitulation: capRoute, volHi, euphoria });
  const buyChecks: Check[] = [];
  if (opp) {
    for (const f of opp.factors) buyChecks.push({ label: `${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`, ok: true });
    for (const f of opp.contra.slice(0, 3)) buyChecks.push({ label: `${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`, ok: false });
    buyChecks.push({
      label: `Nível atribuído pelo motor ACUMULA-2: ${opp.label}${opp.trancheAllowed ? " — tranche da reserva liberada (escada, teto mensal)" : " — sem reforço nesta zona"}`,
      ok: opp.trancheAllowed,
    });
    if (dipRoute && !opp.trancheAllowed) buyChecks.push({ label: `Dip clássico ativo: RSI ${rsi.toFixed(0)} com regime ${regime.regime} intacto (mediana 180d +97,7% — study2)`, ok: true });
  } else {
    buyChecks.push({ label: "Sem dados suficientes para o motor de oportunidade", ok: false });
  }
  // camada de exibição: alocação proporcional do score (o cabeçalho mostra o MESMO número)
  const buyLayer = layer(
    opp !== null && buyScore !== null && buyScore > 0
      ? [
          fac("nivel", `Nível do motor de oportunidade: ${opp.label} (base)`, 90, (opp ? BUY_BASE[opp.level] : 0) / 90),
          fac("estabil", "Estabilização de preço (RSI↑ e fechamento↑)", 5, stabil ? 1 : 0),
          fac("capitul", "Capitulação aguda (RSI≤25 em dd≥50%)", 3, capRoute ? 1 : 0),
          fac("volcapit", "Volatilidade de capitulação (vol30 ≥ 80%)", 2, volHi ? 1 : 0),
          // fator NEGATIVO (desconto) — construído direto: fac() limita frac a [0,1]
          { key: "euforia", label: "Desconto por euforia (F&G ≥ 75 e +25% sobre EMA50)", points: mods.euphoria, max: 10 },
        ]
      : [],
  );
  const buyOk = (opp?.trancheAllowed ?? false) || dipRoute;
  const BUY_ACTION: Record<OpportunityLevel, string> = {
    EXCEPCIONAL: "OPORTUNIDADE EXCEPCIONAL — DCA integral + escada da reserva em tranches (teto mensal); aporte adaptativo 2× se o modo opcional estiver ligado. BEAR aqui é contexto de risco, não impedimento",
    FORTE: "OPORTUNIDADE FORTE — DCA integral + tranches da reserva conforme a escada (estabilização refina o momento; teto mensal; MAE −21% mediano)",
    BOA: "BOA OPORTUNIDADE — DCA integral + tranche pequena da reserva (teto mensal)",
    NORMAL: "DCA NORMAL — manter o aporte integral; reserva preservada para profundidade maior",
    AGUARDAR_EXTRA: "AGUARDAR COMPRAS EXTRAS — mercado caro/esticado: aporte-base segue integral; extras desligados (anti-FOMO validado)",
    ALERTA_RISCO: "CAUTELA — choque/euforia: o aporte-base NUNCA é cancelado (regra A); extras desligados; nenhuma venda automática por isto",
  };
  const buy = {
    score: buyScore ?? 0,
    layer: buyLayer,
    checks: buyChecks,
    confirmed: buyOk,
    capitulation: capRoute,
    dip: dipRoute && !opp?.trancheAllowed,
    action: opp ? BUY_ACTION[opp.level] : "Sem dados — aguardando candles suficientes para o motor de oportunidade",
  };

  // ---------------- SELL PARCIAL — exaustão parabólica em bull avançado ----------------
  const ageOkP = cycleAge !== null && cycleAge > C.para.minCycleAgeDays;
  const distOk = dist > C.para.distEma50Pct;
  const rsiOkP = rsi > C.para.rsi;
  const isBull = regime.regime === "BULL";
  const paraConfirmed = isBull && ageOkP && distOk && rsiOkP;
  // GUARD EXP-11 (validado em research/opportunity_engine_study.py): NUNCA realizar posição
  // em zona historicamente de acumulação (BOA/FORTE/EXCEPCIONAL) — a venda fica bloqueada
  // e o estado vira "exaustão em formação" (alerta, não ordem). Regra do usuário: análise de
  // oportunidade ANTES de qualquer sugestão de redução.
  const oppBlocksSell = opp !== null && (opp.level === "BOA" || opp.level === "FORTE" || opp.level === "EXCEPCIONAL");
  const partialEffective = paraConfirmed && !oppBlocksSell;
  const partialChecks: Check[] = [
    { label: `Regime BULL (realização só em alta — nunca em queda)`, ok: isBull },
    { label: `Idade do ciclo > ${C.para.minCycleAgeDays}d pós-halving (${cycleAge ?? "—"}d)`, ok: ageOkP },
    { label: `Preço > +${C.para.distEma50Pct}% da EMA50 (esticamento parabólico)`, ok: distOk },
    { label: `RSI diário > ${C.para.rsi} (momentum em exaustão)`, ok: rsiOkP },
  ];
  if (paraConfirmed && oppBlocksSell) partialChecks.push({ label: `Guard de acumulação: nível ${opp!.label} ativo — realização bloqueada (EXP-11: guard melhorou BTC em todas as janelas)`, ok: false });
  const partialLayer = layer([
    fac("dist", "Extensão sobre a EMA50", 45, (dist - C.para.distEma50Pct * 0.6) / (C.para.distEma50Pct * 1.6)),
    fac("rsi", "RSI diário em zona de exaustão", 45, (rsi - C.para.rsi * 0.8) / (C.para.rsi * 0.4)),
    fac("fng", "Ganância (contexto)", 10, fng !== null ? Math.max(0, (fng - 55) / 45) : 0),
  ]);
  // Idade do ciclo é GATE (contexto da advisory), nunca fator de pontuação — EXP-13:
  // pontos por idade geravam score residual sem evidência independente (ex.: 20 numa zona EXCEPCIONAL).
  const partial = {
    score: partialLayer.score,
    layer: partialLayer,
    checks: partialChecks,
    action: paraConfirmed && oppBlocksSell
      ? `EXAUSTÃO detectada, mas o guard de acumulação bloqueia realização: o preço segue em zona historicamente de acumulação (${opp!.label}) — manter posição e continuar o DCA (EXP-11)`
      : paraConfirmed
        ? `SELL PARCIAL SUGERIDO — realizar ${C.para.sellFraction * 100}% da posição (caixa volta à reserva de oportunidade)`
        : isBull && ageOkP && (distOk || rsiOkP)
          ? "EXAUSTÃO EM FORMAÇÃO — monitorando"
          : "Sem setup de realização (manter posição)",
    confirmed: partialEffective,
    fraction: C.para.sellFraction,
  };

  // ---------------- SELL TOPO — evidência INDEPENDENTE de formação de topo (EXP-13) ----------------
  // O score antigo somava pontos POR drawdown (40), idade (25) e quebra de regime (35): o
  // EXP-13 mostrou 1.463 dias com score elevado DENTRO de zona de acumulação (mediana 365d
  // subsequente +64,7%) — esses fatores medem zona de acumulação, não topo. Agora:
  //   · pré-condição de ZONA (gate, não fator): preço perto das máximas (dd_ATH > −25%);
  //   · fatores independentes: distribuição (estrutura rolando), exaustão de momentum
  //     (MACD negativo / divergência bearish confirmada), zona de PI-cycle, F&G (contexto);
  //   · fora da zona o score é 0 por construção — nunca elevado por dd/idade/regime;
  //   · confirmed exige evidência de distribuição E exaustão (SELL TOPO muito mais estrito).
  const ageOkT = cycleAge !== null && cycleAge > C.top.minCycleAgeDays;
  const shallowOk = ddAth > C.top.shallowAbove;
  const regimeBroken = regime.regime !== "BULL";
  const distributionFrac = shallowOk
    ? Math.min(1, (recent(d.structure.lowerHigh, i, 10) ? 0.6 : 0) + (d.structure.breakDown[i] ? 0.4 : 0))
    : 0;
  const exhaustFrac = shallowOk
    ? Math.min(1, (d.macdHist[i] < 0 ? 0.5 : 0) + (recent(d.div.bearRegular, i, 12) ? 0.5 : 0))
    : 0;
  const piFrac = pi === null ? 0 : pi >= 1 ? 1 : pi >= 0.95 ? 0.5 : 0;
  const fngTopFrac = fng !== null ? (fng >= 75 ? 1 : fng >= 65 ? 0.4 : 0) : 0;
  const topConfirmed = ageOkT && shallowOk && regimeBroken && distributionFrac >= 0.6 && exhaustFrac >= 0.5;
  const topBlocked = !shallowOk && ddAth <= -40;
  const topChecks: Check[] = [
    { label: `Preço perto das máximas: dd_ATH > ${C.top.shallowAbove}% (${ddAth.toFixed(0)}%) — pré-condição de zona; em dd profundo topo NEM é investigado`, ok: shallowOk },
    { label: "Distribuição: estrutura rolando perto das máximas (lower highs / quebra de fundo)", ok: distributionFrac >= 0.6 },
    { label: "Exaustão de momentum: MACD negativo ou divergência bearish confirmada", ok: exhaustFrac >= 0.5 },
    { label: `Zona histórica de PI-cycle: SMA111/2×SMA350 = ${pi === null ? "—" : pi.toFixed(2)} (reforço — não obrigatório)`, ok: piFrac >= 0.5 },
    { label: `F&G ${fng === null ? "—" : fng} (reforço — não obrigatório; ganância ≥ 65)`, ok: fngTopFrac >= 0.4 },
    { label: `Idade do ciclo ${cycleAge ?? "—"}d (CONTEXTO — não pontua; EXP-13)`, ok: ageOkT },
    { label: `Regime ${regime.regime} (CONTEXTO — não pontua; EXP-13: quebra em dd profundo era acumulação, f365 +64,7%)`, ok: regimeBroken },
  ];
  const topLayer = layer(
    shallowOk
      ? [
          fac("distrib", "Distribuição perto das máximas", 40, distributionFrac),
          fac("exaust", "Exaustão de momentum (MACD/divergência)", 30, exhaustFrac),
          fac("pi", "Zona de PI-cycle", 15, piFrac),
          fac("fng", "Ganância (contexto)", 15, fngTopFrac),
        ]
      : [],
  );
  const top = {
    score: topLayer.score,
    layer: topLayer,
    checks: topChecks,
    action: topConfirmed
      ? "ALERTA ESTRUTURAL ATIVO — evidência independente de formação de topo (distribuição + exaustão de momentum) com preço perto das máximas. Núcleo permanece; realização máxima em parcelas pequenas; reentrada quando a evidência se reverter"
      : topBlocked
        ? `SELL TOPO BLOQUEADO — drawdown de ${(-ddAth).toFixed(0)}% da máxima: risco de queda aqui é CONTEXTO DE ACUMULAÇÃO, não sinal de topo (EXP-13: mediana 365d +64,7% nas situações que o score antigo tratava como topo)`
        : shallowOk
          ? "Zona de topo monitorada, mas SEM evidência independente suficiente (exige distribuição + exaustão)"
          : regimeBroken && ageOkT
            ? "Estrutura de alta quebrada — contexto registrado; sem investigação de topo fora da zona de máximas"
            : "Sem evidência de formação de topo",
    confirmed: topConfirmed,
    blocked: topBlocked,
  };

  return { regime, cycleAge, dd365: dd, ddAth, distE50: dist, rsi, fng, piRatio: pi, buy, partial, top, opp };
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
          ? `Capitulação: RSI ${ev.rsi.toFixed(0)} com queda de ${(-ev.ddAth).toFixed(0)}% da máxima histórica — padrão de fundo (+44% mediano em 180d)`
          : ev.opp?.trancheAllowed
            ? `Nível ${ev.opp.label}: drawdown ${ev.ddAth.toFixed(0)}% da máxima — zona historicamente favorável à acumulação (mediana da faixa no Motor de oportunidade)`
            : `RSI ${ev.rsi.toFixed(0)} com ${ev.regime.regime} intacto — janela de acumulação (dip clássico, +97,7% mediano em 180d)`,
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

// ---------------- Análise de oportunidade de acumulação por profundidade ----------------
/**
 * ESTUDO: research/drawdown_study.py (STUDY 1 — medianas históricas de retorno futuro por
 * profundidade de drawdown vs ATH; STUDY 2 — 5 comportamentos com o MESMO capital).
 * Principais resultados (dados validados 2010-2026, taxas, sem lookahead):
 *  - Manter + DCA = 19,343 BTC; vender 15% ao quebrar regime BULL (dd raso) = −5,5% BTC;
 *    reforço por profundidade com estabilização = +0,0..+0,5% BTC (≈ grátis);
 *    reserva só em F&G≤25 = −9,6% BTC (medo persiste durante a queda).
 *  - Mediana de retorno futuro por profundidade (todos os regimes): ver DEPTH_TIERS.
 *  - MAE 90d das compras extras ≈ −21% → por isso SEMPRE em tranches (nunca tudo de uma vez).
 * Regras do usuário incorporadas: idade pós-halving sozinha NUNCA reduz posição;
 * dd profundo NUNCA é motivo de venda; dd profundo NÃO vira ordem automática — é análise.
 */
export const DEPTH_TIERS: { min: number; max: number; label: string; f180: number; f365: number; note?: string }[] = [
  // NOTA §12: em dd profundo, confirmações por F&G (≤25, subindo 7/14/30d) PIORAM a mediana
  // (+10,6% a +19,2% vs +38,9% do base) — F&G não libera tranche; estabilização de preço sim.
  { min: -100, max: -70, label: "EXTREMA", f180: 64.2, f365: 135.0, note: "zona dos grandes fundos históricos (em BEAR: mediana 180d +69,4%)" },
  { min: -70, max: -60, label: "MUITO PROFUNDA", f180: 26.9, f365: 92.3, note: "faixa do mercado de dez/2026" },
  { min: -60, max: -50, label: "PROFUNDA", f180: 23.4, f365: 122.0 },
  { min: -50, max: -40, label: "PROFUNDA", f180: 23.8, f365: 109.9, note: "com estabilização (RSI↑ & close↑): 365d +166,8%" },
  { min: -40, max: -30, label: "MODERADA", f180: 17.1, f365: 123.7 },
  { min: -30, max: -20, label: "LEVE", f180: 38.4, f365: 84.0 },
  { min: -20, max: 0, label: "SEM DRAWDOWN RELEVANTE", f180: 17.8, f365: 22.3 },
];

export interface AccumulationOpportunity {
  /** −2 = sem dados; 0 = dd leve/ausente; 1..5 cresce com a profundidade */
  tier: number;
  level: string;
  ddAth: number;
  /** tranche sugerida agora (R$) — 25% da reserva, teto de 1 aporte mensal; 0 = sem tranche */
  trancheBRL: number;
  trancheReason: string;
  /** estatística histórica da faixa de profundidade */
  stats: string;
  /** resposta à pergunta central, em linguagem clara */
  answer: string;
  risk: string;
}

/** Análise (NUNCA ordem): o que o histórico diz sobre acumular nesta profundidade, com o capital disponível.
 *  `stabil` = estabilização de preço (RSI↑ e fechamento↑) — a confirmação com evidência (§11/§12).
 *  F&G entra só como contexto: NUNCA libera tranche (mediana pior, estudo §12). */
export function accumulationOpportunity(ddAth: number | null, fng: number | null, monthly: number, reserve: number, stabil = false): AccumulationOpportunity {
  const month = Math.max(0, monthly);
  const res = Math.max(0, reserve);
  if (ddAth === null || !Number.isFinite(ddAth)) {
    return {
      tier: -2,
      level: "SEM DADOS",
      ddAth: 0,
      trancheBRL: 0,
      trancheReason: "",
      stats: "",
      answer: "Sem dados suficientes para analisar a profundidade do drawdown.",
      risk: "",
    };
  }
  const zone = DEPTH_TIERS.find((z) => ddAth > z.min && ddAth <= z.max) ?? DEPTH_TIERS[DEPTH_TIERS.length - 1];
  const tier = DEPTH_TIERS.length - 1 - DEPTH_TIERS.indexOf(zone);
  const deep = ddAth <= -50;
  const moderate = ddAth <= -40;
  const trancheActive = moderate && (deep || stabil);
  const trancheBRL = trancheActive ? Math.round(Math.min(res * 0.25, month) * 100) / 100 : 0;
  const trancheReason = trancheActive
    ? trancheBRL > 0
      ? `Tranche sugerida: ${fmtBrlInt(trancheBRL)} (25% da reserva, teto de 1 aporte mensal)${stabil ? " — estabilização confirmada (RSI↑ e fechamento↑)" : " — profundidade extrema libera direto"}.`
      : `Tranche LIBERADA nesta profundidade, mas sua reserva está R$ 0 — alimente a reserva nos meses de mercado aquecido/esticado para ter reforço disponível nas quedas.`
    : moderate
      ? "Profundidade relevante, mas a tranche exige ESTABILIZAÇÃO (RSI↑ e fechamento↑). F&G baixo NÃO é confirmação suficiente (estudo §12: mediana +10,6% vs +38,9% do base em dd profundo)."
      : ddAth <= -20
        ? "Profundidade ainda leve: manter DCA integral, sem tranche extra."
        : "Sem drawdown relevante: seguir o plano normal de aportes.";
  const br = (v: number) => String(v).replace(".", ",");
  const stats = `Histórico desta faixa (${zone.label}, ${zone.min}% a ${zone.max}%): mediana +${br(zone.f180)}% em 180d e +${br(zone.f365)}% em 365d${zone.note ? ` — ${zone.note}` : ""}.`;
  const answer =
    ddAth > -20
      ? "Considerando o histórico, o preço e o capital disponível: manter o DCA integral. Não há vantagem estatística em reforço nem em redução nesta faixa."
      : `Considerando o histórico, o preço atual (${ddAth.toFixed(0)}% da máxima) e o capital disponível: manter e continuar o DCA integral, ${trancheActive ? `mais tranches pequenas da reserva (${fmtBrlInt(trancheBRL)}/mês no máximo)` : "reservando reforço para sinal de estabilização ou medo extremo"}. NÃO vender: quebra de regime custou −5,5% de BTC no histórico, e idade do ciclo ou profundidade nunca são motivos de venda — drawdowns profundos são, estatisticamente, a zona de maior acumulação por unidade de capital.`;
  const risk =
    "Riscos medidos: o preço pode continuar caindo após a compra (mediana de −21% nos 90d seguintes às compras extras) — por isso tranches mensais, nunca tudo de uma vez; medo extremo persiste (F&G≤25 durou meses em 2018, 2022 e 2026). Esta é uma análise probabilística, não ordem de compra.";
  return { tier, level: zone.label, ddAth, trancheBRL, trancheReason, stats, answer, risk };
}

const fmtBrlInt = (v: number) => `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
