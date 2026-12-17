/**
 * Camada de interpretação: transforma o resultado técnico em linguagem simples.
 * Nenhuma frase promete lucro ou garante previsões.
 */
import { ENGINE_CONFIG } from "./config";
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
  const ev = a.evaluation;
  const d = a.ctx!.d;
  const rsiD = d.rsi[ev.iD];
  const dist = d.distEma50[ev.iD];

  if (a.topStatus === "SELL TOPO CONFIRMADO") {
    return {
      label: "POSSÍVEL EXAUSTÃO DE CICLO",
      tone: "red",
      short: "Sinais combinados de exaustão.",
      explanation:
        "Foram identificados sinais combinados de exaustão, divergências e deterioração estrutural. O indicador classificou a situação como possível topo de ciclo. Ainda assim, trata-se de uma avaliação probabilística, não de certeza.",
      factors: topFactors(ev.top.daily.factors, ev.top.h4.factors, ev.top.h1.factors),
    };
  }
  if (a.partialStatus === "SELL PARCIAL CONFIRMADO") {
    return {
      label: "ATENÇÃO: POSSÍVEL CORREÇÃO",
      tone: "red",
      short: "Enfraquecimento com perda de estrutura.",
      explanation:
        "Foram identificados sinais de enfraquecimento e perda de estrutura no curto prazo. O indicador classificou a situação como oportunidade de realização parcial. Isso não confirma o fim do ciclo de alta.",
      factors: topFactors(ev.partial.daily.factors, ev.partial.h4.factors, ev.partial.h1.factors),
    };
  }
  if (a.partialStatus === "CONFIRMAÇÃO PENDENTE" || a.topStatus === "EXAUSTÃO EM FORMAÇÃO") {
    return {
      label: "ATENÇÃO: POSSÍVEL CORREÇÃO",
      tone: "orange",
      short: "Sinais iniciais, sem confirmação.",
      explanation:
        "Existem sinais iniciais de enfraquecimento, mas ainda não há confirmação suficiente. Evite antecipar movimentos.",
      factors: topFactors(ev.partial.daily.factors, ev.partial.h4.factors, ev.top.daily.factors),
    };
  }
  if (a.buyStatus.startsWith("BUY") || (ev.buy.setupActive && ev.buy.score >= 50)) {
    return {
      label: "OPORTUNIDADE DE ACUMULAÇÃO",
      tone: "green",
      short: "Condições técnicas favoráveis à compra.",
      explanation:
        "O Bitcoin apresenta condições técnicas favoráveis para acumulação. O contexto diário está indicando fraqueza de preço, enquanto os indicadores de curto prazo começam a demonstrar recuperação.",
      factors: topFactors(ev.buy.daily.factors, ev.buy.h4.factors, ev.buy.h1.factors),
    };
  }
  if (rsiD >= 70 || dist >= 20) {
    return {
      label: "MERCADO AQUECIDO",
      tone: "orange",
      short: "Valorização e momentum elevados.",
      explanation:
        "O Bitcoin apresenta valorização e momentum elevados. Isso não significa necessariamente um topo. Continue acompanhando os sinais de enfraquecimento.",
      factors: [`RSI diário em ${rsiD.toFixed(0)}`, `Preço ${dist.toFixed(1)}% acima da média de 50 dias`],
    };
  }
  if (ev.regime.regime === "BULL") {
    return {
      label: "MERCADO FAVORÁVEL",
      tone: "green",
      short: "Tendência positiva, sem sinais de venda.",
      explanation:
        "A tendência de longo prazo é positiva e não há sinais confirmados de enfraquecimento. Isso não é garantia de continuidade: siga seu plano de aportes com disciplina.",
      factors: ev.regime.reasons,
    };
  }
  return {
    label: "MERCADO NEUTRO",
    tone: "gray",
    short: "Sem sinais claros em nenhuma direção.",
    explanation:
      "Não há oportunidade clara de acumulação nem sinais de enfraquecimento relevantes. Manter o plano de aportes é a postura mais disciplinada.",
    factors: ev.regime.reasons,
  };
}

export interface LayerState {
  tf: string;
  role: string;
  text: string;
  tone: Tone;
}

/** Estado de cada camada (1D contexto, 4H confirmação, 1H gatilho) + resultado. */
export function layerStates(a: AnalysisResult): { layers: LayerState[]; result: string } {
  if (!a.ready || !a.evaluation) {
    return {
      layers: [
        { tf: "DIÁRIO", role: "Contexto", text: "SEM DADOS", tone: "gray" },
        { tf: "4H", role: "Confirmação", text: "SEM DADOS", tone: "gray" },
        { tf: "1H", role: "Gatilho", text: "SEM DADOS", tone: "gray" },
      ],
      result: "INDISPONÍVEL",
    };
  }
  const ev = a.evaluation;
  const B = ENGINE_CONFIG.buy;
  const dailyBuy = ev.buy.dailyMemory >= B.setupMinDaily;
  const dailyWeak = ev.partial.daily.score >= 40 || ev.top.daily.score >= 40;
  const h4Buy = ev.buy.h4.score >= B.buy3MinH4;
  const h4Sell = ev.partial.h4.score >= ENGINE_CONFIG.sellPartial.minH4;
  const h1Buy = ev.buy.h1.score >= B.buy3MinH1;
  const h1Sell = ev.partial.h1.score - (ev.partial.h1.factors.find((f) => f.key === "stoch")?.points ?? 0) >= ENGINE_CONFIG.sellPartial.minH1NoStoch;

  const layers: LayerState[] = [
    {
      tf: "DIÁRIO",
      role: "Contexto",
      text: dailyBuy ? "CONTEXTO FAVORÁVEL À COMPRA" : dailyWeak ? "CONTEXTO DE ENFRAQUECIMENTO" : "CONTEXTO NEUTRO",
      tone: dailyBuy ? "green" : dailyWeak ? "orange" : "gray",
    },
    {
      tf: "4H",
      role: "Confirmação",
      text: dailyBuy ? (h4Buy ? "CONFIRMAÇÃO DE ALTA ATIVA" : "CONFIRMAÇÃO PENDENTE") : h4Sell ? "CONFIRMAÇÃO DE BAIXA ATIVA" : "CONFIRMAÇÃO PENDENTE",
      tone: dailyBuy ? (h4Buy ? "green" : "yellow") : h4Sell ? "red" : "yellow",
    },
    {
      tf: "1H",
      role: "Gatilho",
      text: (dailyBuy && h1Buy) || (!dailyBuy && h1Sell) ? "GATILHO CONFIRMADO" : "GATILHO NÃO CONFIRMADO",
      tone: (dailyBuy && h1Buy) || (!dailyBuy && h1Sell) ? (dailyBuy ? "green" : "red") : "gray",
    },
  ];
  let result = "AGUARDAR";
  if (a.buyStatus.startsWith("BUY")) result = a.buyStatus;
  else if (a.topStatus === "SELL TOPO CONFIRMADO") result = "SELL TOPO CONFIRMADO";
  else if (a.partialStatus === "SELL PARCIAL CONFIRMADO") result = "SELL PARCIAL CONFIRMADO";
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
  const ev = a.evaluation;
  const d = a.ctx!.d;
  const rsiD = d.rsi[ev.iD];
  const dist = d.distEma50[ev.iD];
  const hot = rsiD >= 70 || dist >= 20 || a.partialStatus !== "SEM SETUP" && a.partialStatus !== "MONITORANDO";
  if (a.buyStatus.startsWith("BUY")) {
    return {
      label: "OPORTUNIDADE DE COMPRA",
      tone: "green",
      summary: `O motor registrou ${a.buyStatus} com todos os filtros obrigatórios. É uma avaliação probabilística; decida com calma e com o seu plano.`,
      reasons: ev.buy.checks.filter((c) => c.ok).map((c) => c.label),
    };
  }
  if (hot) {
    return {
      label: "MERCADO AQUECIDO — EVITAR FOMO",
      tone: "orange",
      summary: "O mercado está esticado ou mostrando enfraquecimento. Evite compras por impulso e mantenha apenas o plano programado.",
      reasons: [`RSI diário em ${rsiD.toFixed(0)}`, `Preço ${dist.toFixed(1)}% da média de 50 dias`, `SELL PARCIAL: ${a.partialStatus}`],
    };
  }
  if (ev.buy.setupActive) {
    return {
      label: "AGUARDAR CONFIRMAÇÃO",
      tone: "yellow",
      summary: "O contexto diário sugere fraqueza de preço, mas 4H e 1H ainda não confirmaram a recuperação.",
      reasons: ev.buy.checks.slice(0, 4).map((c) => `${c.ok ? "✔" : "✖"} ${c.label}`),
    };
  }
  if (ev.buy.daily.score >= 30) {
    return {
      label: "ACUMULAÇÃO FAVORÁVEL",
      tone: "green",
      summary: "Há sinais de desconto no contexto diário. Boa região para acumular gradualmente, sem pressa.",
      reasons: ev.buy.daily.factors.filter((f) => f.points > 0).map((f) => f.label),
    };
  }
  return {
    label: "COMPRAS PROGRAMADAS",
    tone: "gray",
    summary: "Sem oportunidade extraordinária. Disciplina: mantenha as compras programadas do mês.",
    reasons: [`Regime: ${ev.regime.label}`, `Score BUY: ${ev.buy.score}`],
  };
}

/** Texto curto para o resumo da estratégia (Início). */
export function strategyInterpretation(a: AnalysisResult): string {
  if (!a.ready || !a.evaluation) return "Análise indisponível — aguardando dados.";
  if (a.topStatus === "SELL TOPO CONFIRMADO") return "Possível exaustão de ciclo (avaliação probabilística, não é certeza).";
  if (a.partialStatus === "SELL PARCIAL CONFIRMADO") return "Enfraquecimento com perda de estrutura: realização parcial pode ser considerada. Não indica fim do ciclo.";
  if (a.buyStatus.startsWith("BUY")) return "Condições técnicas favoráveis para acumulação.";
  if (a.partialStatus === "CONFIRMAÇÃO PENDENTE" || a.topStatus === "EXAUSTÃO EM FORMAÇÃO")
    return "Sinais iniciais de enfraquecimento, sem confirmação suficiente.";
  if (a.evaluation.regime.regime === "BULL") return "Tendência positiva, sem confirmação de oportunidade de realização.";
  return "Sem sinais claros. Mantenha a disciplina.";
}
