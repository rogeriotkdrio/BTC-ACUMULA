#!/usr/bin/env python3
"""ESTUDO — Acumulação em drawdowns profundos (pedido do usuário, 2026-12-18).

Pergunta central: "Considerando o histórico do Bitcoin, o preço atual, a profundidade
do drawdown e o capital disponível, qual estratégia tende a acumular mais BTC sem
assumir um risco desnecessário?"

Profundidade medida vs ATH corrente (cummax de fechamentos) — NÃO a janela de 365d,
que subestima quando o ATH tem mais de 1 ano (ex.: 2026-12: dd365 −54,6% vs ddATH −64,7%).

STUDY 1 — retorno futuro por profundidade (mediana, sem lookahead):
  buckets (0..-15..-30..-40..-50..-60..-70..-100) × condições: regime, RSI≤30,
  F&G≤25 (2018+), sinal de estabilização (RSI e fechamento virando pra cima).

STUDY 2 — 5 comportamentos com o MESMO capital (R$3.000/mês, dia 5, taxa 0,20%,
  mesma janela 2018-02→2026-12-16, reserva contabilizada no patrimônio final):
  S1 Vende 15% ao perder o regime BULL (só com dd raso > −25%; reentra no retorno do BULL)
  S2/S3 Mantém + DCA normal (= DCA100, baseline)
  S4 DCA progressivo por profundidade: escada ×(0,6 a 4,0) por dd_ATH, com teto de
     saque da reserva de 2×/mês (nunca consome a reserva numa única queda)
  S4b igual a S4 mas o EXTRA exige estabilização (RSI↑ e close↑) senão espera
  S5 Reserva de oportunidade: 60% imediato / 40% reserva; tranche de 25% da reserva
     quando F&G≤25 (cooldown 30d)
  S4+S5 combinação
Métrica prioritária: BTC acumulado; secundárias: custo médio, patrimônio final,
drawdown máximo e MAE90 das compras extras (risco de novas quedas).
"""
import sys, json
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators

FEE = 0.0020
END = "2026-12-16"


def prep():
    df = indicators(load())
    c = df["close"]
    df["dd_ath"] = (c / c.cummax() - 1) * 100
    e50, e200 = df["ema50"], df["ema200"]
    bull = (c > e200) & (e50 > e200) & (e200 > e200.shift(20))
    bear = (c < e200) & (e50 < e200) & (e200 < e200.shift(20))
    df["bull"] = bull
    df["bear"] = bear
    df["regime"] = np.where(bull, "BULL", np.where(bear, "BEAR", "TRANS"))
    df["stabil"] = (df["rsi"] > df["rsi"].shift(1)) & (c > c.shift(1))
    return df


def study1(df):
    print("=" * 100)
    print("STUDY 1 — retorno futuro (mediana) por profundidade de drawdown vs ATH")
    print("=" * 100)
    fwd = {h: (df["close"].shift(-h) / df["close"] - 1) * 100 for h in (30, 90, 180, 365)}
    buckets = [(-15, 0), (-30, -15), (-40, -30), (-50, -40), (-60, -50), (-70, -60), (-100, -70)]
    conds = [
        ("todos", pd.Series(True, index=df.index)),
        ("regime BULL", df["regime"] == "BULL"),
        ("regime TRANS", df["regime"] == "TRANS"),
        ("regime BEAR", df["regime"] == "BEAR"),
        ("RSI≤30", df["rsi"] <= 30),
        ("estabilização (RSI↑ & close↑)", df["stabil"]),
        ("F&G≤25 (2018+)", df["fng"] <= 25),
        ("F&G≤25 & estabilização", (df["fng"] <= 25) & df["stabil"]),
    ]
    rows = []
    for label, cond in conds:
        for lo, hi in buckets:
            m = cond & (df["dd_ath"] > lo) & (df["dd_ath"] <= hi)
            if m.sum() < 15:
                continue
            r = {h: fwd[h][m].dropna().median() for h in (30, 90, 180, 365)}
            rows.append({"cond": label, "bucket": f"({lo},{hi}]", "n": int(m.sum()), **{f"f{h}": round(r[h], 1) for h in (30, 90, 180, 365)}})
    out = pd.DataFrame(rows)
    print(out.to_string(index=False))
    return out


# ---------------- Sim genérico (mesmo capital; reserva contabilizada) ----------------
class Sim:
    def __init__(self):
        self.btc = 0.0
        self.gross_btc = 0.0  # btc total comprado (para custo médio, ignora vendas)
        self.invested = 0.0
        self.reserve = 0.0
        self.equity = []
        self.extra_deploys = []  # (px, brl) — compras além de 1x base
        self.n_buy = 0
        self.n_sell = 0

    def buy(self, brl, px, extra=False):
        if brl <= 0:
            return
        self.btc += (brl * (1 - FEE)) / px
        self.gross_btc += brl * (1 - FEE) / px
        self.invested += brl
        self.n_buy += 1
        if extra:
            self.extra_deploys.append((px, brl))

    def sell(self, frac, px):
        if self.btc <= 0 or frac <= 0:
            return 0.0
        gross = self.btc * frac * px
        net = gross * (1 - FEE)
        self.btc *= 1 - frac
        self.n_sell += 1
        return net


def run_strategy(df, start, end, strategy):
    sub = df.loc[start:end]
    sim = Sim()
    s = {"month": None, "last_sell": -999, "last_tranche": -999, "last_reentry": -999, "i": -1}
    prev_regime = None
    for t, r in sub.iterrows():
        s["i"] += 1
        day = strategy.aport(r, s, sim) if (t.day == 5 and s["month"] != (t.year, t.month)) else None
        if day:
            s["month"] = (t.year, t.month)
            for kind, amt in day:
                if kind == "buy":
                    sim.buy(amt, r["close"])
                elif kind == "reserve":
                    sim.reserve += amt
        acts = strategy.check(r, s, sim, prev_regime) or []
        for kind, amt in acts:
            if kind == "buy":
                sim.buy(amt, r["close"], extra=True)
            elif kind == "sell":
                net = sim.sell(amt, r["close"])
                sim.reserve += net
        prev_regime = r["regime"]
        sim.equity.append(sim.btc * r["close"] + sim.reserve)
    eq = pd.Series(sim.equity, index=sub.index)
    last_px = sub["close"].iloc[-1]
    # MAE 90d de CADA compra extra (preço do deploy → menor fechamento dos 90d seguintes)
    fmin = df["close"].shift(-89).rolling(90).min().shift(-89)
    maes = []
    for px, amt in sim.extra_deploys:
        i = (df["close"] - px).abs().idxmin()
        v = fmin.loc[i]
        if pd.notna(v):
            maes.append((v / px - 1) * 100)
    return {
        "btc": sim.btc,
        "invested": sim.invested,
        "value": sim.btc * last_px + sim.reserve,
        "reserve": sim.reserve,
        "avg_cost": sim.invested / sim.gross_btc if sim.gross_btc else np.nan,
        "max_dd": (eq / eq.cummax() - 1).min() * 100,
        "n_buy": sim.n_buy,
        "n_sell": sim.n_sell,
        "mae90_extra_med": float(np.median(maes)) if maes else np.nan,
        "n_extra": len(maes),
    }


class DCA100:
    NAME = "S2/S3 Mantém+DCA normal"

    def aport(self, r, s, sim):
        return [("buy", BASE)]

    def check(self, r, s, sim, prev):
        return None


class RegimeBreakSell(DCA100):
    NAME = "S1 Vende 15% ao perder BULL (dd raso) + reentra"

    def check(self, r, s, sim, prev):
        acts = []
        if prev == "BULL" and r["regime"] != "BULL" and s["i"] - s["last_sell"] >= 60 and r["dd_ath"] > -25:
            acts.append(("sell", 0.15))
            s["last_sell"] = s["i"]
        if prev not in (None, "BULL") and r["regime"] == "BULL" and sim.reserve > 0 and s["i"] - s["last_reentry"] >= 30:
            acts.append(("buy", sim.reserve * 0.5))
            sim.reserve *= 0.5
            s["last_reentry"] = s["i"]
        return acts


LADDER = [(-10, 0.6), (-20, 1.5), (-30, 2.0), (-40, 2.5), (-50, 3.0), (-60, 3.5), (-70, 4.0), (-101, 4.0)]


def ladder_mult(dd):
    for thr, m in LADDER:
        if dd > thr:
            return m
    return 4.0


class ProgressiveDD(DCA100):
    """Escada por profundidade; saque da reserva limitado a 2× base/mês; sobra do mês vai à reserva quando dd raso."""
    def __init__(self, require_stab=False):
        self.require_stab = require_stab
        self.NAME = "S4 DCA progressivo por dd (teto 2x/mes)" if not require_stab else "S4b progressivo + exige estabilizacao"

    def aport(self, r, s, sim):
        m = ladder_mult(r["dd_ath"])
        want = BASE * m
        if m < 1:
            buy = BASE * m
            return [("buy", buy), ("reserve", BASE - buy)]
        extra_room = min(BASE * 2, sim.reserve)  # teto: nunca drenar tudo de uma vez
        if self.require_stab and not bool(r["stabil"]):
            extra_room = 0
        buy = min(want, BASE + extra_room)
        draw = max(0.0, buy - BASE)
        sim.reserve -= draw
        return [("buy", buy)]


class FearReserve(DCA100):
    NAME = "S5 Reserva: 60/40 + tranche 25% no F&G≤25"

    def aport(self, r, s, sim):
        return [("buy", BASE * 0.6), ("reserve", BASE * 0.4)]

    def check(self, r, s, sim, prev):
        f = r.get("fng_lag")
        if pd.notna(f) and f <= 25 and sim.reserve > 0 and s["i"] - s["last_tranche"] >= 30:
            s["last_tranche"] = s["i"]
            amt = sim.reserve * 0.25
            sim.reserve -= amt  # tranche SAI da reserva (sem dinheiro criado)
            return [("buy", amt)]
        return None


class ProgressivePlusFear(ProgressiveDD):
    NAME = "S4+S5 progressivo + tranche no medo"

    def __init__(self):
        super().__init__(require_stab=False)

    def check(self, r, s, sim, prev):
        f = r.get("fng_lag")
        if pd.notna(f) and f <= 25 and sim.reserve > 0 and s["i"] - s["last_tranche"] >= 30:
            s["last_tranche"] = s["i"]
            amt = min(sim.reserve * 0.25, BASE)
            sim.reserve -= amt  # tranche SAI da reserva
            return [("buy", amt)]
        return None


BASE = 3000.0
START = "2018-02-01"  # F&G disponível; mesma janela para TODAS (justo)


def study2(df):
    print("=" * 100)
    print(f"STUDY 2 — MESMO capital (R$3k/mês dia 5, taxa 0,20%), janela {START} → {END}, reserva no patrimônio")
    print("=" * 100)
    dfe = df.copy()
    dfe["fng_lag"] = dfe["fng"].shift(1)
    strategies = [DCA100(), RegimeBreakSell(), ProgressiveDD(False), ProgressiveDD(True), FearReserve(), ProgressivePlusFear()]
    for wname, w0, w1 in [("FULL", START, END), ("DEV 2018-22", "2018-02-01", "2022-12-31"), ("OOS 2023-26", "2023-01-01", END)]:
        print(f"\n--- {wname} ---")
        print(f"{'estratégia':<44} {'BTC':>9} {'R$ final':>12} {'investido':>11} {'custo méd':>11} {'dd%':>7} {'reserva':>10} {'MAE90x':>8}")
        base_btc = None
        for st in strategies:
            r = run_strategy(dfe, w0, w1, st)
            if st.NAME.startswith("S2"):
                base_btc = r["btc"]
            delta = (r["btc"] / base_btc - 1) * 100 if base_btc else 0
            mae = f"{r['mae90_extra_med']:>7.1f}%" if pd.notna(r["mae90_extra_med"]) else "      —"
            print(f"{st.NAME:<44} {r['btc']:>9.4f} {r['value']:>12,.0f} {r['invested']:>11,.0f} {r['avg_cost']:>11,.0f} {r['max_dd']:>6.1f}% {r['reserve']:>10,.0f} {mae}  n_extra={r['n_extra']}" + (f"  ({delta:+.1f}% BTC)" if not st.NAME.startswith("S2") else "  (base)"))
    return


if __name__ == "__main__":
    df = prep()
    s1 = study1(df)
    study2(df)
