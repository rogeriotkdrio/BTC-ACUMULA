#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-10/EXP-11 (missão 2026-12-18) — MOTOR DE OPORTUNIDADE DE ACUMULAÇÃO + guard de venda.

Parte A — evidência de cada fator (mediana de retorno futuro ON vs OFF, FULL 2012+ e OOS 2018+).
Parte B — calibração dos NÍVEIS de oportunidade (exigência: mediana 365d MONOTÔNICA entre níveis,
          verificada em FULL e OOS; nenhum nível definido por F&G sozinho — estudo §12).
Parte C — backtest com o MESMO capital (R$3.000/mês, fee 0,2%, aporte dia 5):
          P0 DCA100 · P1 ACUMULA-1 (replica exata) · P2 +escada de níveis · P3 +mult adaptativo
          P4 P1+guard "não realizar em oportunidade BOA/FORTE/EXCEPCIONAL" (EXP-11).
Parte D — custo de oportunidade de esperar (usado no painel do app).
Critérios pré-registrados: adotar P2/P3/P4 somente se BTC final ≥ P1 em FULL **e** OOS, com dd
portfolio ≤ P1 + 2 p.p.; caso contrário, reportar honestamente e manter P1.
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
try:
    cm = pd.read_csv("/tmp/cmdata/csv/btc.csv", usecols=["time", "CapMVRVCur"], parse_dates=["time"]).set_index("time")
    mv = pd.to_numeric(cm["CapMVRVCur"], errors="coerce")
    mv.index = mv.index.normalize()
    ind["mvrv"] = mv.reindex(ind.index)
except Exception:
    ind["mvrv"] = np.nan
fmin_arr = np.full(len(c), np.nan)
arr = c.values
for i in range(len(arr)):
    j = min(len(arr), i + 181)
    if i + 1 < j:
        fmin_arr[i] = arr[i + 1 : j].min()
ind["mdd180"] = (fmin_arr / arr - 1) * 100
for h in (180, 365):
    ind[f"f{h}"] = (c.shift(-h) / c - 1) * 100

pool = ind.loc["2012-01-01": ind.index[-46]]
FUT = ind.loc["2012-01-01":]

# ---------------------------------------------------------------- Parte A — evidência de fatores
factors = {
    "dd≤−40": pool["dd_ath"] <= -40,
    "dd≤−50": pool["dd_ath"] <= -50,
    "dd≤−60": pool["dd_ath"] <= -60,
    "dd≤−65": pool["dd_ath"] <= -65,
    "estabilização": pool["stabil"],
    "dd≤−50 & estabil": (pool["dd_ath"] <= -50) & pool["stabil"],
    "dd≤−60 & estabil": (pool["dd_ath"] <= -60) & pool["stabil"],
    "capitulação RSI≤25": pool["rsi"] <= 25,
    "capitulação (RSI≤25&dd≤−50)": (pool["rsi"] <= 25) & (pool["dd_ath"] <= -50),
    "duração≥300d": pool["dur_ath"] >= 300,
    "dist_EMA200≤−25%": pool["dist_e200"] <= -25,
    "dist_EMA200≤−35%": pool["dist_e200"] <= -35,
    "vol30≥80% (capitulação vol)": pool["vol30"] >= 80,
    "roc30≤−25%": pool["roc30"] <= -25,
    "MVRV<1": pool["mvrv"] < 1,
    "F&G≤15": pool["fng"] <= 15,
    "F&G≤8": pool["fng"] <= 8,
    "regime BEAR": pool["regime"] == "BEAR",
}
fa = {}
for name, m in factors.items():
    row = {"n_on": int(m.sum())}
    for h in (180, 365):
        on = pool.loc[m, f"f{h}"].dropna()
        off = pool.loc[~m, f"f{h}"].dropna()
        oos_on = FUT.loc[FUT.index >= "2018-01-01"].loc[m.reindex(FUT.index).fillna(False), f"f{h}"].dropna()
        row[f"f{h}_on"] = round(float(on.median()), 1) if len(on) else None
        row[f"f{h}_off"] = round(float(off.median()), 1) if len(off) else None
        row[f"f{h}_on_oos"] = round(float(oos_on.median()), 1) if len(oos_on) else None
    mdd = pool.loc[m, "mdd180"].dropna()
    row["mdd180_on"] = round(float(mdd.median()), 1) if len(mdd) else None
    fa[name] = row
print("=== PARTE A — EVIDÊNCIA DE FATORES ===")
for k, v in fa.items():
    print(f"{k:32s} n={v['n_on']:5d} f180 {v['f180_on']} vs {v['f180_off']} | f365 {v['f365_on']} vs {v['f365_off']} (OOS on {v['f365_on_oos']}) | mdd {v['mdd180_on']}")

# ---------------------------------------------------------------- Parte B — níveis (calibração)
def level_row(r) -> str:
    dd = r["dd_ath"]
    stab = bool(r["stabil"])
    fng = r["fng"]
    d50 = r["dist_e50"]
    if dd <= -60 and stab:
        return "EXCEPCIONAL"
    if (dd <= -50 and stab) or ((r["rsi"] <= 25) and dd <= -50):
        return "FORTE"
    if dd <= -40 and stab:
        return "BOA"
    if dd > -20 and d50 > 20 and (not np.isnan(fng) and fng >= 55):
        return "AGUARDAR_EXTRA"
    if (r["roc7"] <= -10 and r["vol30"] >= 85 and not stab) or (not np.isnan(fng) and fng >= 75 and d50 >= 25):
        return "ALERTA_RISCO"
    return "NORMAL"

lvl = FUT.apply(level_row, axis=1)
order = ["ALERTA_RISCO", "AGUARDAR_EXTRA", "NORMAL", "BOA", "FORTE", "EXCEPCIONAL"]
print("\n=== PARTE B — NÍVEIS (mediana f180/f365/mdd180) ===")
calib = {}
full_slice = lvl.index <= pool.index[-1]
for L in order:
    m = (lvl == L)
    mfull = m & full_slice
    sub = FUT.loc[mfull]
    sub_oos = FUT.loc[m & (FUT.index >= "2018-01-01")]
    f180 = sub["f180"].dropna(); f365 = sub["f365"].dropna()
    f180o = sub_oos["f180"].dropna(); f365o = sub_oos["f365"].dropna()
    mdd = sub["mdd180"].dropna()
    calib[L] = {"n": int(mfull.sum()), "n_oos": int(m.sum()) - int(mfull.sum()), "f180": round(float(f180.median()), 1) if len(f180) else None, "f365": round(float(f365.median()), 1) if len(f365) else None, "f365_oos": round(float(f365o.median()), 1) if len(f365o) else None, "mdd180": round(float(mdd.median()), 1) if len(mdd) else None, "pos365_pct": round(float((f365 > 0).mean() * 100), 1) if len(f365) else None}
    print(f"{L:15s} n={calib[L]['n']:5d} f180 {calib[L]['f180']} | f365 {calib[L]['f365']} (OOS {calib[L]['f365_oos']}) | mdd {calib[L]['mdd180']} | pos365 {calib[L]['pos365_pct']}%")

# ---------------------------------------------------------------- Parte C — políticas
class ZoneReplica:
    """Replica ACUMULA-1 (research/policy.py Full com struct OFF e para 26/74/250/0.15/45)."""
    def __init__(self, min_imm=0.35, rsi_deploy=30, deploy_frac=0.5, para=(26, 74, 250, 0.15, 45)):
        self.min_imm = min_imm
        self.rsi_deploy = rsi_deploy
        self.deploy_frac = deploy_frac
        self.para = para

    def aport(self, r, s, sim):
        o = float(np.clip((45 - r["fng"]) / 45, 0, 1)) if not np.isnan(r["fng"]) else 0.0
        o2 = float(np.clip((50 - r["rsi"]) / 50, 0, 1)) if not np.isnan(r["rsi"]) else 0.0
        score = (o + o2) / 2 if (o or o2) else 0.0
        imm = sim.monthly * (self.min_imm + (1 - self.min_imm) * score)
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

class LadderLevels(ZoneReplica):
    """P2: ACUMULA-1 + tranches da escada liberadas por NÍVEL (FORTE com estabilização,
    EXCEPCIONAL direto em dd≤−65) — mantém regras: F&G nunca libera; teto mensal; 25% da reserva."""
    def __init__(self, **kw):
        super().__init__(**kw)
        self.tranche_cap = kw.get("monthly", 3000.0)

    def check(self, r, s, sim):
        tr = super().check(r, s, sim)
        L = level_row(r)
        deep65 = r["dd_ath"] <= -65
        gate = (L in ("FORTE", "EXCEPCIONAL") and bool(r["stabil"])) or deep65
        used = s.get("tranche_month", None)
        if gate and s["reserve"] > 300 and used != (r.name.year, r.name.month):
            amt = min(s["reserve"] * 0.25, self.tranche_cap)
            tr["buy_brl"] = tr.get("buy_brl", 0) + amt
            tr.setdefault("tag", "tranche")
            if "buy_brl" in tr and tr.get("tag") == "dip":
                tr["tag"] = "dip+tranche"
            s["tranche_month"] = (r.name.year, r.name.month)
        return tr

MULT = {"AGUARDAR_EXTRA": 0.6, "ALERTA_RISCO": 0.8, "NORMAL": 1.0, "BOA": 1.25, "FORTE": 1.5, "EXCEPCIONAL": 2.0}

class Adaptive(LadderLevels):
    """P3: P2 + multiplicador adaptativo do aporte por nível (autofinanciado: mult>1 saca da reserva)."""
    def aport(self, r, s, sim):
        L = level_row(r)
        m = MULT[L]
        base_buy = sim.monthly * min(m, 1.0)
        reserve_add = sim.monthly * max(0.0, 1 - m)
        extra = 0.0
        if m > 1.0:
            extra = sim.monthly * (m - 1)
            extra = min(extra, s["reserve"])
            s["reserve"] -= extra
        return {"buy": base_buy + extra, "reserve_add": reserve_add}

class SellGuard(ZoneReplica):
    """P4 (EXP-11): ACUMULA-1 com guard — SELL PARCIAL só quando nível ≤ NORMAL
    (nunca realizar em zona historicamente de acumulação)."""
    def check(self, r, s, sim):
        tr = super().check(r, s, sim)
        L = level_row(r)
        if tr.get("tag") == "para" and L in ("BOA", "FORTE", "EXCEPCIONAL"):
            del tr["sell_frac"]
            del tr["tag"]
            s["guard_blocked"] = s.get("guard_blocked", 0) + 1
        return tr

class AdaptiveGuard(Adaptive):
    """P5: P3 + guard de venda (nunca realizar em BOA/FORTE/EXCEPCIONAL)."""
    def check(self, r, s, sim):
        tr = Adaptive.check(self, r, s, sim)
        L = level_row(r)
        if tr.get("tag") == "para" and L in ("BOA", "FORTE", "EXCEPCIONAL"):
            del tr["sell_frac"]
            del tr["tag"]
            s["guard_blocked"] = s.get("guard_blocked", 0) + 1
        return tr

class DCA100:
    def aport(self, r, s, sim):
        return {"buy": sim.monthly, "reserve_add": 0.0}

    def check(self, r, s, sim):
        return {}

WINDOWS = {"DEV": ("2018-02-01", "2022-12-31"), "OOS": ("2023-01-01", "2026-12-17"), "FULL": ("2018-02-01", "2026-12-17"), "LONG": ("2012-01-01", "2026-12-17")}
POLICIES = {"P0_DCA100": DCA100(), "P1_ACUMULA1": ZoneReplica(), "P2_escada": LadderLevels(), "P3_adaptativo": Adaptive(), "P4_guard": SellGuard(), "P5_adapt_guard": AdaptiveGuard()}
res = {}
for pname, pol in POLICIES.items():
    res[pname] = {}
    for wname, (a, b) in WINDOWS.items():
        r = sim_run(ind, pol, a, b, monthly=3000.0)
        avg_price = r["invested"] / r["final_btc"] if r["final_btc"] > 0 else None
        res[pname][wname] = {"btc": round(float(r["final_btc"]), 3), "brl": round(float(r["final_brl"]), 0), "dd": round(float(r["max_dd"]), 1), "reserve": round(float(r["reserve"]), 0), "avg_price": round(avg_price, 0) if avg_price else None, "tags": r["tags"], "invested": round(float(r["invested"]), 0)}
print("\n=== PARTE C — POLÍTICAS (mesmo capital R$3k/mês) ===")
for w in WINDOWS:
    print(f"-- {w} --")
    for pname in POLICIES:
        x = res[pname][w]
        print(f"{pname:14s} BTC {x['btc']:8.3f} R$ {x['brl']:12,.0f} dd {x['dd']:6.1f}% reserva {x['reserve']:10,.0f} tags {x['tags']}")

# verificação de replicação P1
p1full = res["P1_ACUMULA1"]["FULL"]
replica_ok = abs(p1full["btc"] - 19.984) < 0.05
print(f"\nREPLICA P1 vs final_numbers (19.984): {p1full['btc']} → {'OK' if replica_ok else 'DIVERGE — inspecionar'}")

# ---------------------------------------------------------------- veredicto pré-registrado
verdict = {"P2_escada": None, "P3_adaptativo": None, "P4_guard": None, "P5_adapt_guard": None}
for p in verdict:
    ok_full = res[p]["FULL"]["btc"] >= res["P1_ACUMULA1"]["FULL"]["btc"]
    ok_oos = res[p]["OOS"]["btc"] >= res["P1_ACUMULA1"]["OOS"]["btc"]
    ok_dd = res[p]["FULL"]["dd"] >= res["P1_ACUMULA1"]["FULL"]["dd"] - 2.0
    verdict[p] = {"full_ok": ok_full, "oos_ok": ok_oos, "dd_ok": ok_dd, "adotar": ok_full and ok_oos and ok_dd, "dd_delta_pp": round(res[p]["FULL"]["dd"] - res["P1_ACUMULA1"]["FULL"]["dd"], 1)}
print("\n=== VEREDICTO (critério pré-registrado) ===")
print(json.dumps(verdict, indent=1))

out = {"fatores": fa, "niveis_calibracao": calib, "ordem_niveis": order, "mult_adaptativo": MULT, "politicas": res, "replica_p1_ok": bool(replica_ok), "veredicto": verdict, "snapshot_date": str(ind.index[-1].date())}
json.dump(out, open("research/results/exp10_engine.json", "w"), indent=1, ensure_ascii=False, default=str)
