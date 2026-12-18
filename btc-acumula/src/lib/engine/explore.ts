/**
 * Camada de interpretação: transforma o resultado do motor ACUMULA-2 em linguagem simples.
 * Coerência total com o Motor de oportunidade: os estados e textos derivam dos MESMOS níveis
 * (EXP-9/10/11/12). BEAR MARKET é CONTEXTO DE RISCO, não impedimento de compra — as zonas de
 * acumulação com melhor evidência histórica aparecem EM mercados de baixa profunda.
 * Nenhuma frase promete lucro ou garante previsões. Base de evidência: research/RELATORIO_FINAL.md.
 */
import type { AnalysisResult } from "./engine";
import type { Factor } from "./util";

export type Tone = "green" | "orange" | "red" | "gray" | "yellow";

export interface Intelligence {
  label: string;
  tone: Tone;
  /** resumo curto (1-2 linhas) — a conclusão principal */
  short: string;
  /** conclusão principal em 2-3 linhas (visual limpo) */
  explanation: string;
  /** indicadores visuais do cenário (apenas para níveis de oportunidade) */
  stats?: { label: string; value: string }[];
  /** texto complementar recolhível ("Entenda o cenário") — evidências, riscos e BEAR */
  detail?: string;
  factors: string[];
}

const topFactors = (...lists: Factor[][]): string[] =>
  lists
    .flat()
    .filter((f) => f.points > 0)
    .sort((a, b) => b.points / b.max - a.points / a.max)
    .slice(0, 5)
    .map((f) => f.label);

const BEAR_NOTE =
  "BEAR MARKET é contexto de risco, NÃO impedimento de compra: as zonas com melhor evidência de acumulação (dd≤−50 → nível FORTE, mediana 365d +127%; OOS +99%) aparecem EM mercados de baixa. O que o regime muda é o CURTO prazo (mediana 180d +4,0% em BEAR vs +38,6% fora dele) — por isso reforço sempre em tranches.";

export function marketIntelligence(a: AnalysisResult): Intelligence {
  if (!a.ready || !a.evaluation) {
    return {
      label: "ANÁLISE INDISPONÍVEL — AGUARDANDO DADOS",
      tone: "gray",
      short: "Ainda não há candles suficientes.",
      explanation: a.reason ?? "Aguardando dados de mercado da Binance para calcular os indicadores.",
      factors: [],
    };
  }
  const s = a.evaluation.strat;
  const opp = s.opp;
  // OPORTUNIDADES DE ACUMULAÇÃO — o diagnóstico dominante (filosofia: acumular, não temer).
  // Apresentação (missão visual 2026-12-19): conclusão curta + indicadores + "Entenda o cenário".
  if (opp && (opp.level === "EXCEPCIONAL" || opp.level === "FORTE" || opp.level === "BOA")) {
    const label = opp.level === "EXCEPCIONAL" ? "OPORTUNIDADE EXCEPCIONAL DE ACUMULAÇÃO" : opp.level === "FORTE" ? "OPORTUNIDADE FORTE DE ACUMULAÇÃO" : "OPORTUNIDADE DE COMPRA";
    const STATS: Record<string, { label: string; value: string }[]> = {
      EXCEPCIONAL: [
        { label: "Retorno mediano em 365 dias", value: "+123%" },
        { label: "Resultados positivos", value: "94%" },
        { label: "MDD180 mediano", value: "−9,2%" },
        { label: "Amostras comparáveis", value: "876" },
      ],
      FORTE: [
        { label: "Retorno mediano em 365 dias", value: "+127%" },
        { label: "Resultados positivos", value: "79%" },
        { label: "MDD180 mediano", value: "−17,0%" },
        { label: "Amostras comparáveis", value: "435" },
      ],
      BOA: [
        { label: "Retorno mediano em 365 dias", value: "+165%" },
        { label: "Resultados positivos", value: "63%" },
        { label: "MDD180 mediano", value: "−20,0%" },
        { label: "Amostras comparáveis", value: "437" },
      ],
    };
    const SHORT: Record<string, string> = {
      EXCEPCIONAL: `Drawdown de ${(-s.ddAth).toFixed(0)}% da máxima${opp.factors.some((f) => f.key === "stabil") ? " com estabilização confirmada" : ""}: a melhor zona estatística já mapeada pelo app, mesmo em tendência de baixa.`,
      FORTE: `Drawdown de ${(-s.ddAth).toFixed(0)}% da máxima: confluência favorável à acumulação, com pacing em tranches.`,
      BOA: `Drawdown de ${(-s.ddAth).toFixed(0)}% da máxima com estabilização: janela favorável moderada.`,
    };
    const short = SHORT[opp.level];
    const stats = STATS[opp.level];
    const stabil = opp.factors.some((f) => f.key === "stabil");
    const detail = [
      opp.verdict,
      `Execução: DCA integral como base + tranches da escada da reserva com teto mensal — nunca tudo de uma vez (MAE90 mediano −21% das compras extras). ${stabil ? "Estabilização de preço (RSI↑ e fechamento↑) está ativa — a confirmação com evidência (§11/§12)." : "Sem estabilização neste candle: ela melhora o momento de entrada, mas não é exigida em profundidade extrema."}`,
      BEAR_NOTE,
      opp.risks,
      `O que mudaria o veredito: ${opp.whatWouldChange.replace("Mudaria o veredito: ", "")}`,
      `Fontes: EXP-9 (analogias, K=60) · EXP-10 (níveis calibrados, mediana 180d monotônica) · dataset QA'd 2010-2026. Análise probabilística — NUNCA ordem de compra.`,
    ].join("\n\n");
    return {
      label,
      tone: "green",
      short,
      explanation: short,
      stats,
      detail,
      factors: [
        ...opp.factors.map((f) => `${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`),
        ...opp.contra.map((f) => `Cautela: ${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`),
        s.fng !== null ? `F&G: ${s.fng} (contexto — nunca libera tranche)` : "F&G indisponível",
      ],
    };
  }
  // Alertas de realização (apenas perto das máximas — nunca em dd profundo)
  if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") {
    return {
      label: "ALERTA ESTRUTURAL — CICLO AVANÇADO ROMPIDO",
      tone: "red",
      short: "Ciclo tardio com estrutura de alta quebrada perto das máximas.",
      explanation:
        "O ciclo está avançado (mais de 300 dias pós-halving), o preço caiu mais de 20% da máxima e o regime deixou de ser BULL. Historicamente vender TUDO nesse ponto não superou o manter: o alerta orienta realizar em parcelas pequenas e reentrada quando o regime voltar. Avaliação probabilística, não certeza.",
      factors: topFactors(s.top.layer.factors),
    };
  }
  if (a.partialStatus === "SELL PARCIAL SUGERIDO") {
    return {
      label: "EXAUSTÃO PARABÓLICA — REALIZAÇÃO PARCIAL",
      tone: "red",
      short: "Alta esticada com momentum em exaustão.",
      explanation:
        `Preço ${s.distE50.toFixed(0)}% acima da EMA50 e RSI ${s.rsi.toFixed(0)} com ciclo avançado: o padrão que precedeu quedas de 6% a 45% nos 5 episódios históricos. Sugestão: realizar ${Math.round(s.partial.fraction * 100)}% e manter o núcleo — a recompra é avaliada nos dips.`,
      factors: topFactors(s.partial.layer.factors),
    };
  }
  if (a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO") {
    return {
      label: "ATENÇÃO: SINAIS INICIAIS DE ENFRAQUECIMENTO",
      tone: "orange",
      short: "Sinais parciais, sem confirmação.",
      explanation: "Alguns elementos do setup de realização aparecem, mas ainda não há confirmação suficiente. Evite antecipar movimentos; mantenha o plano.",
      factors: topFactors(s.partial.layer.factors, s.top.layer.factors),
    };
  }
  if (opp?.level === "ALERTA_RISCO") {
    return {
      label: "CAUTELA — SEM COMPRA EXTRA (DCA CONTINUA)",
      tone: "orange",
      short: "Choque ativo ou euforia parabólica: contexto de risco (365d −15,6% na mediana).",
      explanation:
        `Condições historicamente ruins para REFORÇO — mas o aporte-base NUNCA é cancelado (regra A) e nenhuma venda é sugerida por isto. ${BEAR_NOTE} O motor reavalia diariamente; estabilização confirmada ou aprofundamento do drawdown sobem o nível.`,
      factors: opp.factors.map((f) => `${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`),
    };
  }
  if (opp?.level === "AGUARDAR_EXTRA") {
    return {
      label: "MERCADO CARO — AGUARDAR COMPRAS EXTRAS",
      tone: "orange",
      short: "Sem vantagem estatística para reforço agora; DCA integral segue.",
      explanation:
        `Preço perto das máximas, esticado sobre a média e com sentimento ganancioso (mediana 365d +17,1% nestas condições — abaixo do NORMAL). Manter o aporte integral e desviar parte para a reserva (anti-FOMO validado) é a postura com melhor evidência; extras aguardam zona melhor.`,
      factors: opp.factors.map((f) => `${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`),
    };
  }
  if (s.rsi >= 70 || s.distE50 >= 20) {
    return {
      label: "MERCADO AQUECIDO",
      tone: "orange",
      short: "Valorização e momentum elevados.",
      explanation:
        "O Bitcoin está esticado sobre a média de 50 dias com momentum alto. Isso não significa topo — topos reais ocorreram com o mercado assim por semanas. Continue o aporte programado e aguarde sinais de exaustão confirmados.",
      factors: [`RSI diário em ${s.rsi.toFixed(0)}`, `Preço ${s.distE50.toFixed(1)}% acima da média de 50 dias`],
    };
  }
  if (s.regime.regime === "BULL") {
    return {
      label: "MERCADO FAVORÁVEL — DCA NORMAL",
      tone: "green",
      short: "Tendência positiva, sem sinais de venda.",
      explanation:
        "A tendência de longo prazo é positiva e não há sinais confirmados de enfraquecimento. Manter e continuar os aportes é a postura com melhor evidência: nenhum timing testado superou o DCA de forma robusta. Reserva preservada para quedas relevantes.",
      factors: s.regime.reasons,
    };
  }
  return {
    label: s.regime.regime === "BEAR" ? "CONTEXTO DE BAIXA — DCA CONTINUA" : "MERCADO NEUTRO — DCA CONTINUA",
    tone: "gray",
    short: "Zona neutra de acumulação: manter o plano de aportes.",
    explanation: `${s.regime.regime === "BEAR" ? BEAR_NOTE + " Hoje o motor classifica NORMAL (sem profundidade suficiente ainda): manter o plano; a profundidade e a estabilização sobem o nível quando chegarem." : "Sem janela de acumulação confirmada nem sinais de realização. Manter o plano de aportes é a postura mais disciplinada."}`,
    factors: [...s.regime.reasons, `Nível do motor: ${opp?.label ?? "—"}`],
  };
}

export interface LayerState {
  tf: string;
  role: string;
  text: string;
  tone: Tone;
}

/** Estado de cada camada (1D decisão, 4H/1H contexto de leitura) + resultado. */
export function layerStates(a: AnalysisResult): { layers: LayerState[]; result: string; resBadge: string; resCaption: string } {
  if (!a.ready || !a.evaluation) {
    return {
      layers: [
        { tf: "DIÁRIO", role: "Decisão · candle diário fechado", text: "SEM DADOS", tone: "gray" },
        { tf: "4H", role: "Contexto · não decide", text: "SEM DADOS", tone: "gray" },
        { tf: "1H", role: "Contexto · não decide", text: "SEM DADOS", tone: "gray" },
      ],
      result: "INDISPONÍVEL",
      resBadge: "—",
      resCaption: "sem dados de mercado — nada é inventado",
    };
  }
  const s = a.evaluation.strat;
  const ctx = a.ctx;
  const i4 = ctx ? ctx.h4.close.length - 1 : -1;
  const i1 = ctx ? ctx.h1.close.length - 1 : -1;
  const above4 = i4 >= 0 && ctx!.h4.close[i4] > ctx!.h4.ema50[i4];
  const above1 = i1 >= 0 && ctx!.h1.close[i1] > ctx!.h1.ema50[i1];
  const bull = s.regime.regime === "BULL";
  const bear = s.regime.regime === "BEAR";
  const opp = s.opp;
  const strong = opp?.trancheAllowed ?? false;
  const dailyText = strong
    ? `ACUMULAÇÃO ATIVA · ${a.buyStatus.replace("OPORTUNIDADE ", "")}`
    : a.buyStatus === "CAUTELA — SEM COMPRA EXTRA"
      ? "CAUTELA — SEM COMPRA EXTRA"
      : a.buyStatus === "AGUARDAR COMPRAS EXTRAS"
        ? "MERCADO CARO — AGUARDAR EXTRAS"
        : a.partialStatus === "SELL PARCIAL SUGERIDO"
          ? "EXAUSTÃO PARABÓLICA"
          : a.topStatus === "ALERTA ESTRUTURAL ATIVO"
            ? "ALERTA ESTRUTURAL"
            : bull
              ? "TENDÊNCIA DE ALTA — DCA NORMAL"
              : bear
                ? "CONTEXTO DE BAIXA — DCA ATIVO"
                : "TRANSIÇÃO / NEUTRO";
  const dailyTone: Tone = strong ? "green" : a.buyStatus === "CAUTELA — SEM COMPRA EXTRA" || a.partialStatus === "SELL PARCIAL SUGERIDO" || a.topStatus === "ALERTA ESTRUTURAL ATIVO" ? "red" : a.buyStatus === "AGUARDAR COMPRAS EXTRAS" ? "orange" : bull ? "green" : bear ? "orange" : "gray";
  const layers: LayerState[] = [
    { tf: "DIÁRIO", role: "Decisão", text: dailyText, tone: dailyTone },
    {
      tf: "4H",
      role: "Contexto · não decide",
      text: above4 ? "Preço acima da EMA50 (4H)" : "Preço abaixo da EMA50 (4H)",
      tone: above4 ? "green" : "orange",
    },
    {
      tf: "1H",
      role: "Contexto · não decide",
      text: above1 ? "Preço acima da EMA50 (1H)" : "Preço abaixo da EMA50 (1H)",
      tone: above1 ? "green" : "orange",
    },
  ];
  let result = "AGUARDAR";
  if (a.buyStatus === "OPORTUNIDADE EXCEPCIONAL") result = "OPORTUNIDADE EXCEPCIONAL — ACUMULAR EM TRANCHES";
  else if (a.buyStatus === "OPORTUNIDADE FORTE") result = "OPORTUNIDADE FORTE — ACUMULAR EM TRANCHES";
  else if (a.buyStatus === "OPORTUNIDADE DE COMPRA") result = "OPORTUNIDADE DE COMPRA";
  else if (a.buyStatus === "DCA NORMAL") result = "DCA NORMAL";
  else if (a.buyStatus === "CAUTELA — SEM COMPRA EXTRA") result = "CAUTELA — DCA CONTINUA";
  else if (a.buyStatus === "AGUARDAR COMPRAS EXTRAS") result = "AGUARDAR COMPRAS EXTRAS";
  else if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") result = "ALERTA ESTRUTURAL ATIVO";
  else if (a.partialStatus === "SELL PARCIAL SUGERIDO") result = "SELL PARCIAL SUGERIDO";
  else if (a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO") result = "MONITORANDO ENFRAQUECIMENTO";
  const resBadge =
    a.buyStatus === "OPORTUNIDADE EXCEPCIONAL" ? "EXCEPCIONAL"
    : a.buyStatus === "OPORTUNIDADE FORTE" ? "FORTE"
    : a.buyStatus === "OPORTUNIDADE DE COMPRA" ? "COMPRA"
    : a.buyStatus === "DCA NORMAL" ? "DCA NORMAL"
    : a.buyStatus === "CAUTELA — SEM COMPRA EXTRA" ? "CAUTELA"
    : a.buyStatus === "AGUARDAR COMPRAS EXTRAS" ? "AGUARDAR"
    : a.partialStatus === "SELL PARCIAL SUGERIDO" ? "PARCIAL 15%"
    : a.topStatus === "ALERTA ESTRUTURAL ATIVO" ? "ALERTA"
    : a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO" ? "MONITORANDO"
    : "AGUARDAR";
  const resCaption =
    a.buyStatus === "OPORTUNIDADE EXCEPCIONAL" ? "acumular em tranches — aporte integral + escada da reserva"
    : a.buyStatus === "OPORTUNIDADE FORTE" ? "acumular em tranches — pacing com teto mensal"
    : a.buyStatus === "OPORTUNIDADE DE COMPRA" ? "janela favorável — componha com o aporte do mês"
    : a.buyStatus === "DCA NORMAL" ? "manter o plano integral; reserva preservada"
    : a.buyStatus === "CAUTELA — SEM COMPRA EXTRA" ? "sem compra extra — o aporte-base segue (regra A)"
    : a.buyStatus === "AGUARDAR COMPRAS EXTRAS" ? "mercado caro — aporte integral, extras desligados"
    : a.partialStatus === "SELL PARCIAL SUGERIDO" ? "exaustão parabólica confirmada — núcleo permanece"
    : a.topStatus === "ALERTA ESTRUTURAL ATIVO" ? "realização mínima em parcelas — nunca venda total"
    : a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO" ? "sinais iniciais, sem confirmação"
    : "sem sinal dominante — manter o plano de aportes";
  return { layers, result, resBadge, resCaption };
}

export interface StrategyAdvice {
  label: "COMPRAS PROGRAMADAS" | "OPORTUNIDADE DE COMPRA" | "OPORTUNIDADE FORTE" | "OPORTUNIDADE EXCEPCIONAL" | "ACUMULAÇÃO FAVORÁVEL" | "AGUARDAR COMPRAS EXTRAS" | "CAUTELA — SEM COMPRA EXTRA" | "MERCADO AQUECIDO — EVITAR FOMO";
  tone: Tone;
  summary: string;
  reasons: string[];
}

/** Estratégia de compras (Acumulação). Coerente com o Motor de oportunidade. Nunca determina compras automáticas. */
export function accumulationAdvice(a: AnalysisResult): StrategyAdvice {
  if (!a.ready || !a.evaluation) {
    return {
      label: "COMPRAS PROGRAMADAS",
      tone: "gray",
      summary: "Sem dados suficientes para avaliar o momento. Siga o seu plano de aportes.",
      reasons: [a.reason ?? "Aguardando dados de mercado."],
    };
  }
  const s = a.evaluation.strat;
  const opp = s.opp;
  const reasons = opp
    ? [
        ...opp.factors.slice(0, 4).map((f) => `✓ ${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`),
        ...opp.contra.slice(0, 2).map((f) => `✗ ${f.label}${f.evidence ? ` — ${f.evidence}` : ""}`),
      ]
    : [`Nível do motor: ${s.opp?.label ?? "—"} · Regime: ${s.regime.label}`];
  if (opp?.level === "EXCEPCIONAL") {
    return {
      label: "OPORTUNIDADE EXCEPCIONAL",
      tone: "green",
      summary: `${opp.verdict}`,
      reasons,
    };
  }
  if (opp?.level === "FORTE") {
    return {
      label: "OPORTUNIDADE FORTE",
      tone: "green",
      summary: `${opp.verdict}`,
      reasons,
    };
  }
  if (opp?.level === "BOA") {
    return {
      label: "OPORTUNIDADE DE COMPRA",
      tone: "green",
      summary: `${opp.verdict}`,
      reasons,
    };
  }
  if (s.buy.dip) {
    return {
      label: "OPORTUNIDADE DE COMPRA",
      tone: "green",
      summary: `Dip clássico: RSI ${s.rsi.toFixed(0)} com regime ${s.regime.regime} intacto (mediana 180d +97,7% — study2). Componha com o aporte do mês; a reserva segue a escada do motor.`,
      reasons,
    };
  }
  if (opp?.level === "ALERTA_RISCO") {
    return {
      label: "CAUTELA — SEM COMPRA EXTRA",
      tone: "orange",
      summary: "Choque ativo ou euforia parabólica: contexto de risco para extras. O aporte-base NUNCA é cancelado (regra A) e nada aqui sugere venda.",
      reasons,
    };
  }
  if (opp?.level === "AGUARDAR_EXTRA") {
    return {
      label: "AGUARDAR COMPRAS EXTRAS",
      tone: "orange",
      summary: "Mercado caro/esticado: sem vantagem estatística para reforço. Aporte integral segue; parte vai para a reserva (anti-FOMO).",
      reasons,
    };
  }
  if (s.rsi >= 70 || s.distE50 >= 20) {
    return {
      label: "MERCADO AQUECIDO — EVITAR FOMO",
      tone: "orange",
      summary: "Mercado esticado. Evite compras por impulso; mantenha apenas o plano programado.",
      reasons: [`RSI diário em ${s.rsi.toFixed(0)}`, `Preço ${s.distE50.toFixed(1)}% da EMA50`, `Idade do ciclo: ${s.cycleAge ?? "—"} dias`],
    };
  }
  return {
    label: "COMPRAS PROGRAMADAS",
    tone: "gray",
    summary: `Nível ${opp?.label ?? "—"}: sem reforço nesta zona — disciplina do plano mensal. BEAR é contexto de risco, não impedimento de compra; o nível sobe com profundidade/estabilização.`,
    reasons,
  };
}

/** Texto curto para o resumo da estratégia (Início). Coerente com o motor ACUMULA-2. */
export function strategyInterpretation(a: AnalysisResult): string {
  if (!a.ready || !a.evaluation) return "Análise indisponível — aguardando dados.";
  const s = a.evaluation.strat;
  const opp = s.opp;
  if (opp?.level === "EXCEPCIONAL" || opp?.level === "FORTE") return `Nível ${opp.label}: zona historicamente favorável à acumulação (dd ${s.ddAth.toFixed(0)}% da máxima). BEAR é contexto de risco, não impedimento — DCA integral + tranches da escada; não vender por profundidade nem idade do ciclo.`;
  if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") return "Ciclo avançado rompido com preço perto das máximas: realizar em parcelas pequenas; o núcleo permanece — vender tudo historicamente não superou o manter.";
  if (a.partialStatus === "SELL PARCIAL SUGERIDO") return "Exaustão parabólica confirmada: realização parcial sugerida (15%). Não indica fim do ciclo.";
  if (opp?.level === "BOA") return `Nível BOA (dd ${s.ddAth.toFixed(0)}% com estabilização): janela favorável — DCA integral + tranche pequena da reserva.`;
  if (s.buy.dip) return "Dip clássico (RSI<30 com regime intacto): janela de acumulação com a melhor estatística histórica do study2.";
  if (opp?.level === "ALERTA_RISCO") return "Contexto de risco (choque/euforia): aporte-base segue; extras desligados; nenhuma venda automática.";
  if (opp?.level === "AGUARDAR_EXTRA") return "Mercado caro para reforços: aporte integral, reservar o excedente (anti-FOMO validado).";
  if (a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO") return "Sinais iniciais de enfraquecimento, sem confirmação suficiente.";
  if (s.regime.regime === "BULL") return "Tendência positiva: manter e continuar os aportes — nenhum timing testado superou o DCA.";
  return "Zona neutra: manter a disciplina do plano. BEAR é contexto de risco, não impedimento de compra.";
}
