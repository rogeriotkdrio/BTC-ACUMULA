/**
 * CONFIGURAÇÃO DO MOTOR DE INTELIGÊNCIA — pesos e limiares documentados.
 *
 * Hierarquia multi-timeframe (fixa): 1D = CONTEXTO (40%), 4H = CONFIRMAÇÃO (40%), 1H = GATILHO (20%).
 * Cada camada gera uma nota 0–100 (soma dos pesos internos abaixo). O score final é
 *   score = 0.40 * diário + 0.40 * 4H + 0.20 * 1H
 *
 * Os pesos internos de cada camada somam 100 e são independentes para BUY, SELL PARCIAL e SELL TOPO.
 *
 * ATENÇÃO — STATUS DO BUY: o arquivo Pine Script "BTC EXTREME BUY SELL SCORE v3.1" NÃO foi
 * entregue junto ao prompt. Os pesos/limiares de BUY abaixo seguem a ESTRUTURA descrita
 * (RSI+Stochastic, divergências regulares/ocultas, setup diário com memória, confirmação 4H,
 * gatilho 1H, BUY 3 / BUY 4, ciclo com proteção contra repetição), mas NÃO são uma cópia
 * validada do Pine. Quando o código original estiver disponível, basta substituir
 * `src/lib/engine/buy.ts` mantendo a interface `evaluateBuy`. Ver docs/ARQUITETURA.md.
 */
export const ENGINE_CONFIG = {
  tfWeights: { daily: 0.4, h4: 0.4, h1: 0.2 },

  /** Mínimo de candles fechados para que a análise seja considerada possível. */
  minIndex: { daily: 364, h4: 60, h1: 60 },

  regime: {
    slopeBars: 20, // inclinação da EMA200 diária medida em 20 candles
  },

  buy: {
    memoryBars: 5, // memória do setup diário (candles diários)
    setupMinDaily: 50, // nota diária mínima para "armar" o setup
    buy3Score: 60,
    buy4Score: 75,
    buy3MinH4: 40,
    buy3MinH1: 40,
    buy4MinDaily: 65,
    buy4MinH4: 55,
    buy4MinH1: 50,
    buy4MaxDailyRsi: 35,
    buy4DrawdownPct: -25,
    activeWindowBars1h: 24, // quanto tempo (em candles 1H) um BUY emitido continua "ativo"
    cooldownBars1h: 24,
    rearmDailyRsi: 50,
    weights: {
      daily: { rsi: 25, stoch: 10, drawdown: 20, distEma: 15, bb: 10, divRegular: 20, divHidden: 10 },
      h4: { rsi: 25, stoch: 20, macd: 20, ema: 10, divRegular: 15, divHidden: 7, volume: 10 },
      h1: { stoch: 30, rsi: 25, macd: 20, candle: 15, div: 10 },
    },
  },

  sellPartial: {
    threshold: 65,
    pendingFrom: 45,
    monitorFrom: 20,
    minDailyContextNoExt: 25, // contexto diário sem contar "extensão"
    minH4: 40,
    minH1NoStoch: 25, // Stochastic isolado nunca gera SELL PARCIAL
    minPullbackPct: 6, // correção mínima desde a máxima de 20 dias

    bull: { minDailyContextNoExt: 40, minH4: 50, minPullbackPct: 10 }, // exigências extras em BULL
    confirmBars: 2, // candles 1H consecutivos confirmados (anti falso rompimento)
    activeWindowBars1h: 12,
    minGapBars1h: 48,
    weights: {
      daily: { rsiLoss: 20, extension: 15, bollinger: 15, rocDecel: 20, divergence: 30 },
      h4: { structure: 25, emaLoss: 20, macd: 20, rsi: 15, volReversal: 10, divergence: 10 },
      h1: { breakLow: 35, stoch: 20, rsi: 20, candle: 25 },
    },
  },

  sellTop: {
    threshold: 80,
    formingFrom: 55,
    monitorFrom: 25,
    minEvidence: 3,
    minEvidenceBull: 4,
    minPullbackPct: 12, // queda mínima desde a máxima de 60 dias
    minPullbackBullPct: 18,
    confirmBars: 3,
    activeWindowBars1h: 12,
    minGapBars1h: 24 * 14,
    weights: {
      daily: { divergence: 30, rsiPersist: 15, extension: 15, rocDecel: 15, rejection: 15, emaLoss: 10 },
      h4: { structure: 30, support: 20, macd: 20, rsiWeak: 15, divergence: 15 },
      h1: { confirm: 30, structure: 35, momentum: 35 },
    },
  },
} as const;
