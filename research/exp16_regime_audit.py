#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-16 (auditoria da seção Regime de mercado, 2026-12-19) — fontes exatas de cada número
exibido na aba. Origem do erro: o texto citava "+38,6% fora dele" (nunca calculado; o
baseline_todos do EXP-14 inclui dias BEAR). Aqui: grupo FORA DO BEAR de verdade, composição
por ano do grupo raso (n=10), contagens OOS e verificação das demais citações.
"""
import json, sys
import numpy as np
sys.path.insert(0, "research")
from lab import load, indicators  # noqa: E402

df = load(); ind = indicators(df); c = df["close"]
pool = ind.loc["2012-01-01": ind.index[-46]]
FUT = ind.loc["2012-01-01":]
for h in (180, 365):
    FUT[f"f{h}"] = (c.shift(-h) / c - 1) * 100

def stats(m, h):
    sub = FUT.loc[m.reindex(FUT.index).fillna(False), f"f{h}"].dropna()
    oos = sub[sub.index >= "2018-01-01"]
    return {"n": int(len(sub)), "n_oos": int(len(oos)),
            f"f{h}": round(float(sub.median()), 1) if len(sub) else None,
            f"f{h}_oos": round(float(oos.median()), 1) if len(oos) else None,
            "pos": round(float((sub > 0).mean() * 100), 1) if len(sub) else None,
            "pos_oos": round(float((oos > 0).mean() * 100), 1) if len(oos) else None}

bear = pool["regime"] == "BEAR"
out = {
  "fora_do_bear": stats(~bear, 180),
  "bear_todo": stats(bear, 180),
  "rsi30_bear_dd_raso": stats(pool["rsi"] < 30, 365) and None,
}
m_raso = (pool["rsi"] < 30) & bear & (pool["dd_ath"] > -40)
m_prof = (pool["rsi"] < 30) & bear & (pool["dd_ath"] <= -40)
out["rsi30_bear_dd_raso"] = stats(m_raso, 365)
out["rsi30_bear_dd_profundo"] = stats(m_prof, 365)
out["raso_por_ano"] = {str(y): int(n) for y, n in pool.loc[m_raso].groupby(pool.loc[m_raso].index.year).size().items()}
out["profundo_por_ano"] = {str(y): int(n) for y, n in pool.loc[m_prof].groupby(pool.loc[m_prof].index.year).size().items()}
print(json.dumps(out, indent=1))
json.dump(out, open("research/results/exp16_regime_audit.json", "w"), indent=1)
