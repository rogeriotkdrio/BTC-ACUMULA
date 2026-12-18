#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-13 (missão coerência 2026-12-18/19) — CRITÉRIOS INDEPENDENTES de formação de topo.

O alerta estrutural antigo somava pontos POR drawdown profundo (40), idade do ciclo (25) e quebra
de regime (35) — o usuário vedou esses fatores como contribuição de venda, e razoável: dd/idade/
regime medem RISCO DE QUEDA ou posição no ciclo, não EVIDÊNCIA DE TOPO. Proxies independentes:

  DISTRIBUIÇÃO  — estrutura de rolagem perto das máximas: 3 fechamentos menores consecutivos
                  (lowerHighs proxy) e/ou quebra do fundo estrutural (close < fundo de 20d)
  EXAUSTÃO      — histograma MACD negativo e/ou divergência de topo (preço ≥ topo 60d, RSI < RSI do topo)
  ZONA DE PI    — SMA111 ≥ 0.95×2×SMA350 (zona que antecedeu topos de 2017 e 2021-04)
  Sentimento    — F&G ≥ 65/75 (contexto)

Pré-condição de zona (GATE, não fator): preço perto das máximas (dd_ATH > −25%). Fora dela o
score de topo é 0 por construção — nunca elevado por dd/idade/regime.

Validações pré-registradas:
  (a) alerta ANTIGO (idade>300 & dd>−25 & regime≠BULL): mediana de retorno futuro após o sinal;
  (b) alerta NOVO (gate + distribuição + exaustão): deve ter mediana futura MENOR ou IGUAL à do
      antigo (alerta mais seletivo = aponta regiões piores);
  (c) novos sinais nunca disparam em zonas de acumulação (FORTE/EXCEPCIONAL, dd≤−50) — trivial
      pelo gate, mas verificado;
  (d) dias com alerta antigo ATIVO DENTRO de zona de acumulação (dd≤−50): incoerência histórica
      do score antigo — quantificar.
"""
import json
import sys
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators  # noqa: E402

df = load()
ind = indicators(df)
c = df["close"]
fng = ind["fng"]
ema12 = c.ewm(span=12, adjust=False).mean()
ema26 = c.ewm(span=26, adjust=False).mean()
macd_line = ema12 - ema26
macd_hist = macd_line - macd_line.ewm(span=9, adjust=False).mean()
ind["macd_hist"] = macd_hist
rsi = ind["rsi"]
top60 = c.rolling(60).max()
ind["div_bear"] = (c >= top60 * 0.98) & (rsi < rsi.rolling(60).max() * 0.92)  # preço perto do topo 60d, RSI deprimido
falling3 = (c < c.shift(1)) & (c.shift(1) < c.shift(2)) & (c.shift(2) < c.shift(3))
low20 = c.rolling(20).min()
ind["distrib"] = falling3 & (c.shift(3) >= c.rolling(120).max() * 0.7)  # rolando perto de zona alta
ind["break20"] = c < low20.shift(1)
ind["pi_ok"] = ind["pi_ratio"] >= 0.95
ind["pi_strong"] = ind["pi_ratio"] >= 1.0

FUT = ind.loc["2012-01-01":]
pool = ind.loc["2012-01-01": ind.index[-46]]
for h in (180, 365):
    FUT[f"f{h}"] = (c.shift(-h) / c - 1) * 100

old_alert = (pool["halving_age"] > 300) & (pool["dd_ath"] > -25) & (pool["regime"] != "BULL")
new_gate = pool["dd_ath"] > -25
new_alert = new_gate & (pool["distrib"] | pool["break20"]) & ((pool["macd_hist"] < 0) | pool["div_bear"]) & (pool["pi_ok"] | pool["div_bear"] | (pool["fng"] >= 65))
contradiction_days = (pool["dd_ath"] <= -50) & (pool["halving_age"] > 300) & (pool["regime"] != "BULL")

def stats(mask, name):
    sub = FUT.loc[mask.reindex(FUT.index).fillna(False)]
    sub_oos = sub[sub.index >= "2018-01-01"]
    row = {"n": int(mask.sum()), "f180": round(float(sub["f180"].median()), 1) if len(sub) else None, "f365": round(float(sub["f365"].median()), 1) if len(sub) else None, "f180_oos": round(float(sub_oos["f180"].median()), 1) if len(sub_oos) else None, "f365_oos": round(float(sub_oos["f365"].median()), 1) if len(sub_oos) else None, "pos180_pct": round(float((sub["f180"] > 0).mean() * 100), 1) if len(sub) else None}
    print(f"{name:28s} n={row['n']:5d} f180 {row['f180']} | f365 {row['f365']} (OOS {row['f180_oos']}/{row['f365_oos']}) | pos180 {row['pos180_pct']}%")
    return row

print("=== EXP-13 — qualidade do alerta de topo (mediana de retorno FUTURO após o sinal) ===")
a_old = stats(old_alert, "alerta ANTIGO (dd/idade/regime)")
a_new = stats(new_alert, "alerta NOVO (distrib+exaustão)")
a_none = stats(~(old_alert | new_alert), "sem alerta (base)")
a_old_deep = stats((pool["dd_ath"] <= -50) & (pool["halving_age"] > 300) & (pool["regime"] != "BULL"), "score antigo em dd≤−50 (incoerente)")
n_contra = int(contradiction_days.sum())
new_in_accum = int((new_alert & (pool["dd_ath"] <= -50)).sum())
print(f"\ndias com score de topo ELEVADO pelo critério antigo dentro de zona de acumulação (dd≤−50): {n_contra}")
print(f"alerta NOVO em zona de acumulação (deve ser 0): {new_in_accum}")
b_ok = (a_new["f180"] or 0) <= (a_old["f180"] or 0) and (a_new["f365"] or 0) <= (a_old["f365"] or 0)
c_ok = new_in_accum == 0
print(f"\nverificação (b) novo ≤ antigo em mediana futura: {b_ok} · (c) nunca em zona de acumulação: {c_ok}")

snap = ind.iloc[-1]
snap_row = {"date": str(ind.index[-1].date()), "dd_ath": round(float(snap["dd_ath"]), 1), "gate_perto_maximas": bool(snap["dd_ath"] > -25), "distrib": bool(snap["distrib"]), "break20": bool(snap["break20"]), "macd_hist": round(float(snap["macd_hist"]), 1), "div_bear": bool(snap["div_bear"]), "pi_ratio": round(float(snap["pi_ratio"]), 3), "fng": None if np.isnan(snap["fng"]) else int(snap["fng"])}
print("\nSNAPSHOT:", json.dumps(snap_row, ensure_ascii=False))
json.dump({"old_alert": a_old, "new_alert": a_new, "sem_alerta": a_none, "old_in_deep_dd": a_old_deep, "contradiction_days": n_contra, "new_in_accum": new_in_accum, "b_ok": bool(b_ok), "c_ok": bool(c_ok), "snapshot": snap_row}, open("research/results/exp13_top.json", "w"), indent=1, ensure_ascii=False)
