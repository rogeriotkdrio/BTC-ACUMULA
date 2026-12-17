/**
 * CONFIGURAÇÃO DO MOTOR — portagem fiel do Pine Script
 * "BTC EXTREME BUY SELL SCORE v3.3" (arquivo fonte da verdade).
 *
 * Hierarquia fixa: 1D = SETUP/CONTEXTO (40%), 4H = CONFIRMACAO (40%), 1H = GATILHO (20%).
 * score = 0.40*diário(memória) + 0.40*4H + 0.20*1H + bônus de divergência regular.
 *
 * v3.3: SELL único com níveis 3 (>=65) e 4 (>=80); guarda de tendência SEMANAL
 * (bloqueia venda enquanto o ciclo de alta estiver intacto); gatilho de venda exige
 * candle de venda; venda exige virada de momentum diário; venda bloqueada durante
 * o ciclo de compra. Ver docs/ARQUITETURA.md e metodologia_indicador_para_analista.md.
 */
export const ENGINE_CONFIG = {
  tfWeights: { daily: 0.4, h4: 0.4, h1: 0.2 },

  /** Mínimo de candles fechados para a análise ser possível. */
  minIndex: { daily: 364, h4: 60, h1: 60, w: 60 },

  regime: { slopeBars: 20 },

  /** Limiares de classificação (Pine: lvMonitor/lvExtreme/lvExceptional). */
  levels: { monitor: 50, extreme: 65, exceptional: 80 },

  /** Filtros hierárquicos (Pine: macroMin3/confMin3/macroMin4/confMin4/trigMin). */
  filters: { macroMin3: 40, confMin3: 30, macroMin4: 60, confMin4: 45, trigMin: 40 },

  /** Parâmetros RSI/Stochastic (Pine grp4). */
  rsi: { len: 14, os: 30, osx: 25, ob: 70, obx: 75 },
  stoch: { os: 20, ob: 80, validity: 3 },

  /** Divergências RSI (Pine grp5): validade 10, bônus 8 diária / 10 no 4H, oculta +30 no RSI. */
  div: { validity: 10, bonusDaily: 8, bonus4h: 10, hidPoints: 30 },

  buy: {
    memoryBars: 10, // Pine: setupMem
    setupMinDaily: 40, // macroMin3 (armar o setup)
    buy3Score: 65, // lvExtreme
    buy4Score: 80, // lvExceptional
    buy3MinH4: 30, // confMin3
    buy3MinH1: 40, // trigMin
    buy4MinDaily: 60, // macroMin4
    buy4MinH4: 45, // confMin4
    buy4MinH1: 40,
    activeWindowBars1h: 24, // janela de exibição do status (UI)
    cooldownBars1h: 12, // Pine: cooldownEq = 12 barras de 1H
    resetMacro: 35, // fim do ciclo: setup diário < 35
    stepPct: 15, // fim do ciclo: preço anda 15% além do último sinal
    weights: {
      daily: { rsi: 25, distEma: 20, drawdown: 25, bb: 15, roc: 15 },
      h4: { rsi: 20, stoch: 25, macd: 15, volume: 20, candle: 20 },
      h1: { stoch: 40, rsi: 30, candle: 30 },
    },
  },

  /** SELL v3.3 (nível 3 = extremo, nível 4 = excepcional com divergência obrigatória). */
  sell: {
    threshold: 65, // lvExtreme
    threshold4: 80, // lvExceptional
    monitorFrom: 50, // lvMonitor
    memoryBars: 10,
    setupMinDaily: 40,
    minH4: 30,
    minH1: 40,
    minDaily4: 60,
    minH44: 45,
    activeWindowBars1h: 12,
    cooldownBars1h: 12,
    resetMacro: 35,
    stepPct: 15,
    needTurn: true, // exige virada do RSI diário (turnBars) ou divergência regular diária
    turnBars: 3,
    needCandle: true, // exige candle de venda no gatilho (revSell >= 60)
    blockInBuyCycle: true, // não vende enquanto o ciclo de compra estiver ativo
    weights: {
      daily: { rsi: 25, proxMax: 20, distEma: 20, bb: 20, roc: 15 },
      h4: { rsi: 20, stoch: 25, macd: 15, volume: 20, candle: 20 },
      h1: { stoch: 40, rsi: 30, candle: 30 },
    },
  },

  /** GUARDA DE TENDENCIA SEMANAL (v3.3) — anti-venda-prematura em alta forte. */
  guard: {
    on: true,
    weeks: 2, // libera após N semanas fechadas abaixo da EMA50 semanal
    useRoc: true, // exige ROC(30) semanal negativo
    rocMax: 0, // ROC semanal máximo para liberar (%)
    heatOn: true, // bloqueio extra: calor diário extremo (v3.2)
    heatDist: 8, // dias acima da EMA50 (%)
    heatRoc: 15, // ROC(30) diário (%)
  },

  /** Compatibilidade com textos existentes (explore/configurações) — níveis 3/4. */
  sellPartial: { threshold: 65, pendingFrom: 45, monitorFrom: 20, minH4: 30, minH1NoStoch: 25, activeWindowBars1h: 12, minGapBars1h: 12 },
  sellTop: { threshold: 80, formingFrom: 55, monitorFrom: 25, activeWindowBars1h: 12, minGapBars1h: 12 },
} as const;
