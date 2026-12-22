# DEBATE DOS AGENTES — REESTRUTURAÇÃO ACUMULA-2 (missão 2026-12-18)

Seis perspectivas independentes, confrontadas com os estudos EXP-9 (`research/analogs_study.py`),
EXP-10/11 (`research/opportunity_engine_study.py`) e os estudos anteriores (§8b, §11, §12).
Nenhuma conclusão foi aceita sem evidência numérica; os desacordos ficam registrados.

---

## Agente 1 — Acumulador agressivo (a tese da convicção)

**Tese**: dd −64,7%, F&G 6 (mínimo do ciclo), RSI 27, MVRV 0,90, NUPL −0,11 — esta é a zona de
maior acumulação por unidade de capital já mapeada. O app defensivo ("aguardar confirmação")
custa caro: esperar o preço confirmar +20% levou 74-126 dias nos análogos e a entrada ficou
~21,9% mais cara (EXP-9).

**Evidência que sustenta**: classe dd≤−60+estabilização: +123% em 365d, mdd180 −9,2%, 94% positivos
(n=876, OOS +75,2%). MVRV<1 & dd≤−50: 99,1% positivos em 365d (n=662). Custo de esperar ≈ 0,4%
(só a estabilização) vs assimetria da recuperação (+123% mediana).
**Contra-argumento aceito (Agente 2)**: a mediana de 180d dos análogos é NEGATIVA (−18,4%) —
agressividade só com pacing (tranches + teto mensal), nunca de uma vez. **Veredicto compartilhado**:
FORTE/EXCEPCIONAL com tranches — adotado como default do motor.

## Agente 2 — Risco de comprar cedo demais

**Tese**: os estados como o atual continuam caindo no curto prazo na mediana; comprar tudo hoje
é estatisticamente inferior a escalonar.

**Evidência**: KNN K=60: 7d −2,4% · 30d −0,8% · 90d −9,7% · **180d −18,4% (só 20% positivos)** ·
365d +44,3% (71,7% positivos) · mdd180 mediano −27,6% (pior −56,7%). Os análogos mais próximos são
**2014-09/10** (que seguiu caindo ~4 meses e ainda perdeu −24 a −36% em 365d) e 2022-06 (fundo real
só em 2022-11). Classe bear_curto: f180 −19,2%. MAE90 das compras extras: −21% mediano.
**Contra-argumento aceito (Agente 1)**: o horizonte do acumulador é o ciclo, não 90 dias; 365d
positivo em 72-94% dos casos. **Veredicto compartilhado**: entrar agora, em tranches mensais com
teto = 1 aporte; nunca lump; MAE divulgado no painel.

## Agente 3 — Indicadores técnicos e on-chain

**Tese**: nenhum indicador isolado decide; confluência sim.

**Evidência EXP-10 (fatores, mediana 365d ON vs OFF)**: estabilização melhora tudo (dd≤−60+stab:
+123 vs dd≤−50 sem +119 — e melhora o RISCO: mdd −9,2 vs −14,5); capitulação RSI≤25: +66,3% (n=61);
F&G≤8 é RUIM (+29,1% vs +84,1%) — F&G continua proibido de liberar tranche (coerente com §12);
regime BEAR piora 180d (4,0 vs 38,6) mas 365d segue +57,3%. Vol30 alta nos ganhadores (87 vs 74).
On-chain: MVRV<1 & dd≤−50 é a classe mais consistente (99,1% pos365) — mas por fidelidade ao gate
EXP-8 (MVRV ≥ 2,5 REPROVADO como critério em 2026-12-18), MVRV entra só como CONTEXTO no painel;
registro como candidato a EXP-8b no futuro.
**Veredicto compartilhado**: fatores do motor = profundidade, estabilização, capitulação, vol,
momentum; F&G e MVRV = contexto exibido, nunca gate.

## Agente 4 — História e analogias

**Tese**: comparar só preço/percentual engana; o banco multidimensional conta a história real.

**Evidência**: os 60 estados mais parecidos com 2026-12-16 são dominados por 2014-09/10, 2022-06/07
e 2018-11. Depois deles: mediana −2,4% em 7d → −18,4% em 180d → **+44,3% em 365d**. A red flag dos
perdedores: "grinding" de bear SEM capitulação final (vol mediana 74 vs 87 dos ganhadores; dd −70
vs −78). Achado estrutural: os topos de MVRV declinam (5,06→4,25→3,43→2,85→2,29) — limiares fixos
de euforia tendem a nunca mais disparar; limiar adaptativo seria exigência para qualquer futuro
critério de venda por on-chain. **Veredicto compartilhado**: banco de analogias EMBUTIDO no app
(5.464 dias) para o usuário ver as situações comparáveis e o que aconteceu — inclusive os erros.

## Agente 5 — Auditoria de cálculos, dados e implementação

**Achados e correções**:
1. **Réplica exata** da política vigente (P1 = 19,984 BTC FULL = final_numbers.json ✓) — o backtest
   do EXP-10 parte da mesma base;
2. **Bug de sinal no critério pré-registrado de dd** (dd negativo; "≤ +2pp" aceitava qualquer
   profundidade) — corrigido para `dd ≥ dd_P1 − 2pp`; consequência honesta: **P5 viola a tolerância
   de dd por 0,2 p.p.** (−71,3 vs −71,1 permitido) — registrado como critério NÃO batido e divulgado;
3. Sem lookahead: retornos futuros via `shift(-h)` (métrica, não feature); features usam cummax/
   rolling só com passado; decisões no fechamento do dia i com dados ≤ i (mesma convenção do app);
4. Taxas 0,2% por perna aplicadas; reserva contabilizada no patrimônio (sem "dinheiro parado
   invisível" — lição §10);
5. Banco embutido no app: 352 KB TS (5.464 dias) — page-split da Acumulação, gzip ~70-80 KB;
   aceitável para app pessoal; fonte = dataset QA'd + alternative.me + espelho Coin Metrics;
6. Guard EXP-11 verificado nos testes de SELL PARCIAL: nos cenários de exaustão parabólica
   (dd raso) o guard não interfere; interfere só em dd≤−40, como especificado.

## Agente 6 — Gestão de capital (DCA, reserva, venda)

**Tese**: DCA é o núcleo; a reserva é a ferramenta de reforço; venda é exceção seletiva.

**Evidência**: P2 (escada por níveis + ACUMULA-1) **passa em TODOS os critérios pré-registrados**
(FULL 21,661 BTC vs 19,984 · OOS 2,812 vs 2,794 · dd −70,1 vs −69,1 = −1,0pp) → **default adotado**.
P3/P5 (mult adaptativo por nível, autofinanciado): mais BTC em todas as janelas (FULL 22,001/22,248 ·
OOS 2,844 · LONG 2012+ 6.111/6.520 vs DCA puro 6.019 — **primeira política a vencer o DCA integral
na janela longa**) → modo OPCIONAL no app (toggle), com o desvio de dd (−2,2pp) divulgado na UI.
Guard EXP-11 (não realizar em BOA/FORTE/EXCEPCIONAL): P4/P5 ≥ P1 em todas as janelas; bloqueia as
vendas que o usuário chamou de prematuras **sem** eliminar SELL PARCIAL em topos reais.
AGUARDAR_EXTRA (0,6× anti-FOMO) e ALERTA_RISCO (0,8×, DCA continua) completam a gestão.
**Veredicto compartilhado**: adotar.

---

## SÍNTESE — decisões implementadas (ACUMULA-2)

| # | Decisão | Evidência |
|---|---|---|
| 1 | Motor de oportunidade com 6 níveis (EXCEPCIONAL/FORTE/BOA/NORMAL/AGUARDAR/ALERTA), fatores pro/contra com evidência, riscos e custo de esperar exibidos | EXP-10 Parte B (mediana 180d monotônica; reforços +123..+165% vs +65% NORMAL) |
| 2 | FORTE = todo dd≤−50 (com ou sem estabilização); EXCEPCIONAL = dd≤−65 ou dd≤−60+estabilização | classes dd≤−50 com/sem stab (+119/+133% 365d; 86%/79% pos) |
| 3 | Banco de analogias no app (KNN K=40, 5.464 dias, top-8 + piores + agregados 7/30/90/180/365/mdd180) | EXP-9 |
| 4 | Guard de venda: SELL PARCIAL bloqueado em BOA/FORTE/EXCEPCIONAL (vira "exaustão em formação") | EXP-11 (P4/P5 ≥ P1 em todas as janelas) |
| 5 | Aporte adaptativo por nível (P5) como modo OPCIONAL (toggle existente), autofinanciado | EXP-10 Parte C (22,2 vs 20,0 FULL; único a vencer DCA no LONG; dd +2,2pp divulgado) |
| 6 | Escada da reserva mantida com teto mensal; tranche liberada em FORTE/EXCEPCIONAL | P2 (critério limpo) |
| 7 | F&G e MVRV/NUPL permanecem CONTEXTO (nunca gate); on-chain segue gate EXP-8 | §12 + EXP-8 |
| 8 | Filosofia da UI: pergunta central muda para "existe oportunidade interessante?" com os DOIS riscos exibidos | missão §4 + EXP-9 custo de esperar |

**O que NÃO mudou** (e por quê): aporte-base nunca cancelado (regra A); SELL TOPO/alerta estrutural
só perto das máximas (§11); vendas por idade do ciclo/dd profundo/regime BULL quebrado continuam
proibidas (custos medidos −5,5% BTC); DCA integral é o default; nada de ordens reais.

---

# CONTINUAÇÃO DO DEBATE — a contradição do Resumo (missão continuidade 2026-12-18)

**Usuário**: "BUY SCORE 29 / MONITORANDO" no Resumo enquanto o motor diz OPORTUNIDADE EXCEPCIONAL — investiguem sem inflar o score artificialmente.

**Agente 5 (auditoria) — diagnóstico da contradição**: a camada BUY antiga era moldada por TENDÊNCIA:
fator "regime" com 30 pts que zera em BEAR + rota única RSI<30 com BULL/TRANS (capitulação RSI≤25
como exceção). Com RSI 27-29 (não ≤25) e BEAR, a camada dava ~29 pts e "MONITORANDO" mesmo em dd
−64,7% com F&G 5. Ou seja: o motor ESTAVA subestimando zonas de acumulação por depender de
confirmações de tendência. A segunda incoência encontrada: SELL TOPO com score 100 num candle em
que o próprio motor proíbe vender (dd profundo bloqueia o alerta).

**Agente 2 (risco de comprar cedo) — contra o "score por profundidade" ingênuo**: aumentar o peso
de dd sem validação seria exatamente o que o usuário proibiu. Exigiu: cada ponto do score com
evidência citada, e nenhum gate de decisão dependendo do score.

**Agente 1 (acumulador) — o custo da confirmação, medido (EXP-12 Parte A)**: o gate antigo tinha só
116 dias de janela em 14 anos (78 desde 2018) e deixou passar 98 dias de RSI<30 & dd≤−40 EM BEAR
(mediana 365d +58,8%; 74,4% positivos). O gate por níveis cobre 2.953 dias com mediana 365d +123,3%
(OOS +85,3%; 82,3% positivos). Como política de deploy da reserva, o gate novo venceu o antigo em
TODAS as janelas (FULL 21,661 vs 19,984 BTC · OOS 2,812 vs 2,794 · LONG 5.080 vs 4.176). A tese do
usuário ("confirmações chegam depois que a oportunidade passou") ficou PROVADA com dados.

**Agente 3 (indicadores) — o que o score novo mede**: atratividade da ACUMULAÇÃO = nível validado
(bases 10/25/45/65/85/96 com a mediana de cada faixa citada) + moduladores com evidência própria
(estabilização +5 · capitulação +3 · vol de capitulação +2 · euforia −10). F&G segue contexto
(medo dá pontos de contexto, NUNCA gate). Rótulo do regime no Resumo passa a dizer explicitamente
"contexto de risco, não impedimento".

**Agente 5 — resultado da verificação pré-registrada (honestidade)**: a monotonicidade por FAIXA de
score falhou em 2 bordas (FULL: faixa 60-80 mediana +161,4% > faixa 80-100 +122,2% — efeito BOA com
amostra pequena vs melhor PERFIL de risco de FORTE/EXCEPCIONAL, mdd −20% vs −9,2%; OOS: faixa 40-60
−19,5% — dias NORMAL dentro da janela do crash 2025-26). Registro: o critério não foi batido; o
score é escala de EXIBIÇÃO (nenhum gate usa o score) e respeita por construção a ordem dos níveis,
cuja escada de reforço é monotônica no FULL (65,4 < 164,8/127,2/123,2) com risco decrescente.
Causa documentada, não escondida.

**Agente 6 (capital) — o que NÃO mudou**: aporte-base nunca cancelado; rota dip clássico (RSI<30
regime intacto, +97,7% 180d) PRESERVADA como gatilho tático (promove DCA NORMAL a OPORTUNIDADE DE
COMPRA sem inflar o score da zona); capitulação vira fator; guard EXP-11 intocado; SELL PARCIAL/
TOPO inalterados (só o score EXIBIDO do TOPO passou a refletir o bloqueio em dd profundo).

**Síntese implementada**: BUY SCORE = atratividade de acumulação (nível + moduladores validados);
estados BUY = mapeamento direto dos níveis (DCA NORMAL / OPORTUNIDADE DE COMPRA / FORTE /
EXCEPCIONAL / AGUARDAR COMPRAS EXTRAS / CAUTELA — SEM COMPRA EXTRA); textos de todas as abas
reescritos a partir do mesmo objeto (Inteligência, Camadas, Resumo, Estratégia de compras,
notificações); configurações exibem a especificação ACUMULA-2.

---

# CONTINUAÇÃO 2 — SELL TOPO: evidência independente e fonte única (2026-12-19)

**Usuário**: SELL TOPO 20 residual inadequado numa zona EXCEPCIONAL; uma aba mostra 20 e outra 100;
dd/idade/regime não podem pontuar para venda; não confundir risco de queda com sinal de topo.

**Agente 5 (auditoria) — origem exata da divergência 20 vs 100**: o Resumo (components/engine.tsx)
exibia `top.effScore` (camada × 0,2 em dd profundo — patch EXP-12) enquanto o painel técnico
(EngineDetails) exibia `top.score` bruto da camada antiga (dd 40 + regime 35 + idade 25 = 100).
Dois cálculos coexistindo — a incoerência arquitetural apontada. Além disso o score BRUTO somava
pontos POR drawdown/idade/regime: o EXP-13 mediu 1.463 dias com score de topo elevado DENTRO de
zona de acumulação (mediana 365d subsequente +64,7% — os "fatores de topo" marcavam, na verdade,
zona de acumulação).

**Agente 4 (história) — o que é evidência real de topo (EXP-13)**: proxies independentes —
distribuição (estrutura rolando perto das máximas: lowerHighs/quebra de fundo), exaustão de
momentum (MACD negativo / divergência bearish confirmada), zona de PI-cycle (SMA111 ≥ 0,95×2×SMA350).
Alerta por evidência independente: n=44, mediana 180d após o sinal +9,0% vs +33,0% da base (flag
deterioração real, mais seletivo e mais precoce que o antigo n=76 +29,0%). Verificação (b) parcial:
o alerta novo não chegou ao extremo do antigo em 365d (−6,9% vs −19,4%) porque o antigo só
disparava DEPOIS da quebra completa — ao custo dos 1.463 dias incoerentes. Verificação (c): o
alerta novo nunca dispara em zona de acumulação (0 dias) — compatibilidade estrutural.

**Agente 2 — o gate que ficou**: perder o regime BULL não pontua (não é fator), mas continua
COMO CONDIÇÃO combinada com evidência — perda de regime isolada nunca vende; distribuição +
exaustão + zona de máximas + regime quebrado é a conjunção muito mais estrita (SELL TOPO estrito
por definição do projeto). Idade do ciclo: contexto, sem pontos.

**Agente 6 — SELL PARCIAL**: idade também saiu dos fatores (era ela que produzia os 20 residuais);
a camada agora só pontua evidência independente de exaustão (esticamento, RSI, ganância). Sem
setup real = 0, coerente com "sem justificativa independente".

**Síntese implementada**: fonte ÚNICA (`top.score`, `top.blocked`) — effScore eliminado (teste
estático proíbe reintroduzi-lo); SELL TOPO = gate de zona + distribuição (40) + exaustão (30) +
PI (15) + F&G (15); dd/idade/regime viraram contexto sem pontos; score 0 em dd profundo por
construção; confirmed exige distribuição ≥ 0,6 E exaustão ≥ 0,5 E regime quebrado E ciclo avançado.
Testes de coerência (5 regras do usuário) incluídos em engine.test.ts.

---

# CONTINUAÇÃO 3 — hierarquia regime × oportunidade + EXP-14 (2026-12-19)

**Usuário**: a aba Regime ainda diz "aqui NÃO se compra dip por impulso (RSI<30 em bear não tem
vantagem estatística)" — contradiz o Motor em EXCEPCIONAL. Regime de tendência e atratividade de
acumulação são DIMENSÕES DIFERENTES; testem a afirmação com dados.

**Agente 4 (história) — EXP-14 (`research/exp14_rsi_bear.py`)**: hipótese testada em 5 horizontes,
FULL e OOS. Resultado: RSI<30 & BEAR (todo): 180d −8,5% (44% pos) — pior que o baseline +32,2%;
365d +49,8% (69,6% pos). **A nuance que a frase escondia**: dip RASO em BEAR (queda <40% da máxima)
continuou caindo em **10/10 casos** (365d −29,5%; 0% positivos) — esse é o perigo real; já
RSI<30 & BEAR & dd≤−40 (profundo): 365d **+58,8% (74,4% positivos)** — acima do baseline do próprio
BEAR (57,3%). Veredicto: a frase genérica é PARCIALMENTE VERDADEIRA (vale só para o dip raso);
o que decide é a PROFUNDIDADE, não o regime. O gate do dip clássico (BULL/TRANS) permanece por
evidência (evita exatamente os 10/10), e o dip profundo em BEAR já é zona FORTE pelos níveis —
nada é proibido por regime; a frase foi reescrita com os números.

**Agente 3 — hierarquia implementada**: aba Regime = contexto de tendência + riscos + ponte
explícita para o Motor ("não impedimento de compra; o que decide é profundidade/estabilização");
alerta estrutural descrito como investigação de topo perto das máximas (bloqueado em dd profundo) —
nunca como "evitar compras". Camadas: "CONTEXTO DE BAIXA — DCA ATIVO". Nenhuma aba restante trata
BEAR como impedimento (varredura: diario/simulador OK; textos "evite impulsos" são anti-FOMO
genéricos, não anti-compra).

**Agente 5 — visual da Inteligência (sem lógica)**: card refeito — título em destaque, conclusão
curta (2-3 linhas), 4 indicadores visuais (365d / positivos / MDD180 / amostras por nível, dados
do EXP-10) e seção recolhível "Entenda o cenário" com veredito completo, execução, BEAR_NOTE,
riscos, o-que-mudaria-o-veredito e fatores. Zero alteração em cálculos, scores, critérios ou
recomendações (testes 104/104 incluem guardas estáticas do texto do Regime e da estrutura do card).

---

# CONTINUAÇÃO 4 — auditoria do painel "Detalhes técnicos" (2026-12-19)

**Usuário**: Score 100,0 no topo × 88/100 na decomposição; "+92,3%" e "+123%" parecem de grupos
diferentes; "Condições obrigatórias" mistura fatores, estatísticas e alertas; texto concatenado
"OPORTUNIDADE EXCEPCIONAL — ACUMULAR EM TRANCHES" polui; contexto 1D/4H/1H pouco diferenciado.

**Agente 5 (auditoria) — origem exata do 100 vs 88**: o cabeçalho do painel técnico mostrava
`buy.score` = score OFICIAL (base EXCEPCIONAL 96 + estabilização 5 + vol 2 = 103 → clamp 100);
a "camada de exibição" antiga alocava pesos PROPORCIONAIS ao score, mas zerava os pesos dos
moduladores INATIVOS sem redistribuir: com capitulação inativa (RSI 27 > 25), a soma ficava
45+20+0+8+15 = **88**. Dois números para a mesma pontuação — exatamente o que o usuário vedou.

**Correção estrutural (sem inventar número)**: base EXCEPCIONAL 96 → **90**, para que
base + moduladores máximos (+5 +3 +2) = **100 exatos, sem clamp**; a camada de exibição agora
REPLICA a aritmética oficial fator a fator (nível/base 90 · estabilização 5 · capitulação 3 ·
vol 2 · euforia −10 como fator negativo). A soma dos fatores É o score — testado em todos os
cenários (`layer.score === buy.score`). Monotonicidade dos níveis preservada (45 < 65 < 85 < 90).

**Agente 4 — grupos de comparação identificados**: +92,3% (tabela de profundidades) = TODOS os
903 dias da faixa −70..−60 (drawdown_study.py); +123,2% (veredito EXCEPCIONAL) = SUBGRUPO de 876
dias com dd≤−60 E estabilização (EXP-10 Parte B). Nota explicativa com as amostras adicionada ao
card do Motor — os números continuam corretos, agora com origem declarada.

**Agente 6 — organização**: "Condições obrigatórias" renomeado — na aba BUY virou dois blocos
separados (Fatores favoráveis à acumulação / Fatores de cautela); em PARCIAL/TOPO virou
"Condições do setup (obrigatórias)" + "Contexto (não pontua)". Papéis das camadas relabelados
("Decisão · candle diário fechado" / "Contexto · não decide") + nota explícita de que 4H/1H não
alteram o motor. "Resultado" (texto concatenado gigante) substituído por bloco visual: badge do
estado + legenda curta + nota de contexto. Cabeçalho agora exibe "Score oficial: N/100".

**Verificação de mesma execução**: Resumo, Camadas, Inteligência e painel técnico derivam da
MESMA avaliação (`AnalysisResult.evaluation` — um único `analyze()` por render; `Evaluation`
expondo os mesmos objetos `strat.buy/partial/top`) — sem estado duplicado nem cache divergente;
status exibidos = status reais (buyStatus/partialStatus/topStatus do motor).

---

# CONTINUAÇÃO 5 — auditoria da seção Regime de mercado + EXP-16 (2026-12-19)

**Usuário**: separar 3 dimensões (regime / atratividade / decisão); auditar 10/10, +58,8%/74%,
tamanho de amostra, OOS, correspondência com o código (top.blocked) e a frase "profundidade e
estabilização"; não tratar amostra pequena como certeza; corrigir "ResultadoOPORTUNIDADE…"
concatenado.

**Agente 4 — EXP-16 (`research/exp16_regime_audit.py`)**: (a) o "+38,6% fora do BEAR" tinha
valor CORRETO mas sem fonte registrada — EXP-16 documenta: fora do BEAR f180 +38,6 (n=3.743,
OOS +14,9); BEAR f180 +4,0 (n=1.541, OOS −2,7) — a diferença DIMINUI fora da amostra, agora
declarado no app; (b) grupo raso: os 10 dias são TODOS de 2025-2026 (um único episódio) e só 6
têm 365d completo (0% positivos, mediana −29,5%) — o app agora rotula "amostra pequena,
evidência de RISCO, não certeza estatística"; (c) profundo: 86 observações completas (66 OOS:
+64,5%, 84,8% pos) espalhadas 2014-2026 — estatística robusta.

**Agente 6 (código) — verificado**: `topBlocked = !shallowOk && ddAth <= −40` (estrategy.ts) —
a afirmação do bloqueio em dd profundo corresponde EXATAMENTE ao código; critérios do regime
(regime.ts) = exatamente preço×EMA200, EMA50×EMA200 e direção da EMA200; a frase "profundidade e
estabilização" era fiel porém incompleta — o recolhível agora enumera os gatilhos exatos
(≥65% sozinho · ≥60%+estabil · ≥50% FORTE · 40-50%+estabil BOA · capitulação como rota
auxiliar · fora das zonas profundas, extensão/euforia) e que estabilização refina o score (+5),
não exigida em queda ≥50%.

**Agente 5 — apresentação**: seção refeita em 3 blocos rotulados (1 · Contexto de tendência /
2 · Atratividade via evidências / 3 · Motor de oportunidade + Decisão operacional); 4 indicadores
visuais com n de cada grupo; recolhível "Análise histórica e critérios" com metodologia, OOS e
auditoria do código; decisão operacional = `ev.strat.buy.action` (texto OFICIAL do motor, sem
duplicação); link para a aba Acumulação; BEAR = "não impedimento — e também não justificativa
automática para comprar". String concatenada morta ("ResultadoOPORTUNIDADE… — ACUMULAR EM
TRANCHES" em `layerStates.result`) REMOVIDA NA ORIGEM (campo eliminado; nenhum consumidor).
Guardas estáticos atualizados (números com n, amostra pequena rotulada, string morta proibida).
Testes 106/106 · tsc limpo · build OK. Zero alteração de cálculo/score/critério.

---

# CONTINUAÇÃO 6 — AUDITORIA FINAL (2026-12-19): EXP-17 episódios × dias, principal × complementar

**Usuário (veredito)**: aprovar a direção; não aprovar a calibração. Prioridades: (1) origem das
estatísticas; (2) independência dos motores; (3) BUY em BEAR/dd profundo; (4) OOS; (5) carteira/
simulador; (6) UI sem reconstruir.

**Agente 2 (estatística) — EXP-17 (`research/exp17_episodios.py` · results/exp17_episodios.json)**:
A) EPISÓDIOS × DIAS — a objeção de dependência estava CORRETA e foi medida: dd≤−60&estabil = 875
dias = 462 episódios (dur 1,9d); sem estabil = 860 = 483 (1,8d); faixa −70..−60 = 869 = 71 (12,2d);
FORTE (regra atual) = 1.003 = 178 (5,7d); EXCEPCIONAL (regra atual) = 1.499 = 133 (11,3d); BOA =
370 = 245 (1,8d). A CONCLUSÃO SOBREVIVE: medianas POR EPISÓDIO +114,6..+149,6% (acima da diária);
% positivos por episódio 60,1–93,5%; IC95 bootstrap por blocos (30d, 2.000): EXCEPCIONAL
[+78,+145] · FORTE [+59,+242] · BOA [−34,+288] (intervalo largo = menor confiança, declarado).
B) ANALOGIAS — replicação da métrica do APP (7 dimensões): snapshot 2026-12-16 → 40/40 análogos
com dd≤−50, mediana f365 +45,1% (p10 −7,4 · p90 +80,4 · 80% pos) — CONSERVADORA por desenho
(exige similaridade também em duração/F&G/RSI/momentum/vol). Leituras ao vivo baixas (−6,5%) são
cauda inferior, não universo diferente. Deriva documentada: estudo usava MVRV peso 1,5 com
exclusão por par; o app omite MVRV (7 dims homogêneas) — comentário no código + relatório.
C) UI: estatística PRINCIPAL = grupo do nível (regra replicada); faixas e analogias rotuladas
COMPLEMENTARES, com n, episódios, IC95 e composição visíveis.

**Agente 6 — respostas de auditoria**: (3) o PACING já existia: reserveLadder sem estabilização =
tranche 0 ("F&G baixo não é confirmação suficiente") + teto mensal + parcelamento BEAR/dd≤−50 —
agora EXPOSTO (chip ESTABILIZAÇÃO Ativa/Pendente, legenda "atratividade ≠ garantia de fundo",
nota no Resumo). (2) motores BUY/PARCIAL/TOPO independentes por arquitetura (EXP-13; testes
REGRA 1–5). (5) carteira: fonte única documentada (avg = custo÷qtd inclui taxas; preço da
movimentação é o digitado, sem taxa — a divergência do usuário era exatamente a taxa);
patrimônio com fonte/timestamp. Simulador: separado em 1 Carteira atual / 2 Aportes futuros /
3 Consolidado + premissas (preço futuro, câmbio, cadência, sem taxas). Indicadores: MACD agora
"Momentum relativo ↑ (MACD > sinal)" com critério no about; RSI "Neutro (30–70)". On-chain já
exibia data de referência + cache ✓. Backtests (EXP-10 vs P1): comparação honesta no RELATORIO
§20 — vantagem FULL +8,4% BTC, OOS +0,6% (marginal), DEV: DCA puro ganha; mdd −70,1 vs −69,1;
leitura conservadora mantida (sem reotimização).

---

# CONTINUAÇÃO 7 — REDESIGN DE IDENTIDADE "MINERAL TERMINAL" (2026-12-19)

**Usuário**: identidade visual própria, terminal quantitativo × editorial financeira; zero mudança
de lógica; mobile primeiro; ícone próprio; 3 direções debatidas; não parecer template de IA.

**Debate de direção (3 conceitos, não variações de cor)**:
1. **GRID INSTITUCIONAL** (estilo relatório anual/Bloomberg E-paper): fundo marfim claro, serifas
   enormes, tabelas com hairlines — MÁXIMA originalidade editorial, mas (i) perde a leitura
   noturna crítica para acompanhar preço, (ii) risco de parecer "blog", (iii) contraste fraco para
   candles em telas pequenas. DESCARTADA como base.
2. **SWISS TERMINAL** (neutralidade suíça: branco/preto puro, vermelho único, grid ortodoxo,
   Helvetica-like): precisão máxima e zero clichê, mas (a) vermelho como acento colide com o
   verde/vermelho SEMÂNTICO de P&L (a cor perde informação), (b) frieza total desconecta do
   universo Bitcoin, (c) pouco espaço para a assinatura ₿. DESCARTADA como base.
3. **MINERAL TERMINAL** (escolhida): grafite mineral (#0C0D0F) + tinta marfim (#EAE6DB) + laranja
   Bitcoin como ÚNICO acento de marca (não decora: marca dados de acumulação/marca do app) +
   verde ácido (#A3E635) apenas para resultado positivo + vermelho mineral (#E5484D) semântico.
   Tipografia tripla: **Instrument Serif** (display editorial) × **JetBrains Mono** (dados) ×
   **Archivo** (corpo). Assinaturas gráficas: hairlines, **régua de tiques** (eixo de preço/blocos),
   **malha técnica** no hero, **ScoreBar em 20 blocos** (escassez/acumulação), **era de halving**
   como barra de ciclo. Mobile-first preservado (max-w-md, áreas de toque ≥44px).

**Implementação (zero lógica)**: globals.css (paleta + tokens + .kicker/.tick-rule/.grid-bg/
.flash) · ui.tsx (Card/Title/Badge/Stat/Btn/Field/Select/Sheet/Toggle/Progress/Empty/Segmented/
ScoreBar em blocos) · Shell (masthead editorial + nav mono com indicador) · Home = HERO editorial
(preço tabular + acumulado em laranja como protagonista + régua + era de halving) · PriceChart
(hairlines sólidas, EMA20 laranja, EMA50 marfim tracejada, tooltip mono) · manifest/ícone próprios
(₿ mineral gerado, 169 KB 512²). Fontes via @fontsource (build offline, sem Google no CI).
Resíduos da paleta antiga eliminados (fcd535/5b9cff/b37bff/hard-coded/accent). Verificação de
qualidade: nenhuma superfície com gradiente, rounded-3xl, bolha SaaS ou dourado genérico.
Testes 107/107 · tsc limpo · build OK. Auditorias visuais anteriores (§16–20) intactas.
