#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-17 (auditoria final, 2026-12-19) — Independência estatística das evidências exibidas.

Parte A — episódios × dias: para cada grupo citado na interface, conta EPISÓDIOS
(treinamos def: dias consecutivos do mesmo grupo = 1 episódio), mede duração média,
compara mediana de f365 por DIA × por PRIMEIRO DIA de episódio × por episódio (média
dos dias) e calcula IC bootstrap por BLOCOS (30 dias, 2.000 reamostragens) da mediana
diária. Responde: o que n=1.255 (etc.) realmente representa.

Parte B — replicação das analogias (métrica do APP: 7 dimensões, SEM MVRV): z-scores
no pool, distância ponderada ao snapshot do último dia do dataset, K=40; composição
profundidade do grupo selecionado e distribuição de f365 — explica por que a mediana
das analogias difere da estatística condicionada por profundidade.

Pré-registro: sem mudança de regras; métricas descritivas + IC. Sem lookahead (futuros
apenas como MÉTRICA). DEFINIÇÃO de estabilização = a do app (rsi>prev & close>prev).
"""
import json, sys
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators  # noqa: E402

rng = np.random.default_rng(17)
df = load()
ind = indicators(df)
c = df["close"]
pool = ind.loc["2012-01-01": ind.index[-46]]
FUT = ind.loc["2012-01-01":]
for h in (180, 365):
    FUT[f"f{h}"] = (c.shift(-h) / c - 1) * 100

stabil = (pool["rsi"] > pool["rsi"].shift(1)) & (c.reindex(pool.index) > c.reindex(pool.index).shift(1))
dd = pool["dd_ath"]

groups = {
    "dd60_estabil (classe +123,2% n=876)": (dd <= -60) & stabil,
    "dd60_sem_estabil (classe +119% n=1.255)": (dd <= -60) & ~stabil,
    "faixa_-70_-60 (+92,3%)": (dd > -70) & (dd <= -60),
    "forte_regra_app (n=435?)": (dd <= -50) & ~((dd <= -65) | ((dd <= -60) & stabil)),
    "excepcional_regra_app": (dd <= -65) | ((dd <= -60) & stabil),
    "boa_regra_app (-50..-40 & estabil)": (dd > -50) & (dd <= -40) & stabil,
}

def episodes(mask: pd.Series):
    idx = pool.index[mask.fillna(False)]
    eps, cur = [], [idx[0]] if len(idx) else []
    for a, b in zip(idx[:-1], idx[1:]):
        if (b - a).days == 1:
            cur.append(b)
        else:
            eps.append(cur); cur = [b]
    if cur: eps.append(cur)
    return eps

def block_bootstrap_ci(vals: np.ndarray, block=30, reps=2000):
    n = len(vals)
    if n < 60: return None
    nb = int(np.ceil(n / block))
    meds = []
    for _ in range(reps):
        starts = rng.integers(0, n - block + 1, size=nb)
        sample = np.concatenate([vals[s:s + block] for s in starts])[:n]
        meds.append(float(np.median(sample)))
    return [round(float(np.percentile(meds, 2.5)), 1), round(float(np.percentile(meds, 97.5)), 1)]

out = {}
print("=== EXP-17 PARTE A — episódios × dias + bootstrap por blocos (f365) ===")
for name, m in groups.items():
    mm = m.reindex(FUT.index).fillna(False)
    days = FUT.loc[mm, "f365"].dropna()
    eps = episodes(m)
    eps_first = [float(FUT.loc[e[0], "f365"]) for e in eps if pd.notna(FUT.loc[e[0], "f365"])]
    eps_med = [float(FUT.loc[e, "f365"].dropna().median()) for e in eps if FUT.loc[e, "f365"].dropna().size]
    g = {
        "n_dias_completo": int(len(days)),
        "mediana_dia": round(float(days.median()), 1) if len(days) else None,
        "pos_dia": round(float((days > 0).mean() * 100), 1) if len(days) else None,
        "n_oos": int((days.index >= "2018-01-01").sum()),
        "mediana_dia_oos": round(float(days[days.index >= "2018-01-01"].median()), 1) if (days.index >= "2018-01-01").sum() else None,
        "n_episodios": len(eps),
        "duracao_media_dias": round(float(np.mean([len(e) for e in eps])), 1) if eps else None,
        "mediana_primeiro_dia_ep": round(float(np.median(eps_first)), 1) if eps_first else None,
        "mediana_por_episodio": round(float(np.median(eps_med)), 1) if eps_med else None,
        "episodios_pos": round(100 * sum(1 for x in eps_med if x > 0) / len(eps_med), 1) if eps_med else None,
        "ic95_bootstrap_dia": block_bootstrap_ci(days.values),
    }
    out[name] = g
    print(f"{name}: {json.dumps(g, ensure_ascii=False)}")

# Parte B — analogias (métrica do APP: 7 dims, sem MVRV)
fng = pd.read_csv("research/data/dataset_fng_daily.csv", parse_dates=["date"]).set_index("date")["fng"]
full = ind.copy()
full["fng"] = fng.reindex(full.index)
full["dur_ath"] = (full.index - full.index.to_series().where(c >= c.cummax()).ffill()).dt.days.astype(float)
full["dist_e200"] = (c / full["ema200"] - 1) * 100
full["roc30"] = c.pct_change(30) * 100
rets = c.pct_change()
full["vol30"] = rets.rolling(30).std() * np.sqrt(365) * 100
full["f365"] = FUT["f365"].reindex(full.index)
DIMS = {"dd_ath": 2.0, "dur_ath": 1.5, "fng": 1.5, "dist_e200": 1.5, "rsi": 1.0, "roc30": 1.0, "vol30": 1.0}
snap_t = full.index[-1]  # dia ATUAL (2026-12-16) — candidatos vêm do pool (2012 → −45d)
snap = {d: float(full[d].iloc[-1]) for d in DIMS}
pool_end = ind.index[-46]
Pbase = full.loc["2012-01-01": pool_end]
valid = Pbase[list(DIMS)].notna().all(axis=1) & Pbase["f365"].notna()
P = Pbase.loc[valid]
Z = {}
for d in DIMS:
    mu, sd = P[d].mean(), P[d].std()
    Z[d] = (P[d] - mu) / sd
sz = {d: (snap[d] - P[d].mean()) / P[d].std() for d in DIMS}
W = np.array(list(DIMS.values()))
dz = np.stack([Z[d].values for d in DIMS], axis=1)
sv = np.array([sz[d] for d in DIMS])
dist = np.sqrt((((dz - sv) ** 2) * W).sum(axis=1) / W.sum())
P = P.assign(dist=dist).nsmallest(40, "dist")
comp = {
    "snapshot_data": str(snap_t.date()), "snapshot": {k: round(v, 1) for k, v in snap.items()},
    "k40_mediana_f365": round(float(P["f365"].median()), 1),
    "k40_media_f365": round(float(P["f365"].mean()), 1),
    "k40_pos_pct": round(float((P["f365"] > 0).mean() * 100), 1),
    "k40_p10": round(float(P["f365"].quantile(0.10)), 1), "k40_p90": round(float(P["f365"].quantile(0.90)), 1),
    "k40_min": round(float(P["f365"].min()), 1), "k40_max": round(float(P["f365"].max()), 1),
    "k40_com_dd_le_50": int((P["dd_ath"] <= -50).sum()), "k40_com_dd_le_30": int((P["dd_ath"] <= -30).sum()),
    "k40_mediana_f365_so_dd_le_50": round(float(P.loc[P["dd_ath"] <= -50, "f365"].median()), 1) if (P["dd_ath"] <= -50).sum() >= 3 else None,
    "k40_mediana_f365_dd_maior_-50": round(float(P.loc[P["dd_ath"] > -50, "f365"].median()), 1) if (P["dd_ath"] > -50).sum() >= 3 else None,
    "k40_dist_media": round(float(P["dist"].mean()), 2),
}
out["analogias_app_metric"] = comp
print("\n=== EXP-17 PARTE B — analogias (métrica do app) ===")
print(json.dumps(comp, ensure_ascii=False, indent=1))
json.dump(out, open("research/results/exp17_episodios.json", "w"), indent=1, ensure_ascii=False)
