/**
 * Camada de interpretação: transforma o resultado da estratégia ACUMULA-1 em linguagem simples.
 * Nenhuma frase promete lucro ou garante previsões. Base de evidência: research/RELATORIO_FINAL.md.
 */
import type { AnalysisResult } from "./engine";
import type { Factor } from "./util";

export type Tone = "green" | "orange" | "red" | "gray" | "yellow";

export interface Intelligence {
  label: string;
  tone: Tone;
  short: string;
  explanation: string;
  factors: string[];
}

const topFactors = (...lists: Factor[][]): string[] =>
  lists
    .flat()
    .filter((f) => f.points > 0)
    .sort((a, b) => b.points / b.max - a.points / a.max)
    .slice(0, 5)
    .map((f) => f.label);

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
  // DRAWDOWN PROFUNDO: a análise de oportunidade vem ANTES de qualquer sugestão de redução
  // (estudo research/drawdown_study.py: vender em dd profundo/quebra de regime custou −5,5% BTC)
  if (s.ddAth <= -40 && s.regime.regime !== "BULL") {
    return {
      label: "OPORTUNIDADE DE ACUMULAÇÃO EM DRAWDOWN PROFUNDO",
      tone: "green",
      short: `Queda de ${(-s.ddAth).toFixed(0)}% da máxima histórica: historicamente zona de maior acumulação.`,
      explanation:
        `O preço está ${(-s.ddAth).toFixed(0)}% abaixo da máxima (faixa "${s.ddAth <= -70 ? "EXTREMA" : s.ddAth <= -60 ? "MUITO PROFUNDA" : "PROFUNDA"}"): a mediana histórica desta faixa é +${s.ddAth <= -70 ? "64,2" : s.ddAth <= -60 ? "26,9" : "23,4"}% em 180 dias. Resposta à pergunta central: manter e continuar o DCA integral, com tranches PEQUENAS da reserva (25%, teto de 1 aporte mensal) quando houver estabilização (RSI↑ e fechamento↑) ou F&G ≤ 25 — nunca tudo de uma vez. NÃO vender: quebrar o regime e vender custou −5,5% de BTC no histórico; idade do ciclo e profundidade nunca são motivos de venda. O preço pode cair mais (mediana de −21% nos 90d seguintes às compras extras) — análise probabilística, não ordem.`,
      factors: [
        `Drawdown vs máxima histórica: ${s.ddAth.toFixed(0)}%`,
        `Regime: ${s.regime.label}`,
        s.fng !== null ? `F&G: ${s.fng} (${s.fng <= 25 ? "medo extremo — tranche liberada" : "aguardar F&G ≤ 25 ou estabilização"})` : "F&G indisponível",
        `RSI diário: ${s.rsi.toFixed(0)}${s.rsi <= 25 ? " — capitulação histórica (janela de acumulação ativa)" : ""}`,
      ],
    };
  }
  if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") {
    return {
      label: "ALERTA ESTRUTURAL — CICLO AVANÇADO ROMPIDO",
      tone: "red",
      short: "Ciclo tardio com estrutura de alta quebrada.",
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
  if (a.buyStatus === "DIP CONFIRMADO" || a.buyStatus === "JANELA DE ACUMULAÇÃO") {
    if (s.buy.capitulation) {
      return {
        label: "CAPITULAÇÃO HISTÓRICA — ACUMULAÇÃO ESCALONADA",
        tone: "green",
        short: "Lavagem aguda com queda profunda.",
        explanation:
          `RSI ${s.rsi.toFixed(0)} com queda de ${(-s.dd365).toFixed(0)}% da máxima anual: o padrão de capitulação que antecedeu as maiores recuperações (mediana +44% em 180d, n=51) — e que funciona mesmo em mercado baixista. Diferente do medo do índice F&G (que persiste durante a queda), a lavagem de RSI marca o momento do quique. Acumule em 2-3 parcelas, sem pressa.`,
        factors: topFactors(s.buy.layer.factors),
      };
    }
    return {
      label: "JANELA DE ACUMULAÇÃO",
      tone: "green",
      short: "Sobrevenda com estrutura de alta intacta.",
      explanation:
        `RSI ${s.rsi.toFixed(0)} em sobrevenda com regime ${s.regime.regime} preservado — a combinação com melhor estatística histórica (mediana de +97,7% em 180 dias nos episódios RSI<25). Não é certeza: componha com o aporte programado, sem FOMO nem pressa.`,
      factors: topFactors(s.buy.layer.factors),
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
      label: "MERCADO FAVORÁVEL",
      tone: "green",
      short: "Tendência positiva, sem sinais de venda.",
      explanation:
        "A tendência de longo prazo é positiva e não há sinais confirmados de enfraquecimento. Manter e continuar os aportes é a postura com melhor evidência: nenhum timing testado superou o DCA de forma robusta.",
      factors: s.regime.reasons,
    };
  }
  return {
    label: "MERCADO NEUTRO",
    tone: "gray",
    short: "Sem sinais claros em nenhuma direção.",
    explanation: "Não há janela de acumulação confirmada nem sinais de realização. Manter o plano de aportes é a postura mais disciplinada.",
    factors: s.regime.reasons,
  };
}

export interface LayerState {
  tf: string;
  role: string;
  text: string;
  tone: Tone;
}

/** Estado de cada camada (1D decisão, 4H/1H contexto de leitura) + resultado. */
export function layerStates(a: AnalysisResult): { layers: LayerState[]; result: string } {
  if (!a.ready || !a.evaluation) {
    return {
      layers: [
        { tf: "DIÁRIO", role: "Decisão", text: "SEM DADOS", tone: "gray" },
        { tf: "4H", role: "Contexto", text: "SEM DADOS", tone: "gray" },
        { tf: "1H", role: "Contexto", text: "SEM DADOS", tone: "gray" },
      ],
      result: "INDISPONÍVEL",
    };
  }
  const s = a.evaluation.strat;
  const ctx = a.ctx;
  const i4 = ctx ? ctx.h4.close.length - 1 : -1;
  const i1 = ctx ? ctx.h1.close.length - 1 : -1;
  const above4 = i4 >= 0 && ctx!.h4.close[i4] > ctx!.h4.ema50[i4];
  const above1 = i1 >= 0 && ctx!.h1.close[i1] > ctx!.h1.ema50[i1];
  const bull = s.regime.regime === "BULL";
  const layers: LayerState[] = [
    {
      tf: "DIÁRIO",
      role: "Decisão",
      text: a.buyStatus === "DIP CONFIRMADO" || a.buyStatus === "JANELA DE ACUMULAÇÃO" ? "JANELA DE ACUMULAÇÃO ATIVA" : a.partialStatus === "SELL PARCIAL SUGERIDO" ? "EXAUSTÃO PARABÓLICA" : a.topStatus === "ALERTA ESTRUTURAL ATIVO" ? "ALERTA ESTRUTURAL" : bull ? "TENDÊNCIA DE ALTA INTACTA" : s.regime.regime === "BEAR" ? "TENDÊNCIA DE BAIXA" : "TRANSIÇÃO / NEUTRO",
      tone: a.buyStatus === "DIP CONFIRMADO" || a.buyStatus === "JANELA DE ACUMULAÇÃO" ? "green" : a.partialStatus === "SELL PARCIAL SUGERIDO" ? "red" : a.topStatus === "ALERTA ESTRUTURAL ATIVO" ? "red" : bull ? "green" : s.regime.regime === "BEAR" ? "red" : "gray",
    },
    {
      tf: "4H",
      role: "Contexto",
      text: above4 ? "Preço acima da EMA50 (4H)" : "Preço abaixo da EMA50 (4H)",
      tone: above4 ? "green" : "orange",
    },
    {
      tf: "1H",
      role: "Contexto",
      text: above1 ? "Preço acima da EMA50 (1H)" : "Preço abaixo da EMA50 (1H)",
      tone: above1 ? "green" : "orange",
    },
  ];
  let result = "AGUARDAR";
  if (a.buyStatus === "DIP CONFIRMADO") result = "DIP CONFIRMADO — ACUMULAR";
  else if (a.buyStatus === "JANELA DE ACUMULAÇÃO") result = "JANELA DE ACUMULAÇÃO";
  else if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") result = "ALERTA ESTRUTURAL ATIVO";
  else if (a.partialStatus === "SELL PARCIAL SUGERIDO") result = "SELL PARCIAL SUGERIDO";
  else if (a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO") result = "MONITORANDO ENFRAQUECIMENTO";
  return { layers, result };
}

export interface StrategyAdvice {
  label: "COMPRAS PROGRAMADAS" | "ACUMULAÇÃO FAVORÁVEL" | "OPORTUNIDADE DE COMPRA" | "AGUARDAR CONFIRMAÇÃO" | "MERCADO AQUECIDO — EVITAR FOMO";
  tone: Tone;
  summary: string;
  reasons: string[];
}

/** Estratégia de compras (Acumulação). Nunca determina compras automáticas. */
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
  if (a.buyStatus === "DIP CONFIRMADO") {
    return {
      label: "OPORTUNIDADE DE COMPRA",
      tone: "green",
      summary: `RSI ${s.rsi.toFixed(0)} em sobrevenda com regime ${s.regime.regime} intacto. Avaliação probabilística: componha com o aporte do mês e use a reserva com calma.`,
      reasons: a.evaluation.buy.checks.filter((c) => c.ok).map((c) => c.label),
    };
  }
  if (s.rsi >= 70 || s.distE50 >= 20 || a.partialStatus === "SELL PARCIAL SUGERIDO") {
    return {
      label: "MERCADO AQUECIDO — EVITAR FOMO",
      tone: "orange",
      summary: "Mercado esticado ou em exaustão. Evite compras por impulso; mantenha apenas o plano programado.",
      reasons: [`RSI diário em ${s.rsi.toFixed(0)}`, `Preço ${s.distE50.toFixed(1)}% da EMA50`, `Idade do ciclo: ${s.cycleAge ?? "—"} dias`],
    };
  }
  if (a.buyStatus === "JANELA DE ACUMULAÇÃO") {
    return {
      label: "ACUMULAÇÃO FAVORÁVEL",
      tone: "green",
      summary: "Condições técnicas favoráveis à acumulação gradual, sem pressa.",
      reasons: a.evaluation.buy.checks.filter((c) => c.ok).map((c) => c.label),
    };
  }
  if (a.buyStatus === "MONITORANDO") {
    return {
      label: "AGUARDAR CONFIRMAÇÃO",
      tone: "yellow",
      summary: "Há sinais de fraqueza de preço, mas o gatilho de sobrevenda ainda não confirmou.",
      reasons: a.evaluation.buy.checks.map((c) => `${c.ok ? "✔" : "✖"} ${c.label}`),
    };
  }
  return {
    label: "COMPRAS PROGRAMADAS",
    tone: "gray",
    summary: "Sem oportunidade extraordinária. Disciplina: mantenha as compras programadas do mês.",
    reasons: [`Regime: ${s.regime.label}`, `Idade do ciclo: ${s.cycleAge ?? "—"} dias`, `Drawdown da máxima de 365d: ${s.dd365.toFixed(0)}%`],
  };
}

/** Texto curto para o resumo da estratégia (Início). */
export function strategyInterpretation(a: AnalysisResult): string {
  if (!a.ready || !a.evaluation) return "Análise indisponível — aguardando dados.";
  if (a.evaluation.strat.ddAth <= -40 && a.evaluation.regime.regime !== "BULL") return "Drawdown profundo: zona historicamente favorável à acumulação — manter DCA e tranches pequenas da reserva; não vender por profundidade nem idade do ciclo.";
  if (a.topStatus === "ALERTA ESTRUTURAL ATIVO") return "Ciclo avançado rompido com preço perto das máximas: realizar em parcelas pequenas; o núcleo permanece — vender tudo historicamente não superou o manter.";
  if (a.partialStatus === "SELL PARCIAL SUGERIDO") return "Exaustão parabólica confirmada: realização parcial sugerida (15%). Não indica fim do ciclo.";
  if (a.buyStatus === "DIP CONFIRMADO" || a.buyStatus === "JANELA DE ACUMULAÇÃO") return "Sobrevenda com estrutura de alta intacta: janela de acumulação com a melhor estatística histórica.";
  if (a.partialStatus === "EXAUSTÃO EM FORMAÇÃO" || a.topStatus === "ESTRUTURA EM DETERIORAÇÃO") return "Sinais iniciais de enfraquecimento, sem confirmação suficiente.";
  if (a.evaluation.regime.regime === "BULL") return "Tendência positiva: manter e continuar os aportes — nenhum timing testado superou o DCA.";
  return "Sem sinais claros. Mantenha a disciplina do plano.";
}
