#!/usr/bin/env python3
"""FASE 4/5 — Backtest de políticas de portfólio com grid search + validação walk-forward.

Mecânica (sem lookahead):
  - decisão no fechamento do dia i (candle fechado); execução no fechamento de i;
  - aporte mensal no dia 5 (R$ 3.000); taxa+slippage 0.20% por perna;
  - vendas → reserva (BRL); reserva pode ser recomprada.

Políticas:
  A. DCA100                 — baseline: 100% do aporte compra imediato
  B. Zone                   — split mensal por score de oportunidade; reserva deployada em RSI<rsi_deploy
                              com regime BULL/TRANS
  C. Full                   — Zone + SELL PARCIAL (exaustão parabólica em bull avançado, com cooldown)
                              + SELL ESTRUTURAL (desrisco quando ciclo avançado + quebra + dd relevante)
                              + reentrada pós-desrisco (BULL recuperado ou RSI baixo)
Grid: parâmetros de C variados na janela DEV (2018-2022); robustos = platô; escolhido validado
      sem alteração na janela OOS (2023-2026) e FULL.
"""
import sys, json, itertools
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators

FEE = 0.0020


class Sim:
    def __init__(self, monthly=3000.0):
        self.monthly = monthly
        self.btc = 0.0
        self.invested = 0.0
        self.fees = 0.0
        self.n_buy = 0
        self.n_sell = 0
        self.tags = {}

    def buy(self, brl, price, tag):
        if brl <= 0 or price <= 0:
            return
        fee = brl * FEE
        self.fees += fee
        self.btc += (brl - fee) / price
        self.invested += brl
        self.n_buy += 1
        self.tags[tag] = self.tags.get(tag, 0) + 1

    def sell(self, frac, price, tag):
        if self.btc <= 0 or frac <= 0:
            return
        gross = self.btc * frac * price
        fee = gross * FEE
        self.fees += fee
        self.btc *= 1 - frac
        self.n_sell += 1
        self.tags[tag] = self.tags.get(tag, 0) + 1
        return gross - fee


def opportunity(r):
    parts = []
    if not np.isnan(r["fng"]):
        parts.append(float(np.clip((45 - r["fng"]) / 45, 0, 1)))
    if not np.isnan(r["rsi"]):
        parts.append(float(np.clip((50 - r["rsi"]) / 50, 0, 1)))
    return float(np.mean(parts)) if parts else 0.0


class DCA100:
    def aport(self, r, s, sim):
        return {"buy": sim.monthly, "reserve_add": 0.0}

    def check(self, r, s, sim):
        return {}


class Zone:
    def __init__(self, rsi_deploy=30, deploy_frac=0.5, min_imm=0.35):
        self.rsi_deploy = rsi_deploy
        self.deploy_frac = deploy_frac
        self.min_imm = min_imm

    def aport(self, r, s, sim):
        o = opportunity(r)
        imm = sim.monthly * (self.min_imm + (1 - self.min_imm) * o)
        return {"buy": imm, "reserve_add": sim.monthly - imm}

    def check(self, r, s, sim):
        tr = {}
        if s["reserve"] > 300 and r["regime"] in ("BULL", "TRANS") and r["rsi"] < self.rsi_deploy:
            tr["buy_brl"] = s["reserve"] * self.deploy_frac
            tr["tag"] = "dip"
        return tr


class Full(Zone):
    def __init__(self, rsi_deploy=30, deploy_frac=0.5, min_imm=0.35,
                 para_dist=22, para_rsi=74, para_age=300, para_frac=0.15, para_cd=45,
                 struct_age=450, struct_dd=-25, struct_keep=0.85, struct_cd=60,
                 rebuy_rsi=40, rebuy_frac=0.25):
        super().__init__(rsi_deploy, deploy_frac, min_imm)
        self.para = (para_dist, para_rsi, para_age, para_frac, para_cd)
        self.struct = (struct_age, struct_dd, struct_keep, struct_cd)
        self.rebuy = (rebuy_rsi, rebuy_frac)

    def check(self, r, s, sim):
        tr = super().check(r, s, sim)
        pdist, prsi, page, pfrac, pcd = self.para
        sage, sdd, keep, scd = self.struct
        rrsi, rfrac = self.rebuy
        # SELL PARCIAL — exaustão parabólica em bull (nunca em bear), com cooldown
        if (r["regime"] == "BULL" and r["halving_age"] > page
                and r["dist_e50"] > pdist and r["rsi"] > prsi
                and s["i"] - s.get("last_sell", -10**9) >= pcd):
            tr["sell_frac"] = pfrac
            tr["tag"] = "para"
            s["last_sell"] = s["i"]
        # SELL ESTRUTURAL — ciclo avançado + quebra de regime + drawdown já relevante
        if (r["halving_age"] > sage and r["dd_ath"] < sdd and r["regime"] != "BULL"
                and s["i"] - s.get("last_struct", -10**9) >= scd
                and s.get("struct_level", 0) < 3):
            frac = min((1 - keep), max(0.0, 1 - keep) if s.get("struct_level", 0) == 0 else (1 - keep))
            frac = 1 - keep if s.get("struct_level", 0) == 0 else max(0.10, (1 - keep) / 2)
            tr["sell_frac"] = frac
            tr["tag"] = "struct"
            s["struct_level"] = s.get("struct_level", 0) + 1
            s["last_struct"] = s["i"]
            s["struct_price"] = r["close"]
        # REENTRADA — desrisco rearma quando volta a BULL acima da EMA200, ou RSI baixo
        if s.get("struct_level", 0) > 0 and s["reserve"] > 300:
            back = r["regime"] == "BULL" and r["close"] > r["ema200"]
            dip = r["rsi"] < rrsi and r["regime"] != "BEAR"
            if back or dip:
                tr["buy_brl"] = s["reserve"] * rfrac
                tr["tag"] = "reentry"
        return tr


def run(ind, policy, start, end, monthly=3000.0):
    sub = ind.loc[start:end]
    sim = Sim(monthly)
    s = {"month": None, "reserve": 0.0, "i": -1, "last_sell": -10**9,
         "last_struct": -10**9, "struct_level": 0}
    equity, exposure = [], []
    for t, r in sub.iterrows():
        s["i"] += 1
        if t.day == 5 and s["month"] != (t.year, t.month):
            s["month"] = (t.year, t.month)
            a = policy.aport(r, s, sim)
            sim.buy(a["buy"], r["close"], "aporte")
            s["reserve"] += a["reserve_add"]
        tr = policy.check(r, s, sim)
        if tr.get("buy_brl"):
            amt = min(tr["buy_brl"], s["reserve"])
            if amt > 0:
                sim.buy(amt, r["close"], tr.get("tag", "buy"))
                s["reserve"] -= amt
        if tr.get("sell_frac"):
            net = sim.sell(tr["sell_frac"], r["close"], tr.get("tag", "sell"))
            s["reserve"] += net or 0.0
        eq = sim.btc * r["close"] + s["reserve"]
        equity.append(eq)
        exposure.append(sim.btc * r["close"] / eq if eq > 0 else 0.0)
    eq = pd.Series(equity, index=sub.index)
    exp = pd.Series(exposure, index=sub.index)
    return {
        "final_brl": eq.iloc[-1], "invested": sim.invested, "final_btc": sim.btc,
        "reserve": s["reserve"], "max_dd": (eq / eq.cummax() - 1).min() * 100,
        "ret_pct": (eq.iloc[-1] / sim.invested - 1) * 100 if sim.invested else 0.0,
        "n_buy": sim.n_buy, "n_sell": sim.n_sell, "exp_mean": exp.mean() * 100,
        "calmar": (eq.iloc[-1] / sim.invested) / abs((eq / eq.cummax() - 1).min()) if sim.invested else 0,
        "tags": sim.tags, "sim": sim, "equity": eq,
    }


DEV = ("2018-02-01", "2022-12-31")
OOS = ("2023-01-01", "2026-12-17")
FULL = ("2018-02-01", "2026-12-17")


def grid(dev=True):
    rows = []
    ind = indicators(load())
    base = run(ind, DCA100(), *DEV).copy() if dev else None
    for para_on, para_dist, para_rsi, para_frac, para_age in itertools.product(
            [False, True], [18, 22, 26], [72, 76], [0.10, 0.15], [200, 300]):
        if para_on is False and (para_dist, para_rsi, para_frac, para_age) != (18, 72, 0.10, 200):
            continue
        for struct_on, struct_keep, struct_age, struct_dd in itertools.product(
                [False, True], [0.7, 0.85], [300, 450], [-20, -30]):
            if struct_on is False and (struct_keep, struct_age, struct_dd) != (0.7, 300, -20):
                continue
            if not para_on and not struct_on:
                pol = Zone()
            else:
                pol = Full(para_dist=para_dist, para_rsi=para_rsi, para_frac=para_frac, para_age=para_age,
                           struct_age=struct_age, struct_dd=struct_dd, struct_keep=struct_keep)
            r = run(ind, pol, *DEV)
            rows.append({
                "para": para_on, "pdist": para_dist, "prsi": para_rsi, "pfrac": para_frac, "page": para_age,
                "struct": struct_on, "keep": struct_keep, "sage": struct_age, "sdd": struct_dd,
                "final_brl": r["final_brl"], "final_btc": r["final_btc"], "max_dd": r["max_dd"],
                "ret": r["ret_pct"], "calmar": r["calmar"], "n_sell": r["n_sell"], "tags": r["tags"],
            })
    return rows, base


def report_grid(rows, base):
    print(f"DEV baseline DCA100: final {base['final_brl']:,.0f} | BTC {base['final_btc']:.3f} | dd {base['max_dd']:.1f}% | calmar {base['calmar']:.1f}")
    print(f"{'para':<5}{'pdist':>6}{'prsi':>5}{'pfrac':>6}{'page':>5} {'struct':>7}{'keep':>6}{'sage':>5}{'sdd':>5} | {'final R$':>12} {'BTC':>7} {'dd%':>6} {'calmar':>7} {'nSell':>6}")
    for x in sorted(rows, key=lambda v: -v["calmar"])[:18]:
        print(f"{str(x['para']):<5}{x['pdist']:>6}{x['prsi']:>5}{x['pfrac']:>6}{x['page']:>5} "
              f"{str(x['struct']):>7}{x['keep']:>6}{x['sage']:>5}{x['sdd']:>5} | "
              f"{x['final_brl']:>12,.0f} {x['final_btc']:>7.3f} {x['max_dd']:>6.1f} {x['calmar']:>7.1f} {x['n_sell']:>6}")
    print("\n— piores 6 —")
    for x in sorted(rows, key=lambda v: v["calmar"])[:6]:
        print(f"para={x['para']} pdist={x['pdist']} struct={x['struct']} keep={x['keep']} sdd={x['sdd']} | final {x['final_brl']:,.0f} | dd {x['max_dd']:.1f}% | calmar {x['calmar']:.1f}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "grid"
    if cmd == "grid":
        rows, base = grid()
        report_grid(rows, base)
        with open("research/results/grid_dev.json", "w") as f:
            json.dump(rows, f, indent=2, default=str)
