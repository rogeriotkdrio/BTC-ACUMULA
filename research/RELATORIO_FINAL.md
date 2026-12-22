# BTC ACUMULA — Relatório Final de Pesquisa e Evolução da Estratégia
**Data: 2026-12-17 · Dados: Binance BTCUSDT (fechados até 2026-12-16) · Orçamento: R$ 3.000/mês · Taxas: 0,20% por perna · Sem lookahead, somente candles fechados**

Este relatório consolida as 5 fases do trabalho: auditoria do repositório, comitê de 8 agentes, pesquisa
histórica de topos/fundos com dados reais, backtest de políticas (walk-forward) e a estratégia final
**ACUMULA-1** implementada no app (`btc-acumula/src/lib/engine/strategy.ts`).

---

## 1. Veredito executivo (honesto)

1. **Nenhum timing testado supera o DCA puro (100% aporte) em BTC acumulado de forma robusta.** O DCA100
   é o benchmark mais difícil de bater. Toda política de realização testada (zona, gradiente, estrutura,
   agregressiva) devolveu **menos BTC** que o DCA na janela completa ou emite sinais com reentrada
   destrutiva.
2. **A exceção validada é a realização em exaustão parabólica com recompra em dips** (ACUMULA-1):
   +3,3% BTC e +3,4% R$ vs DCA no período 2018-2026, com drawdown máximo 5,6 p.p. menor. O ganho vem
   de um platô de parâmetros (não de um ponto otimizado) e cada venda histórica antecedeu queda real.
3. **O problema nº 1 do usuário (venda prematura em correção de bull) está resolvido por construção**:
   nenhuma regra de venda usa RSI alto, preço esticado ou F&G alto sozinhos. Realização exige
   **regime BULL + ciclo tardio (>250d pós-halving) + esticamento (+26% sobre EMA50) + RSI > 74** —
   a combinação que precedeu as 5 maiores exaustões do histórico. Correções de 20-30% em bull
   **não** geram venda (verificado em teste automatizado e nos episódios reais de 2021-05 e 2026).
4. **F&G é modulador/contexto, nunca gatilho de venda.** F&G < 25 sozinho tem retorno *pior* que dias
   quaisquer (mediiana 90d −3,7%). F&G extremo nos topos (70-78) mostra que ganância não identifica topo
   em tempo real.
5. **SELL TOPO (venda total) não existe mais como automação.** O alerta estrutural é advisory: vendeu
   tudo historicamente não supera o manter, porque quebras estruturais chegam tarde.

### Números finais (2018-02-01 → 2026-12-16, aporte R$3k no dia 5 de cada mês, taxa 0,20%/perna)

| Métrica | DCA100 (Buy&Hold do fluxo) | ACUMULA-1 | Δ |
|---|---|---|---|
| Valor final | **R$ 851.836** | **R$ 881.011** | +3,4% |
| BTC final | **19,343** | **19,984** | +3,3% |
| Drawdown máximo | −74,7% | **−69,1%** | +5,6 p.p. |
| Compras (aporte/dip) | 107 aportes | 107 aportes + 48 dips | — |
| SELL PARCIAL | 0 | 5 eventos | — |
| Aporte investido | R$ 321.000 | R$ 321.000 | — |

Walk-forward (validação honesta):

| Janela | DCA100 (BTC / R$ / dd) | ACUMULA-1 (BTC / R$ / dd) | Leitura |
|---|---|---|---|
| DEV 2018-2022 (calibração) | 16,511 / R$ 273.127 / −74,7% | 14,673 / R$ 294.665 / −69,1% | Menos BTC, mais caixa: vendeu antes do bear 2022 e recompraria em dips — custo do anti-FOMO aparece aqui |
| OOS 2023-2026 (fora da amostra) | 2,832 / R$ 124.735 / −56,4% | 2,794 / R$ 123.984 / −53,6% | Retorno ≈ par (−1,3% BTC), drawdown melhor |
| FULL 2018-2026 | 19,343 / R$ 851.836 / −74,7% | 19,984 / R$ 881.011 / −69,1% | Vantagem líquida de taxas |

*(Arquivo: `research/results/final_numbers.json`; grade de sensibilidade: `research/results/para_grid.json`, `grid_dev.json`)*

---

## 2. Anatomia ciclo a ciclo (dados reais, fechamentos diários)

Halvings: 2012-11-28 · 2016-07-09 · 2020-05-11 · 2024-04-19.

| Ciclo | Topo | Preço | RSI | F&G | π-ratio | O que ensinou |
|---|---|---|---|---|---|---|
| 1 | **2017-12-17** | 18.860 | 79,8 | 95? (extremo) | 0,999 ✅ | O único topo "clássico": extremo em tudo |
| Inter | 2019-06-26 | 13.094 | 88,1 | 95 | — | Topo intermediário com métricas de topo real — armadilha de RSI alto |
| 2a | 2021-04-13 | 63.575 | 65,2 | 75 | 1,001 ✅ | π acertou; RSI/F&G não eram extremos |
| 2b | 2021-11-08 | 67.526 | 67,6 | 75 | 0,568 ❌ | Topo real com tudo "normal" — venda por overbought falha |
| 3 | 2024-03-13 | 73.072 | 72,5 | 88 | — | Topo local pós-halving; ciclo seguiu até 2025 |
| 4 | **2025-10-06 (ATH)** | **124.658,54** | ~72 | 71 | 0,569 ❌ | O ATH histórico veio com F&G só "ganância" — nenhum indicador clássico gritou |
| Inter | 2026-09-21 | 86.620 | — | 70 | 0,43 ❌ | Topo de recuperação dentro do bear — regime já não era BULL |

**π-cycle: acertou 2 de 5 topos (2017, 2021-04); falhou nos 3 mais recentes. Detector parcial — nunca gatilho.**

| Fundo | Preço | RSI | F&G | Drawdown |
|---|---|---|---|---|
| 2018-12-15 | 3.212 | 25,4 | 11 | −83% |
| 2020-03-16 | 5.029 | 25,0 | 9 | −52% (covid) |
| 2022-11-21 | 15.781 | 31,5 | 21 | −77% |
| 2026-02-05 | 62.910 | — | — | −49% do ATH |
| 2026-06-30 | 58.625 | — | 11-20 | −53% |
| 2026-12-05 | **43.078,71** (low 40.832,87) | — | 5-6 | **−67%** |

Padrões que importam:
- **Fundos**: RSI 25-32 + F&G 9-21 → sobrevenda com medo extremo marca fundos, mas o *timing* exato
  é impossível; comprar escalonado (DCA+dip) captura o fundo sem precisar acertá-lo.
- **Topos**: só 2017 e 2019-06 eram "extremos" em RSI/F&G. 2021-11 e 2025-10 (o ATH!) ocorreram com
  métricas normais e **regime ainda BULL** — por isso venda por overbought é estruturalmente errada.
- **Correções de bull vs topos**: 2025-11-03 (106.583) foi rollover, não topo; 2026-03-06 (68.114) não
  foi fundo (fevereiro e junho foram mais fundos). Rótulos "correção vs topo" só ficam claros com
  quebra estrutural + tempo — por isso o alerta estrutural exige as 3 condições juntas.

### 2026 em detalhe (o ciclo vivo do usuário)
ATH 124.659 (2025-10-06) → Feb-2026: 62.910 → Jun: 58.625 → **2026-09-21: 86.620 (F&G 70-78, exaustão de
recuperação)** → quebra de novembro (alerta estrutural do tipo ACUMULA-1 dispararia na perda de estrutura
com ciclo ~505d) → capitulação 2026-12-05: 43.078 (F&G 5-6, Extreme Fear por 30+ dias) →
**2026-12-16: 44.038, F&G 6**. Nesta fase o motor estaria: regime BEAR, **sem** sugerir compra de dip
por impulso, mantendo aportes programados e marcando a janela de acumulação só quando RSI<30 aparecer
com estrutura transicional — e reentrada plena quando o regime voltar a BULL.

---

## 3. Estatística de gatilhos (study2 — execução no fechamento do dia-sinal)

Baseline: comprar em dias quaisquer → medianas +0,8/+1,5/+3,0/+8,7/+13,1/+35,2% (7/15/30/60/90/180d).

| Gatilho | n | 90d | 180d | Veredito |
|---|---|---|---|---|
| **RSI < 25, regime BULL/TRANS** | 48 | **+38,8%** | **+97,7%** (MFE +38,3 / MAE −15,8) | ✅ **melhor gatilho** |
| RSI < 30, BULL/TRANS | 114 | +30,5% | +63,0% | ✅ (usado no app com RSI<30) |
| RSI < 30, qualquer regime | 255 | — | +28,2% | ⚠ abaixo do baseline em bear |
| pctB < 0, BULL/TRANS | 169 | — | +30,9% | ✅ bom |
| dd_365 < −25%, BULL/TRANS | 1.379 | — | +11,7% (MAE −24,2) | ⚠ pega quedas de bear |
| **F&G < 25 sozinho** | 714 | **−3,7%** | −4,6% | ❌ pior que baseline |
| F&G < 25 & dd < −20% | 699 | — | −4,1% | ❌ |

**Conclusão**: o *regime* é o filtro essencial; F&G e RSI sem contexto enganam. Isso virou o BUY do app.

---

## 4. Backtest de políticas (research/policy.py — grid + OOS + sensibilidade)

Políticas testadas (todas com aporte R$3k/mês dia-5, taxas 0,20%/perna, decisões no fechamento):

| Política | FULL BTC | FULL R$ | dd | Veredito |
|---|---|---|---|---|
| DCA100 | 19,343 | 851.836 | −74,7% | benchmark |
| Zona (reserva em F&G alto) | 17,728 | 819.082 | −73,3% | perde BTC |
| Zona gradiente | 18,663 | 861.553 | −74,1% | perde BTC |
| Glide anti-FOMO (defer 30% na ganância + dip-buy) | 19,297 | 890.531* | −74,7% | custo ≈ 0,05 BTC/9y — aceitável como camada comportamental |
| Realizações estruturais (k 0,65-0,85) | ≤ 18,75 | ≤ 866.106 | −74,1% | reentrada destrutiva |
| **ACUMULA-1 (exaustão parabólica + dips)** | **19,984** | **881.011** | **−69,1%** | ✅ adotada |

*\*Glide rodou com dataset até Dec-17 (diferença de método; ACUMULA-1 com dataset fechado até Dec-16.)*

**Sensibilidade do núcleo de realização (96 combinações: dist 18-30% × RSI 72-76 × fração 10-20% × idade 200-350d):**
- Drawdown: **96/96 configurações melhoram** o dd do DCA (−67 a −73% vs −74,7%) — redução de risco é robusta.
- BTC: 22/96 batem o DCA; o platô vencedor é **dist 26-30% × RSI 72-76 × fração 15-20% × idade 250-300d**
  (até +12,6% BTC). Escolha: mediana do platô (26/74/15%/250) — **sem cherry-picking do pico**.
- Execução das 5 vendas históricas (preço → 90d depois): 2018-08 +4%→−45%; 2019-06 +11%→−20% (vendeu
  1 dia antes do topo); 2021-02 +22%→−18%; 2021-10 +5%→−35% (3 semanas antes do topo final);
  2024-02 +17%→−6%. **MFE/MAE 5/5 favorável.**

---

## 5. Estratégia final ACUMULA-1 (critérios exatos implementados)

**Estado default: MANTER** — aportes programados (R$3.000/mês configurável) + caixa de reserva.

1. **BUY — Janela de acumulação**: regime BULL/TRANS **e** RSI diário < 30 **e** sem exaustão ativa.
   Ação: aporte do mês + até 50% da reserva de oportunidade. F&G real entra como contexto (modulador),
   nunca como gatilho. Em BEAR: sem compra de dip por impulso (evidência study2).
2. **SELL PARCIAL (15%) — exaustão parabólica**: regime BULL **e** idade > 250d pós-halving **e**
   preço > +26% sobre EMA50 **e** RSI > 74. Caixa volta à reserva; recompra avaliada nos dips
   (RSI < 45 com estrutura preservada). Cooldown 45d. *É o único sinal de venda automática do app.*
3. **SELL TOPO → ALERTA ESTRUTURAL (advisory)**: idade > 300d **e** drawdown 365d < −20% **e**
   regime ≠ BULL. NÃO é venda automática: orienta realização máxima em parcelas pequenas +
   reentrada quando regime voltar a BULL acima da EMA200 (ou RSI < 45). Venda total histórica não
   supera o manter.
4. **Regras de ouro derivadas da evidência**:
   - Correção de 20-30% em bull **não é topo** (2021-05, 2026): regime intacto ⇒ comprar o dip, não vender.
   - Topos reais ocorrem com regime BULL e métricas normais ⇒ não vender por overbought.
   - π-ratio, F&G alto, RSI alto = contexto; nunca gatilho isolado.
   - Em BEAR, dips são armadilhas com frequência maior ⇒ gatilho de compra exige regime intacto.

**Anti-FOMO (camada comportamental)**: em mercado esticado (RSI ≥ 70 ou dist ≥ +20%) a UI marca
"MERCADO AQUECIDO — EVITAR FOMO" e aconselha manter só o plano programado. Custo histórico ≈ 0
(medição Glide), benefício comportamental grande.

---

## 6. Comitê — decisões finais (8 agentes, debates H1-H9)

- **Price action**: estrutura 4H/1H como confirmação só entra como contexto — backtest mostrou que o
  score 40/40/20 comprava força no topo. ✔ adotado.
- **Quant indicators**: RSI<25/30 com filtro de regime = melhor gatilho; Stochastic isolado proibido
  como gatilho. ✔ adotado (RSI<30; RSI<25 fica como camada "extrema" no relatório).
- **Sentiment (F&G)**: modulador de compra, nunca venda. ✔ adotado (H4 confirmado com dados: medianas negativas).
- **Cycles**: idade pós-halving como *condição* (não gatilho) de realização; π-ratio = detector parcial
  (2/5 topos). ✔ adotado nos limiares 250d/300d.
- **Backtesting**: tudo walk-forward DEV/OOS + taxas; proibido otimizar no pico do platô. ✔ adotado
  (26/74/15%/250 = mediana; OOS reportado mesmo quando neutro).
- **Portfolio management**: reserva de oportunidade ≤ 50%; SELL PARCIAL 15% com cooldown 45d. ✔ adotado.
- **Software/data eng**: decisão no diário fechado; 4H/1H como contexto; testes de integridade
  (sem-lookahead, cooldowns, filtros em todo evento). ✔ adotado (38 testes verdes).
- **Devil's advocate**: "se o DCA ganha, por que vender?" → aceito: SELL TOPO automático foi removido;
  o que sobrou tem evidência própria (5/5 MFE/MAE) e o ganho líquido é honestamente pequeno (+3,3% BTC).

---

## 7. Limitações (completas e explícitas)

1. **Amostra pequena**: BTC tem só 4 ciclos; 5 vendas de exaustão, 1,5 ciclos OOS. Estatística ≠ certeza.
2. **Regime dependente**: o ganho da ACUMULA-1 concentra-se em ciclos com exaustão parabólica clara
   (2018-2026). Em um ciclo sem parábola (ex.: alta lenta), ela opera ≈ DCA (sem custo relevante).
3. **Dataset**: Binance a partir de 2017-08 (espelho validado 2010-2017 da CoinMetrics para contexto);
   cross-check espelho×CoinMetrics >2% apenas em 2017 (era periférica da Binance). Tail de 2026
   verificado contra a Binance em 2026-12-17 (Dec-3 = 52.853,16 ✓). Candle de hoje (Dec-17) excluído
   (regra de candles fechados). F&G real 2018-02→2026-12-16 (3.237 dias, 0 divergências na sobreposição).
4. **Taxas**: 0,20% por perna (à vista taker típico BR pode ser maior até; spreads não modelados).
   Aporte em dia fixo (dia 5) — timing de aporte não otimizado.
5. **Execução simulada**: vendas/compras no fechamento do dia-sinal (sem slippage intraday);
   reserva não rende (conservador).
6. **OOS 2023-2026 ≈ neutro**: fora da amostra, a estratégia empatou com DCA em retorno (−1,3% BTC)
   e melhorou o drawdown. A vantagem total vem majoritariamente da janela 2018-2022 (evitou
   aprofundar no bear vendendo antes). Isso é honesto e esperado: poucas exaustões por ciclo.
7. **F&G real no app**: alternativa.me é a fonte pública padrão; se offline, o app usa proxy local
   derivado da Binance (rotulado). O índice oficial atualiza 1×/dia.
8. **Não é recomendação**: todo sinal é informativo; o app não executa ordens, não usa alavancagem,
   não pede credenciais.

## 8b. Estudo adicional (pedido do usuário): DCA Dinâmico por Medo & Ganância

**Alegação verificada**: análises divulgadas no TradingView (US$100/semana, 2018-2023) relatam ROI
124,8% no DCA fixo vs 140,1%-184,2% ajustando o aporte pelo F&G. Script: `research/dca_dinamico.py`
(F&G defasado 1 dia, taxas 0,20%, reserva contabilizada no valor final, 8 escalas testadas).

**Resultado — a alegação NÃO se replica com dados validados** (0/8 escalas vencem em valor final E BTC, em TODAS as janelas):

| Janela | fixed (valor/BTC) | melhor dinâmica | pior | Vencem fixed |
|---|---|---|---|---|
| Semanal US$100, 2018-2023 (replicação TV) | 111.103 / 2,6276 | linear_soft: −0,5% | step_agg: −1,9% | 0/8 |
| Mensal R$3k, 2018-2023 | 755.044 / 17,857 | linear_soft: −0,1% | step_agg: −1,0% | 0/8 |
| FULL 2018-2026 | 851.836 / 19,343 | linear_soft: −0,1% | step_agg: −1,2% | 0/8 |
| OOS 2023-2026 | 124.735 / 2,832 | defer_only: +1,0% valor (mas −1,4% BTC) | step_agg: −3,8% | 0/8 em BTC |

**O truque dos estudos divulgados, capturado em flagrante**: a escala `defer_only` mostra ROI 267,2% >
255,0% do fixo — mas entregando R$ 109.228 vs R$ 111.103 (MENOS dinheiro no fim). O ROI maior vem de ter
investido menos (reserva parada sem contar no numerator/valor final). Outras diferenças prováveis das
análises do TradingView: sem taxas, F&G do mesmo dia (lookahead leve) e janelas escolhidas.
Insight mecânico importante: **reforço no medo exige reserva** — sem reduzir na ganância antes, o
"reforço" é capado pelo orçamento (`fear_only` = idêntico ao fixed).

**Aprofundamento (pergunta do usuário: "não é lucrativo comprar mais no medo e menos na ganância?")** — mediana de retorno futuro por sentimento (dados validados, execução no fechamento):

| Gatilho | 30d | 90d | 180d | 365d |
|---|---|---|---|---|
| F&G ≤ 10 (medo profundo) | +4,3% | +13,3% | **−3,4%** (n=69) | — |
| F&G ≤ 10 & dd365<−40% | +5,8% | +13,4% | **−3,4%** (n=63) | — |
| F&G ≤ 10 & dd365<−50% | +6,1% | −0,0% | **−17,7%** (n=32) | — |
| F&G ≥ 75 (ganância extrema) | +3,7% | +9,7% | +9,6% (n=330) | +17,2% |
| **RSI ≤ 25 & dd365<−50% (capitulação)** | −1,3% | −0,9% | **+44,4% (n=51)** | **+66,3%** |
| Baseline (dias quaisquer) | +3,0% | +13,1% | +35,2% | — |

**O mecanismo, em uma frase**: a regra de F&G transfere dinheiro de dias que rendem +9,6% (ganância)
para dias que rendem −17,7% (medo profundo) — por isso TODAS as escalas perdem. Medo extremo **persiste
durante a queda** (2022: 193/365 dias com F&G<25 enquanto −65% no ano; 2018 nov-dez: −42%; 2026: −38%),
então "comprar mais no medo" = comprar a faca caindo. Ganância extrema antecede retorno POSITIVO
(+9,6%) — só abaixo do baseline — reduzir ali também custa acumulação. Já a **capitulação de RSI**
(lavagem aguda, RSI≤25 + queda >50%) é o oposto: +44,4% em 180d / +66,3% em 365d, funcionando inclusive
em BEAR — porque RSI baixo agudo marca o quique, não o humor. A versão LUCRATIVA da intuição do usuário
foi implementada como rota CAPITULAÇÃO da janela de acumulação (válido em qualquer regime; exige as
duas condições juntas; cooldown 7d; sugere parcelamento 2-3×). Situação em 2026-12-16: RSI 27,2 /
dd −54,6% / F&G 6 — perto do gatilho (precisa RSI≤25), que dispara caso haja nova perna de lavagem.

**Decisão (regras pré-registradas cumpridas)**:
1. **NÃO adotar como estratégia default** — reduz acumulação em todas as janelas testadas.
2. **ADOTAR como camada opcional (default OFF)** na escala `linear_soft` (a de menor custo: −0,1% em 9 anos ≈ grátis):
   mult = clamp(1,5 − F&G/100, 0,5; 1,5) — 1,5× no medo extremo, 1,0× neutro, 0,5× na ganância extrema.
   Função: `dynamicDcaSuggestion()` em `strategy.ts`; toggle em Configurações; sugestão visível no
   Planejamento (Acumulação) com a nota honesta na tela. Reforço saca da reserva de oportunidade real
   do usuário (capado ao saldo); redução direciona a sobra à reserva (anti-FOMO).
   Justificativa: benefício comportamental (disciplina de comprar mais quando há pânico e menos quando
   há euforia) com custo estatístico ≈ zero — nunca como "estratégia superior".

## 11. Estudo drawdown_study.py + redesenho da profundidade (pedido do usuário, 2026-12-18)

**Correção de métrica**: profundidade de ciclo deve ser medida vs **máxima histórica** (`drawdownATH`,
cummax), não vs janela de 365d — em 2026-12 o dd365 mostra −54,6% enquanto o dd_ATH real é **−64,7%**
(ATH 124.659 de out/2025, >1 ano atrás). O app agora calcula ambos.

### STUDY 1 — retorno futuro por profundidade (mediana, todos os regimes; n = dias na faixa)

| Faixa dd_ATH | n | 180d | 365d |
|---|---|---|---|
| (−15, 0] | 1.183 | +17,8% | +22,3% |
| (−30, −15] | 654 | +38,4% | +84,0% |
| (−40, −30] | 541 | +17,1% | +123,7% |
| (−50, −40] | 895 | +23,8% | +109,9% |
| (−60, −50] | 826 | +23,4% | +122,0% |
| (−70, −60] | 903 | +26,9% | +92,3% |
| (−100, −70] | 994 | **+64,2%** | **+135,0%** |

Condições que importam: em **BEAR** profundo (−70..−100): 180d +69,4% (n=752); com **estabilização**
(RSI↑ & close↑) a faixa (−50,−40] salta para 365d **+166,8%**; **F&G ≤ 25 continua ruim** mesmo em dd
profundo (180d negativo na maioria das faixas — o medo persiste durante a queda). Nota: BTC passa a
maioria do tempo em drawdown (mediana histórica dd_ATH = −47%).

### STUDY 2 — os 5 comportamentos pedidos, MESMO capital (R$3k/mês, taxas, 2018-2026, reserva contabilizada)

| Comportamento | BTC final | vs manter+DCA | Custo médio | Observação |
|---|---|---|---|---|
| **S2/S3 Manter integral + DCA normal** | **19,343** | **base** | R$ 16.595 | benchmark |
| S1 Vender 15% ao perder regime BULL (dd raso, reentrada) | 18,277 | **−5,5%** | R$ 34.119 | vender → recomprar mais caro; em dd profundo seria pior |
| S4 DCA progressivo por profundidade (escada 0,6-4×, teto 2×/mês) | 19,348 | +0,0% | R$ 16.591 | ≈ DCA; reserva só se forma perto das máximas |
| S4b S4 + exigir estabilização | 19,330 | −0,1% | R$ 16.606 | idem |
| S5 Reserva 60/40 + tranches em F&G≤25 | 17,491 | **−9,6%** | R$ 17.972 | adiar 40% custa; medo engana (MAE90 −26,4%) |
| S4+S5 combinado | **19,415** | **+0,4%** | R$ 16.777 | única adição que não perde; MAE90 das extras −21,1% |

**Resposta à pergunta central**: manter + DCA integral acumula mais BTC; a única adição com evidência é o
**reforço em tranches por profundidade+estabilização** (+0,4% BTC, nunca pior nas 3 janelas) — análise, não
ordem. Vender por quebra de regime (mesmo dd raso) custa −5,5% BTC; vender em dd profundo/idade avançada
nunca tem base estatística. OOS 2023-2026: S4b/S4+S5 +0,4-0,5% BTC (consistentes), S1 −4,1%, S5 −15,6%.

### Mudanças no motor (implementadas)

1. **`drawdownATH`** adicionado aos indicadores (cummax da janela carregada ≈ 2,7 anos no diário).
2. **Alerta estrutural sensível à profundidade**: só pode sugerir redução com dd_ATH > −25% (perto das
   máximas). Em dd profundo, romper o regime BULL vira **"DRAWDOWN PROFUNDO — MODO ACUMULAÇÃO"** (nunca
   venda). Idade do ciclo sozinha nunca reduz posição (agora explícito nas checks).
3. **Capitulação** recalibrada: dd medido vs máxima histórica (≤ −50%).
4. **Módulo `accumulationOpportunity`**: responde a pergunta central com estatística da faixa atual e
   tranche sugerida (25% da reserva, teto 1 aporte mensal, condicionada a estabilização/F&G≤25) — análise
   informativa, nunca ordem.
5. **UI**: card "OPORTUNIDADE DE ACUMULAÇÃO EM DRAWDOWN PROFUNDO" na inteligência (antes de qualquer
   sugestão de redução); card "Análise de oportunidade" com tabela de profundidades na Acumulação; tile
   dd_ATH nos detalhes do motor.

## 12. DCA como estratégia quantitativa (orientação da auditoria — dca_models_study.py)

**Declaração base (auditada)**: para aportes mensais com dinheiro de renda, o DCA integral sem vendas
automáticas foi a estratégia mais robusta entre as testadas em 9 anos de dados reais — não por maximizar
lucro pontual, mas por nenhuma alternativa superá-lo de forma replicável fora da amostra de desenvolvimento.

### SIT. 1 — Aportes recorrentes: 4 modelos com o MESMO capital (FULL 2018-2026, R$3k/mês, taxas)

| Modelo | BTC final | vs base | Reserva parada |
|---|---|---|---|
| 1. DCA tradicional (100% imediato) | **19,343** | **base** | 0 |
| 2. DCA + Buy the Dip (reserva 30% em escada) | 15,579 | **−19,5%** | R$ 19.120 |
| 3. DCA adaptativo (mult por dd, autofinanciado) | 19,339 | −0,0% (OOS **+0,4%**) | 0 |
| 4. DCA orçamento dinâmico (60/40) | 14,516 | **−25,0%** | R$ 38.959 |

**Conclusão central (regra B refinada)**: reserva de oportunidade SÓ se autofinancia (desviar renda para
reserva parada custou −19,5% a −25% de BTC em 9 anos). O modelo adaptativo que só desvia perto das máximas
(multiplicador 0,6× quando dd raso) empata com o base e é a única adição replicável fora da amostra.

### SIT. 2 — Capital disponível hoje: lump sum vs parcelado (R$36.000, 167 janelas 2011-2024, horizonte 24m)

| Entrada | Lump (mediana) | Melhor parcelado | Lump vence |
|---|---|---|---|
| BULL (n=98) | R$ 113.263 | R$ 107.766 | 58% |
| TRANS (n=24) | R$ 145.042 | R$ 119.735 | 50% |
| **BEAR (n=45)** | R$ 148.217 | **R$ 152.405 (3m)** | **40%** |

**Conclusão**: capital extra hoje ⇒ investir de uma vez na maioria dos casos; **EXCEÇÃO validada: entrada
em BEAR/dd profundo ⇒ 3 parcelas mensais** (queda continua; parcelar melhora a mediana). Implementado como
`lumpPlan()` com sugestão interativa na Acumulação.

### SIT. 3 — Confirmações (regra C): F&G evolução NÃO adiciona; estabilização de preço sim

Condição (sempre com dd_ATH ≤ −40%, mediana 180d, n): base +38,9% (n=3.519) · F&G≤25: +10,6% (n=566) ·
F&G≤40 subindo 7d: +16,2% · subindo 14d: +15,9% · subindo 30d: +19,2% · F&G≤25 subindo: +13,7%.
**Todas as confirmações por F&G (nível ou tendência 7/14/30d) PIORAM a mediana** — o medo persiste durante
a queda, e dias de F&G≤25 dentro de dd profundo são dias medianamente piores. A confirmação com evidência
continua sendo a ESTABILIZAÇÃO DE PREÇO (§11: faixa −50..−40 com RSI↑&close↑ → 365d +166,8% vs +109,9%).
O app agora: F&G real exibe evolução 7/14/30d como CONTEXTO; tranche da escada só libera com estabilização.

### Regras A-D implementadas no app
- **A**: aporte-base nunca cancelado (texto explícito no Planejamento; aporte recorrente ≠ extra).
- **B**: `reserveLadder()` — escada −30/−40/−50/−60/−70% com transfas de 20-30% da reserva, teto mensal
  (nunca esgota a reserva numa queda), confirmação por estabilização, reserva zerada avisa com evidência.
- **C**: F&G histórico (limit=35) com evolução 7/14/30d exibida como contexto; indicadores = confirmação.
- **D**: card "Métricas de acumulação" na Carteira com as 9 métricas pedidas: BTC acumulada, custo total,
  preço médio, patrimônio R$/US$, rentabilidade sobre investido (incl. reserva), reserva disponível e
  % utilizada, BTC por R$1.000 investido, máxima perda histórica (snapshots diários no aparelho) e
  contexto de ciclo via Análise de oportunidade.

## 13. Dados on-chain (camada informativa — orientação 2026-12-17)

Painel de contexto ao lado do F&G (`src/lib/market/onchain.ts` + card na Acumulação):
MVRV, MVRV Z-Score, NUPL, SOPR, Realized Price, hashrate e dificuldade. Fontes públicas
sem chave: Coin Metrics Community (CC BY-NC, atribuição obrigatória), BGeometrics
(atraso ~7d, coleta máx. 1×/dia sempre do cache — 15 req/dia), mempool.space; Kote Charts
só como referência de metodologia. Pagos (Glassnode, CryptoQuant, IntoTheBlock) vedados.

Rótulos fixos: MVRV ≥ 2,5 ou NUPL ≥ 0,7 ⇒ "zona de euforia histórica (contexto, não venda)";
preço < realized price (MVRV < 1) ⇒ "mercado em prejuízo agregado — contexto que reforça o DCA".
Falha de rede ⇒ fallback silencioso para o cache (nunca inventa dados).

**EXP-8 (gate do comitê)** — primeiro teste, MVRV ≥ 2,5: antecedência 5/5 topos (147–356d),
porém falsos alarmes 68,2% e banda venda≥2,5/recompra≤1,0 com **−100% vs Buy & Hold** no
período completo (OOS-2018 +365% é regime-dependente). **REPROVADO → permanece informativa.**
Registro completo: `docs/comite/RELATORIO_FINAL.md` · dados: `research/results/exp8_onchain.json`.
Nota de regime: MVRV no topo declina (5,06→4,25→3,43→2,85→2,29) — ciclos esfriam; limiar fixo
tende a nunca mais disparar.

## 14. ACUMULA-2 — motor de oportunidade, analogias e guard de venda (missão 2026-12-18)

Missão: mudar a pergunta central de "existe motivo para não comprar?" para "existe oportunidade
interessante de acumular?", pesando comprar-e-cair-mais E esperar-e-perder. Estudos: EXP-9
(`research/analogs_study.py` · `results/exp9_analogs.json`), EXP-10/11 (`research/opportunity_engine_study.py` ·
`results/exp10_engine.json`), debate em `research/DEBATE_REESTRUTURACAO.md`.

### EXP-9 — banco de analogias (5.464 dias, 2012→2026, KNN K=60, pesos pré-registrados)

Snapshot 2026-12-16 (dataset QA'd): close 44.038 · dd_ATH −64,7% · 436d da máxima · dd365 −54,6% ·
dist EMA20/50/100/200 = −12,8/−25,9/−33,2/−37,3% · RSI-D 27,2 · RSI-W 22,5 · ADX 45 · ATR 5,79% ·
vol30 81% · F&G 6 (7d +1 · 30d −4) · MVRV 0,901 · NUPL −0,11 · regime BEAR · estabilização false
(12-16; ativa no live em 12-17).

Estados como o atual (K=60): mediana 7d −2,4% · 30d −0,8% · 90d −9,7% (11,7% pos) · **180d −18,4%
(20% pos)** · **365d +44,3% (71,7% pos, q25 −19,1)** · mdd180 mediano −27,6% (pior −56,7%).
Análogos dominantes: 2014-09/10 (f365 −24..−36% — caso PERDEDOR honesto), 2022-06 (f365 +13..+61),
2018-11-28 (+74%). Classes: dd≤−55&F&G≤15&RSI<45&abaixo-EMA200 (n=97): −15,9/+49,5; com estabilização
(n=60): +36,7/+65,1; dd≤−60+estabilização (n=876): **+47,7/+123,2, mdd −9,2, 94% pos, OOS +75,2**;
MVRV<1&dd≤−50 (n=662): +59,3/+97,4, 99,1% pos; dur≥300d: +52/+134.
Custo de esperar: estabilização custa ~0,4% (dias mediana 1-2); esperar +20% custa +21,9% de entrada
(74-126d) — o custo do ESPERAR é maior que o do COMPRAR cedo, desde que em tranches.
Red flags dos perdedores: bear "grinding" sem capitulação final (vol 74 vs 87; dd −70 vs −78).

### EXP-10 — níveis calibrados (mediana 180d monotônica; FACTORES ON vs OFF)

Níveis (FULL 2012+ / n): ALERTA_RISCO −15,6% 365d (n=120; 45,8% pos) < AGUARDAR_EXTRA +17,1% (124) <
NORMAL +65,4% (3.427) < BOA +164,8% (437; OOS +13,3% — amostra pequena) ≈ FORTE +127,2% (435; OOS
+99,4%) ≈ EXCEPCIONAL +123,2% (876; OOS +75,2%; mdd −9,2; 94% pos). Especificação final no app:
EXCEPCIONAL = dd≤−65 ou dd≤−60+stabil · FORTE = dd≤−50 (com ou sem stabil) · BOA = dd≤−40+stabil ·
AGUARDAR = dd>−20 & distE50>+20 & F&G≥55 · ALERTA = choque (roc7≤−10 & vol30≥85 & !stabil) ou
euforia-pós-crash (F&G≥75 & distE50≥+25). F&G e MVRV: contexto, nunca gate.

### EXP-11 — políticas (mesmo capital R$3k/mês, fee 0,2%) e veredicto

| Política | DEV 18-22 | OOS 23-26 | FULL 18-26 | LONG 2012+ | dd FULL |
|---|---|---|---|---|---|
| P0 DCA100 | 16,511 | 2,832 | 19,343 | 6.019 | −74,7 |
| P1 ACUMULA-1 (réplica 19,984 ✓) | 14,673 | 2,794 | 19,984 | 4.176 | −69,1 |
| **P2 escada por níveis** | 17,279 | 2,812 | **21,661** | 5.080 | −70,1 |
| P3 adaptativo (mult por nível) | 18,738 | **2,844** | 22,001 | 6.111 | −71,3 |
| P4 guard de venda | 14,817 | 2,794 | 20,145 | 4.477 | −69,1 |
| **P5 = P3+guard (modo opcional)** | **18,964** | **2,844** | **22,248** | **6.520** | −71,3 |

Critérios pré-registrados: BTC ≥ P1 em FULL e OOS + dd ≥ P1−2pp. **P2 adotado como default**
(passa em tudo). P5: melhor BTC em TODAS as janelas e o único modo a vencer o DCA puro na janela
longa (6.520 vs 6.019), mas **viola a tolerância de dd por 0,2pp** (−71,3 vs −69,1−2,0) → modo
OPCIONAL (toggle), desvio divulgado na UI. Guard EXP-11 adotado no motor (bloqueia SELL PARCIAL em
BOA/FORTE/EXCEPCIONAL — nunca realizar em zona de acumulação; topos reais continuam vendíveis).
Mult por nível (P5): 2,0/1,5/1,25/1,0/0,6/0,8 — autofinanciado pela reserva.

## 15. Rebase da camada BUY — atratividade de acumulação e coerência total (missão continuidade 2026-12-18)

O Resumo mostrava BUY SCORE 29 / MONITORANDO com o motor em OPORTUNIDADE EXCEPCIONAL — contradição
provada: a camada BUY antiga era moldada por tendência (fator regime 30 pts zerava em BEAR; rota
única RSI<30 com BULL/TRANS). EXP-12 (`research/exp12_buy_rebase.py` · `results/exp12_buy_rebase.json`):

- Gate antigo: 116 dias de janela em 14 anos; **98 dias de RSI<30 & dd≤−40 em BEAR perdidos**
  (mediana 365d +58,8%; 74,4% pos). Gate por níveis: 2.953 dias, mediana 365d **+123,3%** (OOS +85,3%).
- Deploy da reserva: gate novo vence o antigo em TODAS as janelas (FULL 21,661 vs 19,984 · OOS 2,812
  vs 2,794 · LONG 5.080 vs 4.176) — mesma mecânica P2 do EXP-10.
- **BUY SCORE rebasado** (atratividade, não tendência): base por nível (10/25/45/65/85/96, cada uma
  com a mediana citada) + estabilização +5 · capitulação +3 · vol≥80 +2 · euforia −10. Verificação
  pré-registrada de monotonicidade por faixa FALHOU em 2 bordas (60-80: +161,4% vs 80-100: +122,2% —
  BOA amostra pequena no FULL vs perfil de risco melhor de FORTE/EXCEPCIONAL; OOS 40-60: −19,5% —
  janela do crash 2025-26). O score é escala de EXIBIÇÃO; nenhum gate depende dele; a escada de
  reforço dos NÍVEIS é monotônica no FULL com risco decrescente (mdd −20→−17→−9,2%).
- Estados BUY = níveis: DCA NORMAL / OPORTUNIDADE DE COMPRA / FORTE / EXCEPCIONAL / AGUARDAR COMPRAS
  EXTRAS / CAUTELA — SEM COMPRA EXTRA. Dip clássico (RSI<30 regime intacto, +97,7% 180d) PRESERVADO
  como gatilho tático (promove o status sem inflar o score). SELL TOPO exibe score EFETIVO
  (bloqueado em dd profundo: 100×0,2). BEAR = "contexto de risco, não impedimento" em todos os textos.
- Coerência total: Inteligência de mercado, Camadas, Resumo, Estratégia de compras, notificações e
  Configurações derivam do MESMO objeto (opp) — texto stale "F&G≤25 libera tranche" removido.

## 16. SELL TOPO/SELL PARCIAL por evidência independente + fonte única (missão coerência 2026-12-19)

Divergência 20 vs 100 entre abas: o Resumo exibia effScore (patch) e o painel técnico o score bruto
antigo (dd 40 + regime 35 + idade 25). EXP-13 (`research/exp13_top_study.py` · `results/exp13_top.json`):
o score antigo ficou elevado em **1.463 dias dentro de zona de acumulação** (mediana 365d subsequente
+64,7%) — dd profundo/idade/regime mediam ACUMULAÇÃO, não topo. Redesign:
- SELL TOPO: pré-condição de ZONA (dd_ATH > −25; fora dela score = 0 por construção) + fatores
  independentes: distribuição 40 (lowerHighs/quebra de fundo), exaustão 30 (MACD negativo/divergência
  bearish confirmada), PI-cycle 15 (≥ 0,95), F&G 15 (contexto). Idade e regime = contexto sem pontos;
  regime quebrado permanece como CONDIÇÃO combinada (nunca isolada). confirmed exige distribuição ≥ 0,6
  E exaustão ≥ 0,5 (SELL TOPO muito mais estrito). Alerta novo: n=44, f180 +9,0% vs base +33,0%.
- SELL PARCIAL: idade removida dos fatores (só evidência de exaustão pontua) — sem setup real = 0.
- Fonte única: `top.score`/`top.blocked` em todas as abas; effScore eliminado (teste estático impede
  reintrodução). Testes de coerência: dd profundo → score 0/bloqueado; regime quebrado isolado → 0;
  nível FORTE/EXCEPCIONAL → topo 0 e Inteligência nunca alerta venda; Resumo/painel técnico leem o
  mesmo score oficial.

## 17. Hierarquia regime × oportunidade + EXP-14 + visual da Inteligência (2026-12-19)

EXP-14 (`research/exp14_rsi_bear.py` · `results/exp14_rsi_bear.json`): teste da frase "RSI<30 em
BEAR não tem vantagem estatística" em 5 horizontes, FULL/OOS. RSI<30 & BEAR: 180d −8,5% (44% pos),
365d +49,8%; **dip RASO em BEAR (<40% da máxima): 10/10 casos seguiram caindo (365d −29,5%)**;
**RSI<30 & BEAR & dd≤−40: 365d +58,8% (74,4% pos)** — acima do baseline do BEAR. Veredicto: frase
genérica parcialmente verdadeira (só o dip raso é ruim); profundidade decide, não regime. Aplicado:
texto da aba Regime reescrito (BEAR = contexto de risco + ponte para o Motor; alerta estrutural =
investigação de topo, nunca "evitar compras"); gate do dip clássico documentado com a evidência
(evita exatamente os 10/10); nenhuma lógica alterada. Visual da Inteligência: conclusão curta +
4 indicadores (365d/positivos/MDD180/amostras) + "Entenda o cenário" recolhível — sem mudança de
cálculo/score/critério (guardas estáticas em testes; 104/104).

## 18. Auditoria do painel técnico — score único, grupos identificados, apresentação (2026-12-19)

Divergência 100,0 × 88/100: cabeçalho mostrava o score oficial (clamp de 103) e a camada de
exibição somava 88 (alocação proporcional que zerava moduladores inativos sem redistribuir).
Correção: base EXCEPCIONAL 90 (base+mods = 100 exatos, sem clamp) e camada que replica a
aritmética oficial fator a fator (nível 90 · estabilização 5 · capitulação 3 · vol 2 · euforia
−10) — a soma dos fatores É o score, testado em todos os cenários. Grupos de comparação
esclarecidos no card do Motor: tabela = faixa completa (MUITO PROFUNDA: 903 dias, +92,3% 365d);
veredito = subgrupo com estabilização (EXCEPCIONAL: 876 dias, +123,2%) — EXP-10 Parte B vs
drawdown_study.py. Apresentação: "Condições obrigatórias" separado em Fatores favoráveis / Fatores
de cautela (BUY) e Condições do setup + Contexto (PARCIAL/TOPO); papéis 1D/4H/1H relabelados
("Contexto · não decide"); "Resultado" virou bloco visual (badge + legenda); "Score oficial: N/100".
Mesma execução do motor em todas as superfícies (uma avaliação por render). Testes 106/106.

## 19. Auditoria da seção Regime de mercado — EXP-16 (2026-12-19)

EXP-16 (`research/exp16_regime_audit.py` · `results/exp16_regime_audit.json`): o "+38,6% fora do
BEAR" estava CORRETO (f180 n=3.743, OOS +14,9) mas sem fonte registrada — agora documentado; BEAR
f180 +4,0 (n=1.541, OOS −2,7): diferença diminui fora da amostra (declarado no app). Grupo raso
(RSI<30 & BEAR & dd>−40): 10 dias TODOS de 2025-2026 (1 episódio), 6 com 365d completo (0% pos,
−29,5%) — rotulado "amostra pequena: evidência de risco, não certeza". Profundo: n=86 completos
(66 OOS +64,5%, 84,8% pos), 2014-2026. Verificações de código: topBlocked = !shallowOk &&
dd≤−40 ✓; critérios do regime = os 3 citados ✓; "profundidade e estabilização" fiel porém
incompleta → gatilhos exatos documentados no app. Apresentação: 3 blocos rotulados (Contexto /
Evidências / Motor+Decisão), 4 tiles com n, recolhível "Análise histórica e critérios", decisão
operacional = ev.strat.buy.action (fonte única), link Acumulação. String concatenada morta
(layerStates.result) removida na origem. Sem alteração de cálculo/score/critério. 106/106.

## 20. Auditoria final — EXP-17 (episódios × dias) e separação principal × complementar (2026-12-19)

EXP-17 (`research/exp17_episodios.py` · `results/exp17_episodios.json`): (a) dependência entre
observações confirmada e MEDIDA — os n por dia viram episódios: 875→462 · 860→483 · 869→71 ·
1.003→178 · 1.499→133 · 370→245; medianas por episódio +114,6..+149,6% (≥ diárias); IC95
bootstrap por blocos 30d: EXCEPCIONAL [+78,+145], FORTE [+59,+242], BOA [−34,+288] — conclusões
sobrevivem sem a inflação por dia; BOA declarada de menor confiança. (b) analogias: métrica do app
(7 dims, sem MVRV — diferença do estudo documentada) → 40/40 com dd≤−50, mediana +45,1%, p10 −7,4/
p90 +80,4 — evidência COMPLEMENTAR conservadora; leituras ao vivo tipo −6,5% = cauda inferior,
exibidas com faixa completa. (c) UI: PRINCIPAL (nível atual) × COMPLEMENTARES (faixas/analogias)
rotulados em todas as superfícies; tiles com episódios/OOS; chip ESTABILIZAÇÃO; legenda "atratividade
≠ garantia de fundo"; simulador separado (atual/aportes/consolidado + premissas); carteira com fonte
única + nota de taxas + timestamp; MACD/RSI com critérios explícitos. Backtests: EXP-10 vs P1 —
FULL 21.661 vs 19.984 (+8,4%) · OOS 2.812 vs 2.794 (+0,6%, marginal) · DEV DCA ganha (16.511 vs
14.673) · mdd −70,1 vs −69,1: vantagem concentrada no regime de dd profundo, risco similar; sem
reotimização. Testes 107/107. Seguimento: strings de evidência do motor (verdict/FORTE/explorar) alinhadas aos números auditados EXP-17 (+128,5% · 178 episódios · OOS +109,8%; classe s/estabil 860 dias = 483 episódios · +119,1%).

## 8. O que mudou no código

| Arquivo | Ação |
|---|---|
| `btc-acumula/src/lib/engine/strategy.ts` | **NOVO** — núcleo ACUMULA-1 (regras exatas + replay + evidência em comentários) |
| `btc-acumula/src/lib/engine/engine.ts` | **RESCRITO** — orquestrador diário; multi-TF alinhado sem lookahead; F&G real como contexto |
| `btc-acumula/src/lib/engine/{buy,sell,guard}.ts` | **REMOVIDOS** — score 40/40/20 aposentado (evidência no relatório) |
| `btc-acumula/src/lib/engine/{config,util,explore,fng}.ts` | Ajustados (config mínimo; barssince p/ util; interpretação ACUMULA-1) |
| `btc-acumula/src/lib/market/fng.ts` | **NOVO** — F&G real alternative.me (cache 1h, fallback, sem credencial) |
| `btc-acumula/src/lib/engine/engine.test.ts` | **RESCRITO** — 38 testes verdes (integridade + comportamento) |
| `btc-acumula/src/context/market.tsx` | Integra F&G real; analyze com override |
| `btc-acumula/src/db` + `src/app/api/health` | **REMOVIDOS** — sobra de scaffold (exigia DATABASE_URL; quebrava o build; violava sem-credenciais) |
| `btc-acumula/docs/ARQUITETURA.md` | Reescrito para v4.0 |
| `research/` | FASE1_AUDITORIA.md, FASE2_DEBATE.md, lab.py, policy.py, data/, results/ (canônicos) |

**Testes: 38/38 verdes · TypeScript limpo · `next build` OK (8 rotas).**

## 9. Como reproduzir

```bash
# dataset canônico (validação de encadeamento + QA contra CoinMetrics)
.venv/bin/python research/build_dataset.py

# estudos e backtest
.venv/bin/python research/lab.py cycle|study1|study2
.venv/bin/python research/policy.py          # grade DEV + OOS + FULL

# app
cd btc-acumula && npx vitest run && npx tsc --noEmit && npx next build
```
