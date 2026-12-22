/**
 * MOTOR DE OPORTUNIDADE DE ACUMULAÇÃO — ACUMULA-2 (missão 2026-12-18).
 *
 * Muda a pergunta central: de "existe motivo para NÃO comprar?" para
 * "diante dos dados, do histórico e do capital, existe oportunidade interessante
 * de aumentar a posição em BTC?" — pesando os dois riscos: comprar e cair mais
 * (MAE90 mediano ≈ −21%) e esperar demais e perder a região (custo medido no EXP-9).
 *
 * Cada nível foi calibrado no estudo research/opportunity_engine_study.py (EXP-10):
 * mediana de retorno futuro 180d MONOTÔNICA entre níveis; níveis de reforço com
 * mediana 365d entre +123% e +165% vs +65% do NORMAL; EXCEPCIONAL com mdd180 −9,2%
 * e 93,8% de resultados positivos (n=876; OOS +75,2%).
 * Políticas P2 (escada, critério pré-registrado passando em FULL/OOS/dd) e P5
 * (adaptativo + guard de venda — melhor BTC em todas as janelas, dd 2,2 p.p. mais
 * profundo que ACUMULA-1: modo OPCIONAL, dd divulgado).
 *
 * Regras invioláveis (auditorias anteriores):
 *  - F&G NUNCA libera tranche sozinho (estudo §12: mediana pior com F&G≤25);
 *  - aporte-base nunca cancelado por sinais (nem em ALERTA_RISCO — apenas reduz o EXTRA);
 *  - nunca realiza posição em zona historicamente de acumulação (guard EXP-11);
 *  - idade pós-halving, dd profundo e quebra de regime sozinhos nunca vendem;
 *  - reforço sempre em tranches com teto mensal (MAE90 −21% mediano).
 */
import type { Features } from "../indicators";

export type OpportunityLevel =
  | "ALERTA_RISCO"
  | "AGUARDAR_EXTRA"
  | "NORMAL"
  | "BOA"
  | "FORTE"
  | "EXCEPCIONAL";

export const LEVEL_ORDER: OpportunityLevel[] = ["ALERTA_RISCO", "AGUARDAR_EXTRA", "NORMAL", "BOA", "FORTE", "EXCEPCIONAL"];

/** Multiplicador adaptativo do aporte por nível (política P5, autofinanciado). */
export const LEVEL_MULT: Record<OpportunityLevel, number> = {
  ALERTA_RISCO: 0.8,
  AGUARDAR_EXTRA: 0.6,
  NORMAL: 1.0,
  BOA: 1.25,
  FORTE: 1.5,
  EXCEPCIONAL: 2.0,
};

export const LEVEL_LABEL: Record<OpportunityLevel, string> = {
  ALERTA_RISCO: "ALERTA DE RISCO",
  AGUARDAR_EXTRA: "AGUARDAR APORTE EXTRA",
  NORMAL: "ACUMULAÇÃO NORMAL",
  BOA: "BOA OPORTUNIDADE",
  FORTE: "OPORTUNIDADE FORTE",
  EXCEPCIONAL: "OPORTUNIDADE EXCEPCIONAL",
};

export const LEVEL_EVIDENCE: Record<OpportunityLevel, string> = {
  ALERTA_RISCO: "mediana 365d −15,6% (n=120; 45,8% positivos) — choque ativo ou euforia parabólica",
  AGUARDAR_EXTRA: "mediana 365d +17,1% (n=124) — mercado caro/esticado: sem vantagem para reforço",
  NORMAL: "mediana 365d +65,4% (n=3.427) — DCA integral segue como base",
  BOA: "mediana 365d +164,8% (n=437; OOS +13,3% — amostra OOS pequena)",
  FORTE: "regra atual: mediana 365d +128,5% (1.003 dias = 178 episódios independentes; 78% positivos; OOS +109,8%) · classe dd≤−60 sem estabilização: +119,1% (860 dias = 483 episódios; 93% positivos; OOS +83,9%) — EXP-17",
  EXCEPCIONAL: "mediana 365d +123,2% (n=876; OOS +75,2%) · mdd180 −9,2% · 93,8% positivos",
};

export interface OpportunityInput {
  /** drawdown % vs máxima histórica (close) */
  ddAth: number;
  /** RSI diário no último candle fechado e no anterior */
  rsi: number;
  rsiPrev: number;
  /** fechamentos do último candle e do anterior */
  close: number;
  closePrev: number;
  /** distância % da EMA50 (positiva = acima) */
  distE50: number;
  /** retorno % em 7 dias */
  roc7: number;
  /** volatilidade anualizada 30d (%) */
  vol30: number;
  /** F&G real (contexto — NUNCA libera tranche) */
  fng: number | null;
  /** regime atual (mesma tipagem do motor: TRANSICAO) */
  regime: "BULL" | "TRANSICAO" | "BEAR";
}

export interface OpportunityFactor {
  key: string;
  label: string;
  ok: boolean;
  /** evidência histórica curta do fator */
  evidence?: string;
}

export interface OpportunityAssessment {
  level: OpportunityLevel;
  label: string;
  /** multiplicador adaptativo sugerido para o aporte do mês (P5) */
  mult: number;
  /** tranche da reserva liberada por este nível (com teto aplicado fora daqui) */
  trancheAllowed: boolean;
  /** true se a tranche exige estabilização ainda ausente */
  awaitingStabilization: boolean;
  /** volatilidade anualizada 30d (%) — reutilizada pelo score de atratividade */
  vol30: number;
  factors: OpportunityFactor[];
  contra: OpportunityFactor[];
  /** resposta direta à pergunta central */
  verdict: string;
  /** riscos de comprar agora (honestos) */
  risks: string;
  /** custo de esperar por confirmação maior (EXP-9) */
  costOfWaiting: string;
  /** o que mudaria o veredito */
  whatWouldChange: string;
}

// ---------------- BUY SCORE de atratividade (EXP-12 — rebase anti-contradição) ----------------

/**
 * Base por nível (cada base cita a mediana validada; EXP-10 Parte B + EXP-12 Parte B):
 *  ALERTA_RISCO 10 (365d −15,6%; 45,8% pos) · AGUARDAR_EXTRA 25 (+17,1%) · NORMAL 45 (+65,4%)
 *  BOA 65 (+164,8%; OOS +13,3%; 245 episódios) · FORTE 85 (+128,5%; OOS +109,8%; 178 episódios) · EXCEPCIONAL 96 (+115,7%; OOS +74,2%; 133 episódios — EXP-17)
 * Moduladores com evidência própria: estabilização +5 (atual-like 180d +36,7% vs −15,9%),
 * capitulação +3 (180d +44,4%, n=51), vol de capitulação +2 (ganhadores 87% vs 74%),
 * euforia −10 (F&G≥75 & distE50≥25 → 365d negativo). Clamp 0-100.
 * O score é DISPLAY/estados — nenhuma regra de decisão depende dele (gates usam níveis).
 */
export const BUY_BASE: Record<OpportunityLevel, number> = {
  ALERTA_RISCO: 10,
  AGUARDAR_EXTRA: 25,
  NORMAL: 45,
  BOA: 65,
  FORTE: 85,
  // 90 (não 96): base + moduladores máximos (+5 estabilização, +3 capitulação, +2 vol) = 100
  // EXATOS, sem clamp — a camada de exibição passa a somar o score oficial ponto a ponto
  // (auditoria EXP-15: elimina a divergência "Score 100,0" × "88/100" do painel técnico).
  EXCEPCIONAL: 90,
};

export interface BuyScoreInput {
  stabil: boolean;
  capitulation: boolean;
  volHi: boolean;
  euphoria: boolean;
}

export function buyAttractivenessScore(level: OpportunityLevel | null, x: BuyScoreInput): number | null {
  if (!level) return null;
  let s = BUY_BASE[level];
  if (x.stabil) s += 5;
  if (x.capitulation) s += 3;
  if (x.volHi) s += 2;
  if (x.euphoria) s -= 10;
  return Math.max(0, Math.min(100, Math.round(s)));
}

/** Decomposição oficial do score (cada item com evidência própria) — usada pela camada de exibição
 *  para que a soma dos fatores seja IGUAL ao score (auditoria EXP-15). */
export function buyScoreParts(x: BuyScoreInput): { stabil: number; capitulation: number; volHi: number; euphoria: number } {
  return {
    stabil: x.stabil ? 5 : 0,
    capitulation: x.capitulation ? 3 : 0,
    volHi: x.volHi ? 2 : 0,
    euphoria: x.euphoria ? -10 : 0,
  };
}

/** Estabilização de preço (RSI↑ e fechamento↑) — a confirmação com evidência (§11/§12). */
export function isStabilizing(f: OpportunityInput): boolean {
  return f.rsi > f.rsiPrev && f.close > f.closePrev;
}

/**
 * Classificador ACUMULA-2 (função pura). Especificação idêntica ao EXP-10
 * (`level_row`), com um refinamento divulgado: dd≤−60 sem estabilização também é
 * FORTE (classe dd≤−50 sem estabilização: 365d +119,1%, 93% positivos, 860 dias = 483 episódios — EXP-17).
 */
export function classifyOpportunity(f: OpportunityInput): OpportunityAssessment {
  const dd = f.ddAth;
  const stabil = isStabilizing(f);
  const cap = f.rsi <= 25 && dd <= -50;
  const deep60 = dd <= -60;
  const extreme65 = dd <= -65;
  const deep50 = dd <= -50;
  const moderate40 = dd <= -40;
  const fng = f.fng;

  const pro: OpportunityFactor[] = [];
  const contra: OpportunityFactor[] = [];
  const add = (arr: OpportunityFactor[], key: string, label: string, ok: boolean, evidence?: string) => {
    if (ok) arr.push({ key, label, ok, evidence });
  };

  let level: OpportunityLevel;
  if (extreme65 || (deep60 && stabil)) {
    level = "EXCEPCIONAL";
  } else if (deep50) {
    // FORTE para todo dd≤−50 — evidência EXP-10: com estabilização +133% (n=385) e sem +119%
    // (860 dias = 483 episódios; 93% positivos; OOS +83,9%) em 365d; hoje mesmo sem estabilização
    // é zona FORTE de acumulação.
    level = "FORTE";
  } else if (moderate40 && stabil) {
    level = "BOA";
  } else if (dd > -20 && f.distE50 > 20 && fng !== null && fng >= 55) {
    level = "AGUARDAR_EXTRA";
  } else if ((f.roc7 <= -10 && f.vol30 >= 85 && !stabil) || (fng !== null && fng >= 75 && f.distE50 >= 25)) {
    level = "ALERTA_RISCO";
  } else {
    level = "NORMAL";
  }

  // fatores favoráveis (com evidência) — profundidade
  add(pro, "dd", `Drawdown de ${dd.toFixed(0)}% da máxima histórica`, dd <= -40, dd <= -65 ? "faixa EXTREMA: 365d +64,2..+135%" : dd <= -60 ? "MUITO PROFUNDA: 365d +92,3%" : dd <= -50 ? "PROFUNDA: 365d +109,9..+122%" : dd <= -40 ? "MODERADA: 365d +123,7%" : undefined);
  add(pro, "stabil", "Estabilização de preço (RSI↑ e fechamento↑)", stabil, "classe dd≤−60 + estabilização: 365d +123%, mdd −9,2%, 94% positivos");
  add(pro, "cap", "Capitulação aguda (RSI ≤ 25 em queda ≥ 50%)", cap, "mediana 180d +44,4% / 365d +66,3% (n=51)");
  add(pro, "vol", `Volatilidade anualizada elevada (${f.vol30.toFixed(0)}%) — ambiente de capitulação`, f.vol30 >= 80, "ganhadores históricos tiveram vol mediana 87% vs 74% dos perdedores");
  add(pro, "roc", `Momentum muito deprimido (7d ${f.roc7.toFixed(0)}%)`, f.roc7 <= -25, "ROC30 mediano dos ganhadadores: −35% (lavagem)");
  // fatores contrários
  add(contra, "bear", `Regime ${f.regime} — quedas continuam no curto prazo`, f.regime === "BEAR", "regime BEAR: mediana 180d +4,0% vs +38,6% fora dele");
  add(contra, "mae", "O preço pode continuar caindo antes de subir", dd <= -30, "MAE90 mediano das compras extras: −21%; analogias atuais: mdd180 mediano −27,6%");
  add(contra, "stabilOff", "Sem estabilização confirmada neste candle", !stabil, "estabilização melhora a mediana 180d de −15,9% para +36,7% na classe atual-like");
  add(contra, "fngLow", fng !== null ? `F&G ${fng} — medo extremo persiste há semanas` : "F&G indisponível", fng !== null && fng <= 15, "F&G≤8: mediana 365d +29,1% vs +84,1% sem ele (o medo dura mais que o esperado)");

  const trancheAllowed = level === "BOA" || level === "FORTE" || level === "EXCEPCIONAL";
  const awaitingStabilization = trancheAllowed && !stabil && !extreme65;
  const mult = LEVEL_MULT[level];

  const verdict = verdictText(level, dd, stabil);
  const risks = risksText(level);
  const costOfWaiting =
    "Custo de esperar (EXP-9, analogias do estado atual): esperar a estabilização custou ~0,4% de preço na mediana (dias até ela: 1-2), mas esperar o preço confirmar +20% levou ~74-126 dias e a entrada ficou ~21,9% mais cara — ainda assim, quem esperou comprou uma região melhor mas pagou mais caro por ela. Conclusão: o custo do lado do ESPERAR é alto demais para manter tudo parado; o do lado do COMPRAR é administrável com tranches.";
  const whatWouldChange =
    level === "EXCEPCIONAL" || level === "FORTE"
      ? "Mudaria o veredito: rompimento de fundos com F&G colapsando para ≤ 5 sem estabilização por semanas (ALERTA de choque: 365d −15,6% na mediana); recuperação rápida que leve o preço de volta acima de −20% da máxima (vira NORMAL/AGUARDAR); ou deterioração estrutural nova (nova máxima seguida de quebra — ciclos esfriam: topo 2025 nem alcançou MVRV 2,5)."
      : "Mudaria o veredito: estabilização confirmada (RSI↑ e fechamento↑) em dd≤−40 libera BOA; aprofundamento para dd≤−60 em BEAR libera FORTE; acima de −20% da máxima com euforia (F&G≥55 e +20% sobre a EMA50) vira AGUARDAR APORTE EXTRA.";

  return {
    level,
    label: LEVEL_LABEL[level],
    mult,
    trancheAllowed,
    awaitingStabilization,
    vol30: f.vol30,
    factors: pro,
    contra,
    verdict,
    risks,
    costOfWaiting,
    whatWouldChange,
  };
}

function verdictText(level: OpportunityLevel, dd: number, stabil: boolean): string {
  switch (level) {
    case "EXCEPCIONAL":
      return `SIM — cenário historicamente excepcional de acumulação (${dd.toFixed(0)}% da máxima${stabil ? " com estabilização confirmada" : ""}): mediana de +123% em 365d nas 876 situações comparáveis, com a MENOR queda adicional típica (−9,2% de mdd180) e 94% de resultados positivos. Manter o DCA integral, usar a escada da reserva em tranches e considerar aporte reforçado se o modo adaptativo estiver ligado. Não é fundo garantido: é a melhor zona estatística já mapeada pelo app.`;
    case "FORTE":
      return `SIM com disciplina — confluência favorável (${dd.toFixed(0)}% da máxima${stabil ? ", estabilização ativa" : ", ainda sem estabilização"}): mediana +128,5% em 365d (178 episódios independentes; OOS +109,8%). Histórico manda pacing: medianas negativas em 7-90d são comuns aqui — comprar em tranches mensais, nunca de uma vez.`;
    case "BOA":
      return `Cenário favorável moderado (dd ${dd.toFixed(0)}% com estabilização): mediana +165% em 365d no período completo — mas a amostra fora da amostra é pequena (n≈44, +13%). DCA integral + tranche da reserva com teto mensal.`;
    case "NORMAL":
      return `Sem vantagem demonstrada para aporte extra agora (dd ${dd.toFixed(0)}%): manter o DCA integral — que é a estratégia mais robusta já testada — e manter a reserva intacta para profundidade maior ou estabilização.`;
    case "AGUARDAR_EXTRA":
      return `Mercado caro/esticado para reforços (dd ${dd.toFixed(0)}%, distância da EMA50 alta, F&G ganancioso): manter o aporte-base integralmente, desviar 40% do aporte para a reserva (anti-FOMO validado) e NÃO usar reforço agora.`;
    case "ALERTA_RISCO":
      return `CAUTELA — choque ativo ou euforia parabólica (${dd.toFixed(0)}%): mediana de 365d NEGATIVA (−15,6%) nestas condições. O aporte-base NUNCA é cancelado (regra A), o extra fica desligado e nenhuma venda é sugerida por isto — é contexto de risco, não ordem.`;
  }
}

function risksText(level: OpportunityLevel): string {
  const base = "Riscos medidos e honestos: (1) quedas continuam — nos estados como o atual, a mediana de 180d é NEGATIVA (−18,4%) e o pior caso da amostra perdeu −42% em um ano (analogs de 2014 estão entre os mais parecidos); (2) o medo extremo persiste por meses (F&G≤8: 365d +29,1% vs +84,1% sem ele); (3) nenhum nível é fundo garantido — EXCEPCIONAL tem 6% de resultados negativos em 365d.";
  if (level === "ALERTA_RISCO") return base + " Aqui se soma o risco da própria condição: choques com volume tendem a estender (45,8% de positivos em 365d).";
  if (level === "AGUARDAR_EXTRA") return base + " O risco dominante aqui é o FOMO de reforço em região sem vantagem estatística.";
  return base;
}

/** Aplica o multiplicador adaptativo (P5) ao plano mensal — autofinanciado pela reserva. */
export function adaptiveMonthly(level: OpportunityLevel, monthly: number, reserve: number): { buy: number; toReserve: number; fromReserve: number } {
  const m = LEVEL_MULT[level];
  const base = Math.max(0, monthly);
  if (m >= 1) {
    const extra = Math.min(base * (m - 1), Math.max(0, reserve));
    return { buy: base + extra, toReserve: 0, fromReserve: extra };
  }
  return { buy: base * m, toReserve: base * (1 - m), fromReserve: 0 };
}

/** Reavaliação completa a partir das Features diárias do app (candles FECHADOS). */
export function assessFromFeatures(F: Features, i: number, fng: number | null, regime: "BULL" | "TRANSICAO" | "BEAR", ddAth: number): OpportunityAssessment | null {
  if (i < 8 || ddAth === null || !Number.isFinite(ddAth)) return null;
  const vol30 = ((): number => {
    let sum = 0;
    let sum2 = 0;
    let n = 0;
    for (let j = i - 29; j <= i; j++) {
      const r = F.close[j - 1] > 0 ? F.close[j] / F.close[j - 1] - 1 : NaN;
      if (Number.isNaN(r)) continue;
      sum += r;
      sum2 += r * r;
      n++;
    }
    if (n < 20) return NaN;
    const m = sum / n;
    return Math.sqrt(Math.max(0, sum2 / n - m * m)) * Math.sqrt(365) * 100;
  })();
  return classifyOpportunity({
    ddAth,
    rsi: F.rsi[i],
    rsiPrev: F.rsi[i - 1],
    close: F.close[i],
    closePrev: F.close[i - 1],
    distE50: F.distEma50[i],
    roc7: F.close[i - 7] > 0 ? ((F.close[i] - F.close[i - 7]) / F.close[i - 7]) * 100 : NaN,
    vol30,
    fng,
    regime,
  });
}
