/**
 * CONFIGURAÇÃO DO MOTOR — v4.0 (ACUMULA-1).
 *
 * A antiga hierarquia de scores 40/40/20 (portagem do Pine v3.3) foi aposentada
 * após o comitê de 8 agentes + backtest walk-forward 2018-2026 (research/RELATORIO_FINAL.md):
 * o score SELL recompensava preço alto/forte (comprava o topo) e disparava em
 * correções de 20-30% dentro do bull — exatamente o problema #1 do usuário.
 *
 * A decisão agora vive em strategy.ts (regras dicotômicas com evidência validada);
 * este arquivo retém apenas o mínimo operacional.
 */
export const ENGINE_CONFIG = {
  /** Mínimo de candles fechados por timeframe para contexto gráfico. */
  minIndex: { daily: 364, h4: 60, h1: 60, w: 60 },
  regime: { slopeBars: 20 },
  /** Peso conceitual das camadas de contexto na UI (leitura humana, não decisão). */
  tfWeights: { daily: 0.4, h4: 0.4, h1: 0.2 },
} as const;
