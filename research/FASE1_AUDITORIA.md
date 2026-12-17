# FASE 1 — AUDITORIA COMPLETA (Inventário e Diagnóstico)

Data: 2026-12-17 · Branch: `arena/65fa3955-btc-acumula` · Base: commit `d4e1a4e` (protótipo enviado pelo usuário)

## 1. O que existe

**Stack**: Next.js (App Router) 100% client-side + TypeScript + Tailwind + Recharts + IndexedDB; fluxo Capacitor→APK documentado. Testes com Vitest (39).

**Módulos do motor** (`src/lib/engine`): portagem declarada do Pine Script "BTC EXTREME BUY SELL SCORE v3.3" — camadas 1D (setup 40%) / 4H (confirmação 40%) / 1H (gatilho 20%), RSI/Stochastic/MACD/Bollinger/ROC/drawdown/distância de EMA/divergências, regime diário (EMA200/EMA50), "guarda de tendência semanal" anti-venda-prematura, máquinas de estado (cooldown/step/reset), F&G *proxy* derivado só de preço.

**Dados**: cliente público Binance (sem chaves), fallback `data-api.binance.vision`, cache IndexedDB, throttle 4 s, candles fechados (`closedOnly`), alinhamento multi-timeframe sem lookahead por `closeTime`. Páginas: Home, Mercado, Carteira, Acumulação, Configurações, Diagnóstico, Diário.

**Integridade**: sem valores inventados; modo demo isolado e rotulado; backup/restauração JSON validado; banco local nunca apagado em upgrade. ✅ Bases sólidas que serão preservadas.

## 2. Achados críticos (o comitê classifica por severidade)

| # | Severidade | Achado |
|---|---|---|
| A1 | 🔴 GRAVE | **2 testes falham agora**: no cenário sintético `cycleTop` o motor emite **0 SELL_TOP** (esperado 1–2) e o teste "sem lookahead" falha (`evaluateAt` → null em t intermediário). O motor atual **não vende nem no topo sintético** e sua própria verificação de não-repaint quebra. |
| A2 | 🔴 GRAVE | **Nenhuma validação estatística com dados reais.** `docs/ARQUITETURA.md` admite: pesos "provisórios e NÃO validados". Todos os testes usam candles sintéticos GBM com fases desenhadas à mão — um backtest de ficção não valida uma estratégia. |
| A3 | 🔴 GRAVE | **Incoerência estrutural do score SELL**: a camada diária pontua *proximidade da máxima de 365d + ROC alto + preço esticado acima da EMA50* — ou seja, pontua máximo exatamente quando a tendência é mais forte. O resultado é o problema nº 1 do dono do projeto: **vendas prematuras**, contidas depois por "remendos" (guarda semanal, `blockInBuyCycle`, `needTurn`). Redes de bloqueio empilhadas sobre um score mal calibrado = sinais tardios (guarda) ou falsos (score). |
| A4 | 🟠 ALTO | **F&G é um proxy de preço** (RSI+drawdown+ROC+distância EMA): matematicamente **não pode acrescentar informação** além do próprio preço. A missão pede investigação do índice **real** (alternative.me) — com fallback para o proxy quando offline. |
| A5 | 🟠 ALTO | **Histórico de eventos curto demais**: replay sobre apenas 1000 candles de 1H (~41 dias) → a UI mostra "eventos" de pouco mais de 1 mês; `minIndex.daily=364` exige 365 dias para a análise sequer iniciar. |
| A6 | 🟠 ALTO | **Alocação não é dirigida por sinal**: `immediatePct` fixo (50/50) independente de regime/preço/score; o objetivo do dono (aumentar BTC acumulado com reserva de oportunidade) não está implementado como política testada. |
| A7 | 🟡 MÉDIO | Sem backtesting no app; sem comparação com Buy & Hold; sem taxas; sem MFE/MAE; sem walk-forward. |
| A8 | 🟡 MÉDIO | Sem dados históricos longos: limit 1000 → diário cobre ~2,7 anos (um ciclo); sem 2013/2017/2021 para estudar topos. |
| A9 | 🟡 MÉDIO | `minIndex.daily=364` torna o app inutilizável por 12 meses para usuário novo — sem modo degradado honesto (hoje ele apenas diz "dados insuficientes"). |
| A10 | ⚪ INFO | `blockInBuyCycle` acopla máquinas de compra e venda: um BUY travado impede SELL de emergência. Risco de segurança patrimonial. |

## 3. O que será PRESERVADO (funciona bem)

- Cliente Binance público + cache + fallback + candles fechados (sem repaint nos dados).
- Carteira (custo médio, P&L, equity em BRL com BTCBRL real), reserva, diário, metas, backup.
- Regime diário EMA200/EMA50 (simples e verificável).
- Princípios de integridade (nunca inventar dados; rotular cache/demo).
- UI mobile simples (7 páginas) — será refinada, não reconstruída.
- IndexedDB e backups.

## 4. Decisões de auditoria

1. **Substituir** o score 40/40/20 herdado do Pine (não verificável) por uma estratégia **definida por evidência histórica real** (FASE 3), mantendo a infraestrutura MTF sem-lookahead.
2. **Integrar F&G real** (alternative.me, público, sem chave) com fallback ao proxy rotulado.
3. **Construir pipeline de backtest** com dados reais (longa história), walk-forward, taxas, MFE/MAE, comparação vs Buy & Hold e vs DCA.
4. **Corrigir** os testes quebrados e o acoplamento A10.
5. **Tornar a alocação mensal dirigida por sinais** (política testada, não chute).
