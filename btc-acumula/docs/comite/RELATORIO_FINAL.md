# Relatório do comitê — testes EXP (gate de critérios on-chain)

**Propósito**: nenhuma métrica on-chain vira critério de decisão no app antes de passar pelo
teste histórico **EXP-8** e ter o resultado registrado aqui (aprovado ou rejeitado). Enquanto
o teste não aprovar — ou mesmo após aprovação, se o comitê não deliberar —, os valores on-chain
permanecem como **camada exclusivamente informativa** (`src/lib/market/onchain.ts`): nunca
disparam venda, nunca alteram a recomendação de compra integral, nunca cancelam o aporte-base.

**Metodologia EXP-8** (a mesma das 8 perguntas do comitê):

1. **Antecedência** — quantos dias antes de cada topo de ciclo o sinal dispara;
2. **Falsos alarmes** — fração de disparos seguidos de queda relevante (< 30% em 180d);
3. **Comparação com Buy & Hold** sobre a **série completa** e **fora da amostra** (OOS);
4. **Cobertura** — um critério que nunca dispara (ou que fica fora do mercado por anos) não é útil.

Critérios são **pré-registrados antes da execução** e os dados usados são séries completas
(sem transcrição manual — leitura programática do espelho oficial GitHub `coinmetrics/data`).

---

## EXP-8 nº 1 — MVRV ≥ 2,5 como critério de decisão (2026-12-18) → **REPROVADO**

Série: `CapMVRVCur` diária (Coin Metrics community, 2010-07-18 → 2026-05-23, 5.789 dias).
Estudo: `research/exp8_onchain_study.py` · resultados: `research/results/exp8_onchain.json`.

**a) Antecedência — 5/5 topos com aviso (✓):**

| Topo | 1º cruzamento ≥ 2,5 | Dias antes | MVRV no topo |
|---|---|---|---|
| 2013-11-30 | 2013-02-09 | 294 | 5,06 |
| 2017-12-17 | 2017-01-04 | 347 | 4,25 |
| 2021-04-13 | 2020-11-17 | 147 | 3,43 |
| 2021-11-08 | 2020-11-17 | 356 | 2,85 |
| 2025-10-06 | 2024-11-11 | 329 | **2,29** |

**b) Falsos alarmes (✗):** 22 episódios ≥ 2,5; apenas 7 seguidos de queda ≥ 30% em 180d →
**taxa de falsos alarmes 68,2%** (limite pré-registrado: ≤ 50%).

**c) vs Buy & Hold (✗)** — banda vende ≥ 2,5 / recompra ≤ 1,0 (fee 0,2%), US$ 10.000 iniciais:

| Período | Banda | Parcial (25%) | Buy & Hold | Banda vs B&H |
|---|---|---|---|---|
| Completo 2010→2026 | US$ 4,3 M | US$ 44,1 M | **US$ 8,93 B** | **−100,0%** |
| OOS 2018→2026 | US$ 264,7 k | US$ 112,9 k | US$ 56,9 k | **+365,1%** |
| OOS 2021→2026 | US$ 27,9 k | US$ 21,3 k | US$ 26,1 k | +6,9% |

**d) Cobertura (✓):** 17,9% dos dias ≥ 2,5; maior jejum 1.064 dias (< 3 anos).

**Veredito: REPROVADO** (reprovam b e c). Vender em MVRV ≥ 2,5 nos primeiros ciclos destruiu
o capital (−100% vs B&H). O desempenho OOS-2018 (+365%) é regime-dependente — funciona porque
evitou os ursos de 2021-22 e 2025-26 — e conflita com as regras do projeto (euforia nunca vende
sozinha; §11: vendas progressivas ≈ 0% em BTC; §12: reserva desviada custa −19,5% a −25%).
**MVRV permanece CAMADA INFORMATIVA.**

**Nota de regime (importante para o futuro):** a leitura de euforia está DECLINANDO ciclo a
ciclo — MVRV no topo: 5,06 → 4,25 → 3,43 → 2,85 → 2,29. O Kote Charts (metodologia NUPL)
registra o mesmo: "each cycle runs cooler than the last, so extremes may arrive at lower
values". Um limiar fixo tende a nunca mais disparar; se um dia voltar a ser testado, deve ser
com limiar adaptativo por ciclo, não fixo.

---

## Status das demais métricas on-chain

| Métrica | Fonte | Status EXP-8 | Uso no app |
|---|---|---|---|
| MVRV | Coin Metrics | **REPROVADO** (2026-12-18) | contexto |
| NUPL | BGeometrics | PENDENTE¹ | contexto |
| SOPR | BGeometrics | PENDENTE¹ | contexto |
| MVRV Z-Score | BGeometrics | PENDENTE¹ | contexto |
| Realized Price | BGeometrics | PENDENTE¹ | contexto |
| Hashrate / Dificuldade | mempool.space | NÃO SE APLICA² | contexto |

¹ Séries históricas completas não obtíveis no ambiente de estudo sem transcrição manual (vedada);
BGeometrics publica janela curta com atraso de 7 dias e limite de 15 req/dia.
² Métrica de segurança da rede; não é sinal de preço.

## Fontes e vedações

- **Coin Metrics Community API** — CC BY-NC 4.0, **atribuição obrigatória** (exibida no painel).
- **BGeometrics (bitcoin-data.com)** — 10 req/h e 15/dia ⇒ coleta no máximo 1×/dia, sempre do cache.
- **mempool.space** — pública, sem chave.
- **Kote Charts** — apenas referência de metodologia (fórmulas e limitações); dados exigem conta ⇒ não usados.
- **Descartados por vedação de serviços pagos**: Glassnode, CryptoQuant, IntoTheBlock.
