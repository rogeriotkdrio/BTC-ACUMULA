# FASE 2 — DEBATE ENTRE AGENTES (posições independentes e divergências)

Cada posição abaixo é sustentada por evidência (código auditado, literatura de mercado ou dado histórico conhecido). Hipóteses marcadas **[H]** serão submetidas a backtest na FASE 3 — nada aqui é decisão final até passar nos testes.

---

## AGENTE 1 — Price Action / Estrutura de mercado

**Diagnóstico**: o motor atual confunde "esticado" com "topo". Nos ciclos reais do BTC, topos de ciclo (2013-11/12, 2017-12, 2021-04/11) compartilham **estrutura de exaustão**: aceleração parabólica seguida de perda de momentum (fundos de RSI mais baixos), quebra de fundos de curto prazo no diário, e derrocada da EMA20→EMA50 diária em dias/semanas. Correções saudáveis de bull mantêm **fundos ascendentes** e recuperam a EMA50 em ≤ 4–8 semanas.

**Proposições**: (1) sinal de topo exige quebra de estrutura (fundo diário rompido) + deterioração de momentum, não "estar alto"; (2) comprar em fundos que mantêm estrutura de alta (pullback ≥ −20% em bull com EMA200 ascendente) é estatisticamente a melhor janela de acumulação **[H1]**.

**Contra-argumento esperado (Ag. 8)**: quebra de estrutura chega tarde (−25% do topo). Resposta: por isso o SELL PARCIAL precisa de gatilhos *anteriores* (divergência + exaustão), e o SELL TOPO estrutural é a **confirmação**, não a antecipação. Testar antecedência **[H2]**.

## AGENTE 2 — Indicadores / Quantitativo

**Diagnóstico**: lista atual é redundante em excesso: RSI, Stochastic, MACD e ROC medem **o mesmo momentum** com janelas diferentes; Bollinger %B e distância da EMA50 medem **a mesma extensão**. Redundância triplica peso implícito do mesmo fator e fabrica "confluência" espúria. Os grupos ortogonais reais são: **momentum, tendência/regime, extensão/valoração, exaustão (divergência), e tempo de ciclo**.

**Proposições**: escolher 1–2 medições por grupo e eliminar o resto **[H3]**; testar RSI semanal + drawdown do ATH + distância da EMA200 diária como núcleo; divergência RSI diária como gatilho de exaustão. ADX/ATR/OBV/Volume relativo: suspeito que não sobrevivam ao teste **[H3b]** — volume da Binance spot pré-2021 é fragmentado (não representa mercado agregado).

## AGENTE 3 — Sentimento (F&G)

**Diagnóstico**: o proxy atual é tautológico (deriva de preço). O índice **real** tem componentes não-preço (volatilidade, dominância, enquetes). Historicamente: medo extremo (<20) prolongado coincide com fundos de ciclo/bear-bottom (mar/2020, jun/2022, set/2024); ganância extrema (>75) sustentada por meses é **normal em bull avançado** — vender só por F&G alto teria nos tirado do mercado em 2020-11→2021-01 (ganância contínua, mercado dobrou).

**Proposições**: F&G entra como **modulador de tamanho de compra** (medo extremo → acelerar acumulação; ganância extrema → parar compras agressivas e armar alerta), **nunca como gatilho de venda** **[H4]**. Testar também "dias consecutivos em ganância extrema" como contexto de risco, não sinal.

## AGENTE 4 — Ciclos / História

**Diagnóstico**: o BTC tem estrutura cíclica dominada pelo halving (2012-11, 2016-07, 2020-05, 2024-04): topos ~12–18 meses pós-halving (2013-11: +12m; 2017-12: +17m; 2021-04/11: +12/+18m), fundos de bear ~12 meses antes do halving seguinte. Correções de −30% são **rotina em bull** (2017: 6 correções ≥30%; 2020-21: −31% em set/2020). Mudança estrutural: ciclos post-ETF/2024 parecem mais suaves (menor profundidade de bear), mas o padrão "aceleração parabólica → divergência → quebra" se repete.

**Proposições**: regime **deve** dominar a decisão de vender (nunca vender posição núcleo em BULL intacto); realização só com exaustão + parabólica + idade de ciclo avançada **[H5]**; pitch do "PI-cycle top" e "drawdown + ROC semanal" como candidatos a detector de topo **[H6]**.

## AGENTE 5 — Backtesting / Estatística

**Diagnóstico**: até hoje **não existiu backtest** — só cenários sintéticos desenhados para passar. Isso é pior que ausência: cria falsa confiança. Exigências que impostarei: dados reais 2013→2026 (duas fontes cruzadas), sinais só com candle fechado, taxas de 0,10% por perna + slippage 0,05%, separação desenvolvimento/validação (ex.: ajuste em 2013–2021, validação cega em 2022–2026), janelas 7/15/30/60/90/180d pós-sinal, MFE/MAE por sinal, métrica-chave = **BTC acumulado + retorno em R$ ajustado ao risco**, comparando sempre com DCA ingênuo e Buy & Hold.

**Aviso anti-overfit**: qualquer parâmetro com picos isolados no histórico será rejeitado; preferência por zonas amplas (ex.: "RSI diário < 35") em vez de limiares de centavo.

## AGENTE 6 — Gestão de portfólio

**Diagnóstico**: a pergunta "carteira principal + parcela tática" **deve ser testada, não presumida** **[H7]**. Minha hipótese de partida: DCA mensal fixo + reserva de oportunidade dirigida por zona de risco (medo/drawdown) supera DCA puro em BTC acumulado; vendas parciais só em "ganância + idade de ciclo avançada" e com regra de reentrada, para não destruir exposição. Orçamento R$ 3.000/mês configurável. Sem alavancagem, spot only.

## AGENTE 7 — Arquitetura

**Diagnóstico**: fundação boa (pura, testável, offline-first, sem chaves). Problemas: motor não testável contra dados reais; sem módulo de backtest; F&G proxy; eventos curtos; alocação estática; 2 testes quebrados; `blockInBuyCycle` perigoso. Proposta: manter a arquitetura e **trocar o núcleo de decisão** por `strategy/` (regime + zonas + níveis) + `backtest/` no repo (Node, reusa as funções TS) + F&G real com cache. Simplicidade da UI mantida.

## AGENTE 8 — Auditor / Advogado do diabo

**Contra-ataques**: (1) "Guards" empilhados = overfitting de engenharia — testem a versão sem guards, só com score bem definido **[H8]**; (2) cuidado com dados pré-2017: mercado fragmentado, volume spot da Binance não existe antes de 08/2017 — preços pré-2017 (Bitstamp) servem para regime/drawdown, não para volume; (3) "PI-cycle" e multiplicadores populares são parâmetros com 3 observações — só aceitar como *contexto*, nunca gatilho; (4) exigir que qualquer melhoria vs Buy & Hold sobreviva com **taxas** e sem olhar a validação; (5) proibir que o SELL TOPO dependa de divergência *confirmada* (pivô+5) — chega tarde demais em colapso rápido (2021-05 caiu 35% em 7 dias) **[H9]**; (6) as 2 falhas de teste provam que o motor atual nem reproduz o comportamento prometido — a base de "preservar" é o código, não a estratégia.

---

## Hipóteses registradas para a FASE 3

- **[H1]** Comprar pullbacks profundos em BULL (regime intacto) rende mais BTC que DCA fixo.
- **[H2]** SELL PARCIAL (exaustão) antecede o topo em ≥ 2 semanas na maioria dos ciclos; SELL TOPO estrutural confirma com dano limitado (≤ 25% do topo).
- **[H3]** Grupos ortogonais (momentum/tendência/extensão/exaustão/ciclo) bastam; indicadores redundantes não agregam.
- **[H4]** F&G real melhora *timing de compra* (medo) mas piora se usado como gatilho de venda.
- **[H5]** Política "núcleo inviolável em BULL + realização apenas com exaustão avançada" supera (retorno ajustado) qualquer regra de sobrecompra.
- **[H6]** Detectores de topo de ciclo (parabólica + idade + divergência semanal) têm antecedência útil sem vender cedo em bull jovem.
- **[H7]** Reserva de oportunidade dirigida por zonas supera 50/50 fixo e supera 100% DCA imediato em BTC acumulado.
- **[H8]** Guards empilhados do v3.3 são substituíveis por limiares bem calibrados com menos código e melhores métricas.
- **[H9]** SELL TOPO precisa de lógica de colapso rápido (quebra de estrutura sem exigir divergência confirmada) para 2021-05-type events.

**Decisão do comitê**: construir o dataset real (2013→2026 + F&G 2018→2026) e submeter TODAS as hipóteses a backtest walk-forward antes de tocar no app.
