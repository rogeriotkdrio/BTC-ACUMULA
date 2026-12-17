# Arquitetura e motor de inteligência

## Princípios de integridade
- Preço, saldo e resultado **nunca são inventados**. Sem dados → "ANÁLISE INDISPONÍVEL — AGUARDANDO DADOS".
- Cotação em cache é sempre rotulada **DESATUALIZADO** (faixa amarela + selo no card). Considera-se desatualizado após `max(3 × intervalo, 90 s)` ou quando vem do cache.
- Dados de demonstração só existem no **Modo demonstração** (faixa laranja permanente, valores marcados "SIMULADO").
- Banco local nunca é apagado em upgrades (`onupgradeneeded` só cria stores ausentes). "Limpar dados" exige confirmação.

## Dados Binance (somente públicos)
`GET /api/v3/ticker/price` (validação), `GET /api/v3/ticker/24hr` (preço + variação 24 h), `GET /api/v3/klines` (1h, 4h, 1d, 1w).
BTCUSDT é a referência técnica; BTCBRL é usado diretamente para patrimônio em reais (e a taxa USD/BRL é BTCBRL ÷ BTCUSDT).
Falha → último dado válido do cache (marcado) · limite: requisições idênticas em < 4 s reutilizam a resposta · fallback de host `data-api.binance.vision`.

## Multi-timeframe sem lookahead
`1D = contexto (40%)`, `4H = confirmação (40%)`, `1H = gatilho (20%)`. Para cada candle 1H fechado `t`, usa-se o último 4H/1D com `closeTime ≤ closeTime(t)`.
Candles em formação são descartados (`closedOnly`). Pivôs/divergências só aparecem em `pivô + 5` candles (confirmação). Testes verificam que os valores em `t` não mudam quando candles futuros chegam.

## Regime (diário)
BULL: preço > EMA200, EMA50 > EMA200, EMA200 subindo (20 candles). BEAR: o inverso. Caso contrário TRANSIÇÃO.

## BUY — ⚠ status
O Pine Script **BTC EXTREME BUY SELL SCORE v3.1 não foi fornecido**. `engine/buy.ts` implementa a **estrutura** descrita (RSI + Stochastic, divergências bullish regulares/ocultas,
setup diário com memória de 5 candles, confirmação 4H, gatilho 1H, score 40/40/20, BUY 3 ≥ 60 e BUY 4 ≥ 75 com filtros, ciclo com trava e rearme por recuperação diária),
mas **os pesos são provisórios e NÃO foram validados contra o TradingView**. Para a portagem fiel basta substituir `evaluateBuy`/camadas mantendo a interface. Nenhuma lógica foi "inventada em silêncio": esta limitação também aparece no app.

## SELL — reconstruído
Dois scores independentes, cada um com camadas diária/4H/1H e pesos internos em `engine/config.ts`.
- **SELL PARCIAL** (≥ 65): exige enfraquecimento diário real (sem contar extensão), perda de estrutura 4H, 4H ≥ 40, 1H **sem Stochastic** ≥ 25 e correção ≥ 6% (10% em BULL, com contexto diário ≥ 40 e 4H ≥ 50).
- **SELL TOPO** (≥ 80): exige estrutura 4H (topo mais baixo + fundo rompido), quebra de estrutura 1H, confluência de ≥ 3 evidências diárias (≥ 4 em BULL), regime ≠ BEAR, queda ≥ 12% da máxima de 60 d (18% em BULL) e, em BULL, divergência bearish regular + perda da EMA20.
- RSI alto, preço acima da EMA50 ou perto da máxima anual **só pontuam junto de perda de força**.
- Máquinas de estado **independentes**: confirmação em candles consecutivos (parcial 2, topo 3), intervalo mínimo (48 h / 14 d), desbloqueio por recuperação estrutural (4H acima da EMA50 + MACD + rompimento de topo + diário acima da EMA20) ou novo contexto (nova máxima).

## Resultados dos testes de cenário (sintéticos, determinísticos)
Execute `npx vitest run`. Os cenários (bull forte, correções em bull, lateral, transição, topo de ciclo, bear) verificam: nenhum SELL TOPO em bull forte/lateral/transição/bear, poucos SELL PARCIAL em bull forte,
SELL TOPO só depois do topo no cenário de topo duplo, filtros obrigatórios em todo sinal emitido, intervalo mínimo entre sinais, ausência de lookahead.
**Limitações conhecidas:** (1) são candles sintéticos, **não** um backtest com dados reais da Binance; (2) no cenário "correções em bull" o motor ainda emite 1 SELL TOPO numa correção de ~20% depois de +32% (indistinguível de um topo pelos critérios atuais) — documentado e limitado por teste (≤ 1);
(3) o SELL TOPO tende a ser tardio por exigir confirmação estrutural.

## Notificações
`planNotifications` (puro): 1 por janela (padrão 6 h), nunca repete a mesma chave de evento, separa **alertas técnicos** de **avisos informativos**, respeita desativação. Entrega pela Notification API; no APK use `@capacitor/local-notifications` (pendente).
