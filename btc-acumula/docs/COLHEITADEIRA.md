# COLHEITADEIRA v3 — especificação arbitrária (canônica)

Estratégia de **reversão à média bidirecional** em extremos de 1h no BTC/USDT perpétuo:
comprar capitulação (RSI≤18 + fechamento fora da banda inferior 2,6σ), vender euforia (RSI≥82 +
banda superior), escalar 4 camadas ponderadas contra o movimento e realizar no retorno à média
(EMA20 de 1h) com trailing para overshoot. Executor = bot local (`bot/colheitadeira.py`, ccxt +
testnet); guia/simulador = aba **Colheita** do app (`/colheita`), que roda o mesmo motor em
TypeScript sobre candles reais e mantém um **ciclo-sombra** persistido (IndexedDB).

Este documento registra as **lacunas arbitrárias** — cada decisão, o porquê e o que descarta.

## Parâmetros canônicos

| Bloco | Valor |
|---|---|
| Universo | BTC/USDT perpétuo, candle 1h **fechado**, margem ISOLADA 5× |
| Ciclo | 200 USDT de margem (1.000 nocional máx), tamanho fixo (sem auto-sweep) |
| Gatilho long | RSI14(1h) ≤ 18 **E** fechamento < BB inferior (20, 2.6σ) |
| Gatilho short | RSI14(1h) ≥ 82 **E** fechamento > BB superior (20, 2.6σ) |
| Escada | C1 mercado 10% @ 0% · C2 limite 17,5% @ ±1,5% · C3 27,5% @ ±3,5% · C4 45% @ ±6% |
| Médio se encher | ≈ **−3,97%** vs gatilho (média harmônica ponderada por margem) |
| Realização | **Take-all no toque da EMA20(1h)** se PnL ≥ custos (preço ≥ médio×1,0005); senão trailing: ativa +1,2% sobre o médio, callback **0,8%** do pico; ao ativar, camadas pendentes são canceladas |
| Disjuntor | `STOP_MARKET closePosition` na corretora a **±8,5%** da camada 1 (perda ≈ −23,8% da margem do ciclo com escada cheia) |
| Time stop | 72h encerra o ciclo (funding não dorme) |
| Reentrada | Histerese: lado só rearma quando RSI volta a 40/60; cooldown 6h após disjuntor; guarda diária −8% da banca (bot) |
| Cascata | |retorno 24h| > 12% bloqueia NOVOS ciclos (espera estabilização — doutrina EXP-17 do app) |
| Banca recomendada | ≥ 400 USDT (2× ciclo); ciclo fixo + sem sweep = risco relativo cai conforme o lucro acumula |

## Arbitragens (lacuna → decisão)

1. **Callback do trailing (0,35% × 0,8% × EMA20).** 0,35% é menor que o ruído de 1 candle de 1h
   (amplitude média > 0,5%) → sai no primeiro tremor após ativar. Decisão: **EMA20 como alvo
   primário** (é a "região interessante" do desenho original — reversão à média mensurável) e
   trailing 0,8% só para overshoot quando o preço passa da média sem parar. Ativação permanece
   +1,2% sobre o médio (spec).
2. **Reentrada após ciclo.** Sem regra, RSI≤18 persiste horas num crash e o bot encadeia
   disjuntores (−23,8% cada). Decisão: histerese de rearm (40/60) + cooldown 6h pós-disjuntor +
   guarda diária −8%. Com gatilho ULTRA (18/82) a histerese é praticamente gratuita.
3. **Filtro de regime EMA200(1d).** Versão anterior bloqueava shorts acima da média diária — mas
   os melhores fades de short são justamente euforias de topo em bull. Decisão: filtro **OFF por
   padrão**; substituído pela **guarda de cascata** (|24h| > 12% pausa), que ataca o risco real
   (colapsos tipo LUNA/FTX, onde RSI fica cravado no extremo) sem abrir mão dos topos.
4. **"Lucro líquido +1,2%".** Arbitrado como variação de **preço** sobre o médio (bruta); os custos
   (0,10% do nocional ida+volta ≈ 0,02% de preço) ficam na conta do PnL, não da ativação.
5. **Capital por ciclo × banca.** Spec fixa 200 USDT por ciclo — mantido (risco por disjuntor é
   constante em USDT ≈ 47,60 e cai em % da banca conforme o lucro acumula; recomendação: banca
   inicial ≥ 400 USDT). A recomendação anterior de "ciclo ≤ 50% da banca" vale como mínimo de banca,
   não como redimensionamento automático.
6. **Bug estrutural do disjuntor herdado do script original.** `reduceOnly` com amount total é
   rejeitado enquanto só a C1 executou → o stop não existia no estado mais comum. Corrigido com
   `closePosition=True` (adapta-se a qualquer tamanho).
7. **Camada 1 a mercado em capitulação.** Slippage maior no candle de pânico é o preço da certeza
   de preenchimento; alternativas (IOC/limite) criam risco de ciclo sem base — mantido mercado.
8. **Funding.** Em extremos, funding tende a FAVOR do fade (short em euforia recebe; long em
   capitulação recebe). Não é simulado; o time stop de 72h limita o caso adverso.

## A métrica-mestra

**Colheitas : Disjuntores > 4:1** para o sistema viver (1 disjuntor ≈ 47,60 USDT ≈ 4 colheitas
típicas). A aba exibe essa razão continuamente no simulador-sombra.

## Diferenças conhecidas (aba × bot) — aceitas e documentadas

- RSI/EMA: app usa sementes TradingView (SMA-seeded); bot usa `pandas_ta` (Wilder ewm) — convergem
  em < 0,1 pt com ~300 candles.
- BB: app usa stdev **populacional** (Pine); `pandas_ta.bbands` usa amostral — diferença ~2,6% na
  largura da banda, irrelevante com o gate duplo (RSI E banda).
- Fills simulados sem partial-fill, sem funding, sem slippage; resolução = refresh do app (≥15s)
  vs 15s do bot; disjuntor do bot é server-side tick a tick, da sombra é intrabar por candle.

## Rodar o bot local

```bash
pip install ccxt pandas pandas-ta
export BINANCE_KEY=... BINANCE_SECRET=...
python bot/colheitadeira.py        # TESTNET por padrão (sandbox Binance Futures)
```

Regras: nunca commitar chaves; validar ≥2 semanas na testnet; **backtest histórico antes de
capital real** (1–2 anos de 1h via ccxt — mesma receita de download do SNIPER). Não é
recomendação financeira; estratégias alavancadas podem perder a margem inteira do ciclo.

## Cartão "FAÇA ISSO" (aba Colheita)

A aba monta a operação **pronta para execução manual** na Binance Futures, com todas as
especificações: 6 passos numerados (C1 mercado · C2–C4 limite maker · disjuntor · alvo EMA20),
quantidade em BTC já ajustada ao stepSize 0,001 (arredondamento para baixo), preços com 1 decimal,
margem por passo e o texto completo via **Copiar plano**. Três estados:

- **Armado (sem ciclo):** plano projetado do preço atual para o lado escolhido — "execute QUANDO o
  alerta GATILHO disparar"; no gatilho a base vira a abertura do candle seguinte.
- **Ciclo vivo:** a **próxima ação do operador** em destaque (diretiva do motor, na ordem do bot:
  deixar limite pendente → alvo EMA20 → trailing do pico) + **checklist riscável** persistido
  (IndexedDB, um por ciclo; passo 1 é automático).
- **Encerramento:** se a sombra fechou nos últimos 2h, lembra de fechar residual manual a mercado
  (reduceOnly).

Selo de validade em todos os estados: "calculado com preço X às HH:MM · reavalie se andar >0,5%".
Motor: `buildManualPlan`/`planToText`/`nextDirective` em `lib/colheita.ts` (testes dedicados).

## Modo AUDITOR — ordens programadas (padrão da aba)

O usuário descartou o bot como executor: o app é o **auditor** da estratégia. Fluxo:

1. **Armar** — no gatilho (RSI 18/82 + banda 2,6σ no 1h fechado), o pacote abre no cartão
   **FAÇA ISSO** com os 6 pontos: C1–C4 limites, disjuntor STOP-MARKET e alvo EMA20, com preço e
   quantidade exatos.
2. **Posicionar UMA VEZ** — o operador coloca as ordens na Binance Futures e confirma com
   "Ordens posicionadas ✓" (`placeDossier`). No modo auditor a C1 vira **LIMITE na base** (não
   mercado): tudo descansa na corretora; se o preço não voltar à base, o pacote não inicia (filtro).
3. **Auditar** — o painel mostra cada ordem com estado ao vivo (PENDENTE/EXECUTADA/CANCELADA,
   preenchimento detectado pelo preço real tocando o nível), médio, PnL flutuante, distância do
   disjuntor e a **diretiva do momento** ("Aguardando a C3 executar — faltam X%", "FECHE TUDO no
   toque da EMA20", "FECHE TUDO no recuo de 0,8% do pico"). O preço real de cada limite é ajustável
   (`editLayerPrice` — margem constante, qty recalculada, marcado com *).
4. **Fechar** — saída a mercado manual na instrução; disjuntor e time stop protegem
   server-side/por tempo. Cada ciclo encerrado entra no histórico com PnL auditado.

Motor: `placeDossier`/`editLayerPrice`/`auditState` + `nextDirective(placed)` em `lib/colheita.ts`.
O bot `bot/colheitadeira.py` permanece no repositório como alternativa de automação (testnet).
