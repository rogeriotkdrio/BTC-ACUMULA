#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-12 (missão continuidade 2026-12-18) — REBASE da camada BUY: atratividade de acumulação.

A camada BUY antiga (ACUMULA-1) era moldada por critérios de TENDÊNCIA: fator regime 30 pts que
zera em BEAR + rota única RSI<30 com BULL/TRANS (ou capitulação RSI≤25&dd≤−50). Resultado no
momento atual: BUY SCORE 29 / MONITORANDO enquanto o motor ACUMULA-2 classifica OPORTUNIDADE
EXCEPCIONAL — contradição apontada pelo usuário.

Parte A — o custo da dependência de confirmação: dias de janela pelo gate ANTIGO vs pelo gate NOVO
(níveis BOA/FORTE/EXCEPCIONAL), e qualidade das entradas (medianas de retorno futuro dos dias de
janela de cada gate; também como política de deploy da reserva no simulador).
Parte B — BUY SCORE rebasado (mapeamento validado dos níveis + moduladores com evidência):
  score = base[nível] + 5·estabilização + 3·capitulação + 2·vol≥80 − 10·euforia(F&G≥75 & distE50≥25)
  bases (finais, alinhadas por nível): ALERTA 10 · AGUARDAR 25 · NORMAL 45 · BOA 65 · FORTE 85 · EXCEPCIONAL 96
  Verificação pré-registrada: medianas f365 MONOTÔNICAS por faixa de score, FULL e OOS 2018+.
  O gate de COMPRA EXTRA continua = nível ≥ BOA com teto mensal (P2, já validado no EXP-10) —
  o score é DISPLAY/estados; nenhuma regra de decisão nova depende do score.
"""
import json
import sys
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators  # noqa: E402
from policy import Sim, run as sim_run  # noqa: E402

df = load()
ind = indicators(df)
c = df["close"]
ath = c.cummax()
ind["dur_ath"] = (ind.index - ind.index.to_series().where(c >= ath).ffill()).dt.days.astype(float)
ind["stabil"] = (ind["rsi"] > ind["rsi"].shift(1)) & (c > c.shift(1))
ind["roc7"] = c.pct_change(7) * 100
pool = ind.loc["2012-01-01": ind.index[-46]]
FUT = ind.loc["2012-01-01":]
for h in (180, 365):
    FUT[f"f{h}"] = (c.shift(-h) / c - 1) * 100

def level_row(r) -> str:
    dd = r["dd_ath"]
    stab = bool(r["stabil"])
    fng = r["fng"]
    d50 = r["dist_e50"]
    if dd <= -65 or (dd <= -60 and stab):
        return "EXCEPCIONAL"
    if dd <= -50:
        return "FORTE"
    if dd <= -40 and stab:
        return "BOA"
    if dd > -20 and d50 > 20 and (not np.isnan(fng) and fng >= 55):
        return "AGUARDAR_EXTRA"
    if (r["roc7"] <= -10 and r["vol30"] >= 85 and not stab) or (not np.isnan(fng) and fng >= 75 and d50 >= 25):
        return "ALERTA_RISCO"
    return "NORMAL"

BASE = {"ALERTA_RISCO": 10, "AGUARDAR_EXTRA": 25, "NORMAL": 45, "BOA": 65, "FORTE": 85, "EXCEPCIONAL": 96}

def buy_score(r, L) -> float:
    s = BASE[L]
    if bool(r["stabil"]):
        s += 5
    if r["rsi"] <= 25 and r["dd_ath"] <= -50:
        s += 3
    if r["vol30"] >= 80:
        s += 2
    if (not np.isnan(r["fng"]) and r["fng"] >= 75 and r["dist_e50"] >= 25):
        s -= 10
    return float(np.clip(s, 0, 100))

lvl = FUT.apply(lambda r: level_row(r), axis=1)
score = FUT.apply(lambda r: buy_score(r, level_row(r)), axis=1)

# ---------------------------------------------------------------- Parte A — gate antigo vs novo
old_gate = ((pool["regime"].isin(["BULL", "TRANS"])) & (pool["rsi"] < 30)) | ((pool["rsi"] <= 25) & (pool["dd_ath"] <= -50))
new_gate = lvl.reindex(pool.index).isin(["BOA", "FORTE", "EXCEPCIONAL"])
partA = {}
for name, m in [("gate_antigo", old_gate), ("gate_novo_niveis", new_gate)]:
    sub = FUT.loc[m.reindex(FUT.index).fillna(False)]
    sub_oos = sub[sub.index >= "2018-01-01"]
    partA[name] = {
        "dias_janela_full": int(m.sum()),
        "dias_janela_2018": int((m & (pool.index >= "2018-01-01")).sum()),
        "f180_mediana": round(float(sub["f180"].median()), 1) if len(sub) else None,
        "f365_mediana": round(float(sub["f365"].median()), 1) if len(sub) else None,
        "f365_mediana_oos": round(float(sub_oos["f365"].median()), 1) if len(sub_oos) else None,
        "f365_pos_pct": round(float((sub["f365"] > 0).mean() * 100), 1) if len(sub) else None,
    }
both = (old_gate & new_gate).sum(); only_old = (old_gate & ~new_gate).sum(); only_new = (~old_gate & new_gate).sum()
print("=== PARTE A — GATES ===")
print("antigo:", partA["gate_antigo"], "\nnovo:", partA["gate_novo_niveis"])
print(f"interseção {both} · só antigo {only_old} · só novo {only_new}")

# dias de janela que o gate antigo PEROEU por estar em BEAR (dd≤−40, RSI<30, regime BEAR)
missed = pool[(pool["rsi"] < 30) & (pool["dd_ath"] <= -40) & (pool["regime"] == "BEAR")]
missed_f365 = FUT.loc[missed.index, "f365"].dropna()
print(f"dias RSI<30 & dd≤−40 & BEAR (perdidos pelo gate antigo): {len(missed)} · mediana f365 {missed_f365.median():.1f}% · pos {((missed_f365>0).mean()*100):.1f}%")

# ---------------------------------------------------------------- Parte B — monotonicidade do score
buckets = [(0, 20), (20, 40), (40, 60), (60, 80), (80, 100.1)]
print("\n=== PARTE B — BUY SCORE rebasado (monotonicidade f365) ===")
calib = []
for lo, hi in buckets:
    m = (score >= lo) & (score < hi)
    mfull = m & (score.index <= pool.index[-1])
    sub = FUT.loc[mfull]
    sub_oos = FUT.loc[m & (FUT.index >= "2018-01-01")]
    row = {"faixa": f"{lo}-{hi}", "n": int(mfull.sum()), "f180": round(float(sub["f180"].median()), 1) if len(sub) else None, "f365": round(float(sub["f365"].median()), 1) if len(sub) else None, "f365_oos": round(float(sub_oos["f365"].median()), 1) if len(sub_oos) else None, "mdd180_med": None}
    calib.append(row)
    print(f"score {lo:>3}-{hi:<6} n={row['n']:5d} f180 {row['f180']} | f365 {row['f365']} (OOS {row['f365_oos']})")
meds = [x["f365"] for x in calib if x["f365"] is not None]
mono_full = all(meds[i] <= meds[i + 1] for i in range(len(meds) - 1))
meds_oos = [x["f365_oos"] for x in calib if x["f365_oos"] is not None]
mono_oos = all(meds_oos[i] <= meds_oos[i + 1] for i in range(len(meds_oos) - 1))
print(f"MONOTÔNICA FULL: {mono_full} · OOS: {mono_oos}")

# score no snapshot atual
snap = ind.iloc[-1]
snap_level = level_row(snap)
snap_score = buy_score(snap, snap_level)
print(f"\nSNAPSHOT {ind.index[-1].date()} nível {snap_level} · BUY SCORE novo {snap_score:.0f} (score antigo da camada: ver app)")

# ---------------------------------------------------------------- Parte C — deploy antigo vs novo no simulador
class ZoneReplica:
    def __init__(self, min_imm=0.35, rsi_deploy=30, deploy_frac=0.5, para=(26, 74, 250, 0.15, 45)):
        self.min_imm = min_imm
        self.rsi_deploy = rsi_deploy
        self.deploy_frac = deploy_frac
        self.para = para

    def aport(self, r, s, sim):
        o = float(np.clip((45 - r["fng"]) / 45, 0, 1)) if not np.isnan(r["fng"]) else 0.0
        o2 = float(np.clip((50 - r["rsi"]) / 50, 0, 1)) if not np.isnan(r["rsi"]) else 0.0
        score_ = (o + o2) / 2 if (o or o2) else 0.0
        imm = sim.monthly * (self.min_imm + (1 - self.min_imm) * score_)
        return {"buy": imm, "reserve_add": sim.monthly - imm}

    def check(self, r, s, sim):
        tr = {}
        if s["reserve"] > 300 and r["regime"] in ("BULL", "TRANS") and r["rsi"] < self.rsi_deploy:
            tr["buy_brl"] = s["reserve"] * self.deploy_frac
            tr["tag"] = "dip"
        pdist, prsi, page, pfrac, pcd = self.para
        if r["regime"] == "BULL" and r["halving_age"] > page and r["dist_e50"] > pdist and r["rsi"] > prsi and s["i"] - s.get("last_sell", -10**9) >= pcd:
            tr["sell_frac"] = pfrac
            tr["tag"] = "para"
            s["last_sell"] = s["i"]
        return tr

class DeployNew(ZoneReplica):
    """Gate antigo SUBSTITUÍDO pelo deploy por níveis (P2): FORTE/EXCEPCIONAL+stabil ou dd≤−65,
    tranche 25% da reserva com teto mensal. SELL PARCIAL igual."""
    def check(self, r, s, sim):
        tr = super().check(r, s, sim)
        L = level_row(r)
        gate = (L in ("FORTE", "EXCEPCIONAL") and bool(r["stabil"])) or r["dd_ath"] <= -65
        if gate and s["reserve"] > 300 and s.get("tranche_month") != (r.name.year, r.name.month):
            amt = min(s["reserve"] * 0.25, sim.monthly)
            tr["buy_brl"] = tr.get("buy_brl", 0) + amt
            s["tranche_month"] = (r.name.year, r.name.month)
            tr["tag"] = "dip+tranche" if tr.get("tag") == "dip" else "tranche"
        return tr

class DCA100:
    def aport(self, r, s, sim):
        return {"buy": sim.monthly, "reserve_add": 0.0}

    def check(self, r, s, sim):
        return {}

WINDOWS = {"DEV": ("2018-02-01", "2022-12-31"), "OOS": ("2023-01-01", "2026-12-17"), "FULL": ("2018-02-01", "2026-12-17"), "LONG": ("2012-01-01", "2026-12-17")}
res = {}
for pname, pol in [("P0_DCA100", DCA100()), ("deploy_antigo(P1)", ZoneReplica()), ("deploy_novo(niveis)", DeployNew())]:
    res[pname] = {}
    for wname, (a, b) in WINDOWS.items():
        r = sim_run(ind, pol, a, b, monthly=3000.0)
        res[pname][wname] = {"btc": round(float(r["final_btc"]), 3), "brl": round(float(r["final_brl"]), 0), "dd": round(float(r["max_dd"]), 1), "tags": r["tags"]}
print("\n=== PARTE C — DEPLOY ANTIGO vs NOVO (mesmo capital) ===")
for w in WINDOWS:
    print(f"-- {w} --")
    for pname in res:
        x = res[pname][w]
        print(f"{pname:22s} BTC {x['btc']:8.3f} dd {x['dd']:6.1f}% tags {x['tags']}")

out = {"gates": partA, "overlap": {"both": int(both), "only_old": int(only_old), "only_new": int(only_new)}, "missed_bear_days": {"n": int(len(missed)), "f365_mediana": round(float(missed_f365.median()), 1) if len(missed_f365) else None, "pos_pct": round(float((missed_f365 > 0).mean() * 100), 1) if len(missed_f365) else None}, "score_calibration": calib, "score_monotonic_full": bool(mono_full), "score_monotonic_oos": bool(mono_oos), "snapshot": {"date": str(ind.index[-1].date()), "level": snap_level, "buy_score_novo": round(snap_score, 0)}, "deploy": res}
json.dump(out, open("research/results/exp12_buy_rebase.json", "w"), indent=1, ensure_ascii=False, default=str)
