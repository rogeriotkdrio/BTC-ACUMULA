# Arquitetura e motor de inteligência — v4.0 (ACUMULA-1)

> **Mudança de geração (dez/2026):** o motor de scores 40/40/20 portado do Pine "BTC EXTREME BUY SELL
> SCORE v3.3" foi **aposentado** após auditoria + comitê de 8 agentes + backtest walk-forward com dados
> reais da Binance 2018-2026 (`research/RELATORIO_FINAL.md`). Motivo principal: o score SELL recompensava
> preço alto e momentum forte — vendia em correções de 20-30% dentro de bull (o problema nº 1 do usuário)
> e não tinha evidência estatística de vantagem. A decisão agora é **diária, dicotômica e baseada em
> evidência**, com o mesmo núcleo validado no backtest (research/policy.py).

## Princípios de integridade
- Preço, saldo e resultado **nunca são inventados**. Sem dados → "ANÁLISE INDISPONÍVEL — AGUARDANDO DADOS".
- Somente **candles fechados** entram em qualquer cálculo (`closedOnly`); o candle em formação é descartado.
- Cotação em cache é sempre rotulada **DESATUALIZADO** (faixa amarela + selo no card).
- Dados de demonstração só existem no **Modo demonstração** (faixa laranja permanente, valores "SIMULADO").
- Nenhuma credencial, nenhum pedido de TradingView/ordem/saque. O app é informativo: **nunca executa ordens**.
- Banco local nunca é apagado em upgrades (`onupgradeneeded` só cria stores ausentes).

## Fontes de dados (públicas, sem chave)
- Binance Spot (`api.binance.com`, fallback `data-api.binance.vision`): `ticker/24hr`, `klines` (1h, 4h, 1d, 1w).
  BTCUSDT é a referência técnica; BTCBRL direto para patrimônio em reais.
- **Medo & Ganância real** (alternative.me, `limit=1`, cache 1 h, sem credencial) — contexto/modulador.
  Fallback automático: índice local derivado só de dados Binance (`engine/fng.ts`), claramente rotulado proxy.
- Falha de rede → último dado válido do cache, sempre marcado.

## Estratégia ACUMULA-1 (`engine/strategy.ts` — decisão diária)
Estado default = **MANTER + aporte programado** (DCA). Regras emitidas somente no fechamento diário:

| Sinal | Condições obrigatórias (todas) | Ação sugerida |
|---|---|---|
| **JANELA DE ACUMULAÇÃO (BUY)** | Regime BULL/TRANS · RSI diário < 30 · sem exaustão ativa | Aporte do mês + até 50% da reserva de oportunidade |
| **CAPITULAÇÃO (BUY em BEAR)** | RSI diário ≤ 25 · queda > 50% da máxima de 365d | Acumulação escalonada em 2-3 parcelas (única rota de compra válida em bear; mediana +44% em 180d, n=51) |
| **SELL PARCIAL (exaustão parabólica)** | Regime BULL · idade do ciclo > 250 d pós-halving · preço > EMA50 +26% · RSI > 74 | Realizar **15%**, caixa volta à reserva; reavaliar recompra em dip |
| **ALERTA ESTRUTURAL (ex-SELL TOPO)** | Idade > 300 d · **dd_ATH > −25% (perto das máximas)** · regime ≠ BULL | **Advisory** — nunca venda total: parcelas pequenas; reentrada quando o regime voltar a BULL acima da EMA200 ou RSI < 45. Em drawdown profundo o alerta NUNCA sugere venda — vira "DRAWDOWN PROFUNDO — MODO ACUMULAÇÃO" |
| **MANTER** | qualquer outro estado | Seguir plano; nenhum timing testado superou o DCA de forma robusta |

Evidência resumida (detalhes no relatório):
- RSI < 30 com regime intacto é o gatilho de compra com melhor estatística (mediana 180d +97,7% vs +35,2% de dias quaisquer, n=48). F&G baixo **isolado** não tem vantagem — entra só como contexto.
- SELL PARCIAL disparou 5× entre 2018-2026; em 5/5 o preço caiu nos 90d seguintes (MAE mediano −20%).
- Seguida com disciplina, a estratégia acumulou **+3,3% BTC / +3,4% R$ vs DCA puro** no período 2018-2026,
  com drawdown máximo **5,6 p.p. menor** (−69,1% vs −74,7%). No out-of-sample 2023-2026 o retorno é
  praticamente igual ao DCA (−1,3% BTC) com drawdown melhor (−53,6% vs −56,4%).
- A razão PI-cycle (SMA111 / 2×SMA350) é **contexto**: acertou os topos de 2017 e 2021-04 mas falhou em
  2021-11, 2025-10 e 2026-09 — nunca é gatilho de venda.

## Multi-timeframe sem lookahead
A **decisão é no gráfico diário fechado** (o timeframe validado no backtest). 4H/1H/semanal permanecem
como contexto de leitura humana (gráficos/indicadores) e são alinhados por `closeTime` sem olhar o futuro.
Pivôs/divergências só aparecem em `pivô + 5` candles. Testes verificam que a avaliação em `t` não muda
quando candles futuros chegam.

## Regime (diário)
BULL: preço > EMA200, EMA50 > EMA200, EMA200 subindo (20 candles). BEAR: o inverso. Caso contrário TRANSIÇÃO.
Em BEAR o app não sugere compra de dip por impulso (evidência: RSI<30 em bear não tem vantagem estatística).

## Máquinas de estado / cooldowns (diários)
Um evento por tipo respeita cooldown próprio (BUY_DIP 7 d, SELL_PARCIAL 45 d, SELL_TOP 30 d) — sem repetição
em regime contínuo. Status legíveis: `DIP CONFIRMADO`, `JANELA DE ACUMULAÇÃO`, `MONITORANDO`, `SEM OPORTUNIDADE`;
`SELL PARCIAL SUGERIDO`, `EXAUSTÃO EM FORMAÇÃO`; `ALERTA ESTRUTURAL ATIVO`, `ESTRUTURA EM DETERIORAÇÃO`.

## Resultados dos testes (38 casos, `npx vitest run`)
- Sem lookahead/repaint (avaliação idêntica com/sem candles futuros; candle em formação descartado).
- Cooldowns respeitados; **todo evento emitido satisfaz todas as condições no candle de emissão**.
- Dips de ~10% em bull (EMA200 intacta): **zero** SELL_TOP e zero SELL_PARCIAL (problema nº 1 do usuário).
- Correções de ~16% que rompem EMA200 com ciclo > 300 d: alerta estrutural só então — igual ao comportamento
  validado no ciclo real (2021-05, 2025-11, 2026-02).
- RSI<30 em BEAR nunca gera BUY_DIP; unidades de idade de halving e razão PI verificadas.

## ACUMULA-2 — motor de oportunidade (missão 2026-12-18)
- `src/lib/engine/opportunity.ts`: classificador de 6 níveis (EXCEPCIONAL/FORTE/BOA/NORMAL/
  AGUARDAR_EXTRA/ALERTA_RISCO) calibrado no EXP-10 (mediana 180d monotônica); fatores pro/contra
  com evidência; custo de esperar (EXP-9); mult adaptativo opcional (P5, autofinanciado).
- `src/lib/engine/analogos.ts` + `analogos-data.ts` (5.464 dias, gerado por research/analogs_study.py):
  KNN K=40 contra o estado atual — top-8 + piores análogos + medianas 7/30/90/180/365d e mdd180.
- `strategy.ts`: `StrategyEval.opp` (motor em cada candle) + guard EXP-11 — SELL PARCIAL bloqueado
  em BOA/FORTE/EXCEPCIONAL (nunca realizar em zona de acumulação; EXP-11 validado).
- **Identidade visual "MINERAL TERMINAL"**: grafite #0C0D0F · marfim #EAE6DB · laranja
  Bitcoin #F7931A como único acento de marca · verde ácido #A3E635 (só resultado positivo) ·
  vermelho mineral #E5484D; Instrument Serif (display) × JetBrains Mono (dados) × Archivo
  (corpo) via @fontsource; assinaturas: hairlines, régua de tiques (.tick-rule), malha técnica
  (.grid-bg), ScoreBar em 20 blocos, era de halving no hero; hero editorial com preço tabular ×
  acumulado; gráficos com tooltip mono e EMA20 laranja/EMA50 marfim; ícone ₿ mineral próprio.
- **Auditoria final (EXP-17)**: contagens por EPISÓDIOS independentes (não dias consecutivos)
  nos tiles; IC95 bootstrap por blocos; estatística PRINCIPAL = grupo do nível × COMPLEMENTARES
  (faixas/analogias) rotulados; analogos.ts = 7 dimensões (MVRV omitido — diferença documentada);
  simulador em 3 blocos + premissas; carteira com fonte única + timestamp; MACD/RSI com critério
  explícito; ESTABILIZAÇÃO visível (sem ela a escada não libera tranche — já era o código).
- **Seção Regime em 3 dimensões (EXP-16)**: Contexto (regime + 3 critérios) · Evidências
  históricas (tiles com n e caveat OOS; raso em BEAR = amostra pequena 2025-26, n=6 completo) ·
  Motor (atratividade + decisão operacional = buy.action, fonte única); recolhível "Análise
  histórica e critérios"; layerStates.result (string concatenada morta) removido.
- **Score único no painel técnico (EXP-15)**: base EXCEPCIONAL 90 ⇒ base+moduladores = 100 exatos;
  camada BUY replica a aritmética oficial (soma dos fatores = score, testado); "Contexto · não
  decide" nos 4H/1H; fatores favoráveis/cautela separados; grupos de comparação (+92,3% faixa ×
  +123,2% subgrupo) identificados no card do Motor.
- **Hierarquia regime × oportunidade (EXP-14)**: aba Regime = contexto de tendência; Motor =
  atratividade; dip raso em BEAR é o perigo real (10/10 históricos seguiram caindo) — profundidade
  decide, não regime; Inteligência de mercado com conclusão curta + indicadores + "Entenda o cenário".
- **SELL TOPO por evidência independente (EXP-13)**: gate de zona (dd_ATH > −25) + distribuição +
  exaustão + PI; dd/idade/regime só contexto (1.463 dias do score antigo eram zona de acumulação);
  fonte única `top.score`/`top.blocked` (effScore proibido por teste); SELL PARCIAL sem idade como fator.
- **BUY rebasado (EXP-12)**: score = atratividade de acumulação (nível + moduladores validados);
  estados BUY = níveis (DCA NORMAL/OPORTUNIDADE/AGUARDAR/CAUTELA); dip clássico preservado; BEAR =
  contexto de risco (não bloqueia compra); `top.effScore` reflete o bloqueio do alerta em dd profundo.
- Acumulação: card "Motor de oportunidade de acumulação" (veredito, fatores, analogias, tranche da
  escada via `reserveLadder`, aporte adaptativo opcional); Planejamento: aporte dinâmico por NÍVEL
  (P5) quando ligado; Mercado: linha do nível no card de regime.
- Regras preservadas: F&G/MVRV só contexto; aporte-base nunca cancelado; SELL TOPO só perto das
  máximas; dd profundo/idade/regime nunca vendem; reforço em tranches com teto mensal.

## Dados on-chain (camada informativa)
- `src/lib/market/onchain.ts`: coleta diária com cache local (IndexedDB) e fallback silencioso.
- Fontes: Coin Metrics Community (MVRV/PriceUSD, CC BY-NC), BGeometrics (Z-Score, NUPL, SOPR,
  Realized Price — máx. 1×/dia, 15 req/dia, ~7d de atraso), mempool.space (hashrate/dificuldade);
  Kote Charts = metodologia apenas. Nenhuma fonte paga.
- Painel na Acumulação ao lado do F&G com rótulos fixos: euforia (MVRV ≥ 2,5 / NUPL ≥ 0,7) =
  "contexto, não venda"; preço < realized price = "reforça o DCA". Atribuição exibida no card.
- **Nada é ligado ao motor**: critério de decisão exige aprovação no teste EXP-8
  (`docs/comite/RELATORIO_FINAL.md` — MVRV ≥ 2,5 REPROVADO em 2026-12-18).

## DCA quantitativo (estudo §12)
- Reserva de oportunidade é **autofinanciada** (desviar renda custou −19,5% a −25% BTC em 9 anos).
- `lumpPlan()` (Acumulação): capital extra hoje ⇒ lump sum, EXCETO entrada em BEAR/dd profundo ⇒ 3 parcelas.
- `reserveLadder()`: escada −30/−40/−50/−60/−70% (20-30% da reserva por nível), teto mensal, confirmação
  por ESTABILIZAÇÃO (RSI↑&close↑); F&G (nível ou tendência 7/14/30d) nunca libera tranche (§12).
- Carteira exibe as 9 métricas da regra D (BTC por R$1k, máxima perda histórica via snapshots diários etc.).

## Profundidade de drawdown e análise de oportunidade
`drawdownATH` (cummax da janela diária carregada) mede a profundidade REAL de ciclo — o dd365 subestima
quando o topo tem >1 ano (dez/2026: −54,6% vs −64,7% real). O card "Análise de oportunidade" (Acumulação)
e a inteligência de mercado respondem à pergunta central do usuário com as medianas por faixa de
profundidade (research/drawdown_study.py §11): manter + DCA acumula mais; reforço só em tranches
(25% da reserva, teto 1 aporte/mês, com estabilização RSI↑/close↑ ou F&G≤25); vender por quebra de
regime custou −5,5% BTC; idade do ciclo e profundidade nunca são motivos de venda.

## Aporte dinâmico por F&G (opcional, default OFF)
`dynamicDcaSuggestion()` (strategy.ts): mult = clamp(1,5 − F&G/100; 0,5–1,5). Reforço no medo saca da
reserva de oportunidade (capado ao saldo); redução na ganância direciona a sobra à reserva. Estudo
completo no RELATORIO_FINAL.md §8b: **nenhuma escala dinâmica superou o aporte fixo** (0/8, todas as
janelas) — o recurso é comportamental (anti-FOMO) com custo ≈ 0,1%/9 anos, e por isso nasce desligado.
Mecanismo: ganância extrema antecede +9,6% (180d) e medo profundo antecede −17,7% (180d) — mover
dinheiro de ganância para medo troca dias bons por ruins. A compra lucrativa de medo existe e é a rota
CAPITULAÇÃO (RSI≤25 & dd>50%), ativa na janela de acumulação mesmo em BEAR.

## Notificações
`planNotifications` (pura): 1 por janela (padrão 6 h), nunca repete chave, separa **alertas técnicos** de
**avisos informativos**, respeita desativação. Eventos novos: janela de acumulação, SELL PARCIAL sugerido,
alerta estrutural ativo, mudança de regime.

## Colheitadeira (aba Colheita)
Guia de oportunidade + simulador-sombra da estratégia de reversão à média em extremos de 1h
(escada 4 camadas 5x, realização EMA20/trailing, disjuntor 8,5%). Motor puro em `lib/colheita.ts`
(mesma spec canônica do executor `bot/colheitadeira.py`), estado sombra em IndexedDB
(`colheita:shadow:v3`), alertas locais reutilizando `deliver`/`requestPermission`. A aba nunca
executa ordens; especificação e arbitragens em `docs/COLHEITADEIRA.md`.
