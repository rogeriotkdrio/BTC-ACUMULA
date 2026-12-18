#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-14 (missão hierarquia regime × oportunidade, 2026-12-19) — teste da hipótese
"RSI<30 em BEAR não tem vantagem estatística" (frase exibida na aba Regime de mercado).

Pré-registro: comparar mediana e % positivos de retorno futuro (7/30/90/180/365d) entre:
  A) RSI<30 & BEAR (todo o grupo)  vs  baseline (todos os dias);
  B) RSI<30 & BEAR & dd_ATH≤−40 (queda profunda) vs  RSI<30 & BEAR & dd_ATH>−40 (dip raso em bear);
  C) RSI<30 & BULL/TRANS (dip clássico) — referência.
Veredicto: a frase genérica é REFUTADA se (A) não for pior que o baseline em 180/365d;
é PARCIALMENTE VERDADEIRA se só o dip RASO em bear for ruim (→ texto precisa da nuance).
Separar FULL e OOS 2018+. Sem lookahead; retornos futuros = métrica, não feature.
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
pool = ind.loc["2012-01-01": ind.index[-46]]
FUT = ind.loc["2012-01-01":]
for h in (7, 30, 90, 180, 365):
    FUT[f"f{h}"] = (c.shift(-h) / c - 1) * 100

rsi30 = pool["rsi"] < 30
bear = pool["regime"] == "BEAR"
deep = pool["dd_ath"] <= -40
groups = {
    "baseline_todos": pd.Series(True, index=pool.index),
    "rsi30_bull_trans": rsi30 & (pool["regime"].isin(["BULL", "TRANS"])),
    "rsi30_bear_todo": rsi30 & bear,
    "rsi30_bear_dd_profundo": rsi30 & bear & deep,
    "rsi30_bear_dd_raso": rsi30 & bear & ~deep,
    "bear_todo": bear,
}
out = {}
print("=== EXP-14 — RSI<30 em BEAR: mediana de retorno futuro (FULL 2012+ / OOS 2018+) ===")
for name, m in groups.items():
    row = {"n": int(m.sum())}
    for h in (7, 30, 90, 180, 365):
        sub = FUT.loc[m.reindex(FUT.index).fillna(False), f"f{h}"].dropna()
        sub_oos = FUT.loc[(m.reindex(FUT.index).fillna(False)) & (FUT.index >= "2018-01-01"), f"f{h}"].dropna()
        row[f"f{h}"] = round(float(sub.median()), 1) if len(sub) else None
        row[f"f{h}_pos"] = round(float((sub > 0).mean() * 100), 1) if len(sub) else None
        row[f"f{h}_oos"] = round(float(sub_oos.median()), 1) if len(sub_oos) else None
    out[name] = row
    print(f"{name:26s} n={row['n']:5d} | " + " · ".join(f"{h}d {row[f'f{h}']} ({row[f'f{h}_pos']}%)" for h in (7, 30, 90, 180, 365)))

base = out["baseline_todos"]
a_refuted = out["rsi30_bear_todo"]["f180"] >= base["f180"] and out["rsi30_bear_todo"]["f365"] >= base["f365"]
b_nuance = (out["rsi30_bear_dd_profundo"]["f365"] or 0) >= (out["rsi30_bear_dd_raso"]["f365"] or 0)
print(f"\n(A) frase genérica REFUTADA (RSI<30&BEAR ≥ baseline em 180 e 365d): {a_refuted}")
print(f"(B) nuance dd profundo ≥ dd raso dentro de BEAR+RSI<30: {b_nuance}")
print(f"deep: f365 {out['rsi30_bear_dd_profundo']['f365']} ({out['rsi30_bear_dd_profundo']['f365_pos']}% pos) vs raso: {out['rsi30_bear_dd_raso']['f365']} ({out['rsi30_bear_dd_raso']['f365_pos']}% pos)")
json.dump(out | {"a_refutada": bool(a_refuted), "b_nuance": bool(b_nuance)}, open("research/results/exp14_rsi_bear.json", "w"), indent=1, ensure_ascii=False)
