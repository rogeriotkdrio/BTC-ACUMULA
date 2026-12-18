#!/usr/bin/env python3
"""ESTUDO — DCA como estratégia quantitativa de acumulação (orientação da auditoria, 2026-12-19).

Estrutura (separa as 3 situações do usuário):
  SIT. 1 — Aportes recorrentes (renda mensal): comparação dos 4 MODELOS com o MESMO capital.
  SIT. 2 — Capital disponível hoje: LUMP SUM vs parcelado (3/6/12 meses), por regime de entrada.
  SIT. 3 — DCA adaptativo: sinal de confirmação por evolução do F&G (7/14/30d).

Regras da auditoria incorporadas (A-D):
  A) o aporte-base NUNCA é cancelado por sinais; venda não interrompe aportes; queda não é
     automaticamente "oportunidade extraordinária"; aporte recorrente ≠ aporte extra.
  B) reserva com ESCADA por nível de queda, transfares EARMARKED por tier (−30/−40/−50/−60/−70),
     preservando tranches para quedas maiores; confirmada por estabilização OU F&G≤25 OU F&G
     subindo do medo; rearme quando o preço recupera > −30%.
  C) indicadores como confirmação (nunca oráculo): dd_ATH + dd recente (máx 90d) + RSI/F&G trend.
  D) métricas: BTC, custo total, custo médio, patrimônio, BTC por R$1.000 investido, reserva
     remanescente, drawdown máximo.

Mecânica comum: R$3.000/mês no dia 5, taxa 0,20%/perna, decisões em candle fechado, F&G defasado,
reserva contabilizada no patrimônio. Janelas: FULL 2018-2026, DEV 2018-22, OOS 2023-26.
"""
import sys, json
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators

FEE = 0.0020
BASE = 3000.0
START = "2018-02-01"
END = "2026-12-16"


def prep():
    df = indicators(load())
    c = df["close"]
    df["dd_ath"] = (c / c.cummax() - 1) * 100
    df["dd_90"] = (c / c.rolling(90).max() - 1) * 100
    e50, e200 = df["ema50"], df["ema200"]
    bull = (c > e200) & (e50 > e200) & (e200 > e200.shift(20))
    bear = (c < e200) & (e50 < e200) & (e200 < e200.shift(20))
    df["regime"] = np.where(bull, "BULL", np.where(bear, "BEAR", "TRANS"))
    df["stabil"] = (df["rsi"] > df["rsi"].shift(1)) & (c > c.shift(1))
    df["fng_lag"] = df["fng"].shift(1)
    for d in (7, 14, 30):
        df[f"fng_d{d}"] = df["fng"].diff(d)
    return df


# ---------------------------------------------------------------- SIT. 2 — lump sum
def lump_sum_study(df):
    print("=" * 104)
    print("SIT. 2 — CAPITAL DISPONÍVEL HOJE: LUMP SUM vs PARCELADO (R$36.000, horizonte 24 meses)")
    print("=" * 104)
    c = df["close"]
    rows = []
    months = pd.period_range("2011-02", "2024-12", freq="M")
    for p in months:
        t0 = p.to_timestamp("D") + pd.Timedelta(days=4)
        t0 = df.index[df.index.searchsorted(t0)]
        th = t0 + pd.Timedelta(days=730)
        if th > df.index[-1]:
            continue
        seg = df.loc[t0:th]
        if len(seg) < 400:
            continue
        lump = 36000.0 * (1 - FEE) / c.loc[t0]
        plans = {}
        for n in (3, 6, 12):
            btc = 0.0
            for k in range(n):
                tk = df.index[df.index.searchsorted(t0 + pd.Timedelta(days=30 * k))]
                if tk > th:
                    break
                btc += (36000.0 / n) * (1 - FEE) / c.loc[tk]
            plans[n] = btc
        dca24 = {n: (plans[n] * c.loc[th], lump * c.loc[th]) for n in plans}
        rows.append({
            "month": str(p), "regime": df.loc[t0, "regime"], "dd_ath": df.loc[t0, "dd_ath"],
            "lump_btc": lump, **{f"dca{n}_btc": plans[n] for n in plans},
            "lump_val": lump * c.loc[th], **{f"dca{n}_val": plans[n] * c.loc[th] for n in plans},
        })
    out = pd.DataFrame(rows)
    print(f"\njanelas avaliadas: {len(out)} (2011-2024, horizonte 24m)")
    print(f"{'plano':<12} {'BTC médio':>11} {'valor médio':>13} {'valor mediano':>14} {'vence lump':>11} {'vence parcelado':>16}")
    for n in (3, 6, 12):
        wins = (out["lump_btc"] <= out[f"dca{n}_btc"]).mean() * 100  # BTC adquirido: parcelado vence se preço sobe durante o parcelamento
        val_wins = (out[f"dca{n}_val"] > out["lump_val"]).mean() * 100
        print(f"parcelado {n:>2}m {out[f'dca{n}_btc'].mean():>11.4f} {out[f'dca{n}_val'].mean():>13,.0f} {out[f'dca{n}_val'].median():>14,.0f} {'—':>11} {val_wins:>15.0f}%")
    lump_val = out["lump_val"]
    print(f"{'lump sum':<12} {out['lump_btc'].mean():>11.4f} {lump_val.mean():>13,.0f} {lump_val.median():>14,.0f} {'100%':>11} {'—':>16}")
    print("\npor REGIME de entrada (valor mediano 24m; lump vs melhor parcelado):")
    for reg in ("BULL", "TRANS", "BEAR"):
        sub = out[out["regime"] == reg]
        if not len(sub):
            continue
        best = np.maximum.reduce([sub[f"dca{n}_val"] for n in (3, 6, 12)])
        print(f"  {reg:<7} n={len(sub):>3} | lump {sub['lump_val'].median():>11,.0f} | melhor parcelado {np.median(best):>11,.0f} | lump vence {(sub['lump_val'] >= best).mean()*100:>3.0f}%")
    return out


# ---------------------------------------------------------------- SIT. 1 — 4 modelos
class Sim:
    def __init__(self):
        self.btc = 0.0
        self.gross = 0.0
        self.invested = 0.0
        self.reserve = 0.0
        self.equity = []
        self.n_buy = 0

    def buy(self, brl, px):
        if brl <= 0:
            return
        self.btc += brl * (1 - FEE) / px
        self.gross += brl * (1 - FEE) / px
        self.invested += brl
        self.n_buy += 1

    def move_reserve(self, amt):
        self.reserve = max(0.0, self.reserve + amt)


TIERS = [-30.0, -40.0, -50.0, -60.0, -70.0]  # escada de profundidade (dd_ATH)


class Base:
    """Regra A: aporte-base nunca cancelado por sinais."""
    def aport(self, r, s, sim):
        raise NotImplementedError


class DcaTrad(Base):
    NAME = "1. DCA tradicional (100% imediato)"

    def aport(self, r, s, sim):
        return [("buy", BASE)]

    def check(self, r, s, sim):
        return None


class DcaDipLadder(Base):
    """Modelo 2 — DCA + Buy the Dip com reserva em ESCADA (regra B):
    70% imediato / 30% reserva; tranches de 20% DA RESERVA earmarked por tier de dd_ATH;
    exige confirmação (estabilização OU F&G≤25 OU F&G subindo do medo) + cooldown 30d;
    rearme dos tiers quando dd_ATH recupera > −30% (o ciclo pode repetir);
    nunca gasta a reserva toda numa queda (máx 1 tranche/mês)."""
    NAME = "2. DCA + Buy the Dip (reserva em escada)"

    def aport(self, r, s, sim):
        return [("buy", BASE * 0.7), ("res", BASE * 0.3)]

    def check(self, r, s, sim):
        f = r.get("fng_lag")
        confirm = bool(r["stabil"]) or (pd.notna(f) and f <= 25) or (pd.notna(f) and pd.notna(r.get("fng_d7")) and f <= 40 and r["fng_d7"] >= 0)
        if not confirm or sim.reserve < 1 or s["i"] - s.get("last_tr", -999) < 30:
            return None
        # tier atual: menor tier (mais raso) ainda não disparado NESTE episódio
        used = s.setdefault("used_tiers", [])
        tier = next((t for t in TIERS if t not in used and r["dd_ath"] <= t), None)
        if tier is None:
            # rearme: preço recuperou acima de −30% ⇒ limpa tiers usados
            if r["dd_ath"] > -30 and used:
                s["used_tiers"] = []
            return None
        used.append(tier)
        s["last_tr"] = s["i"]
        amt = sim.reserve * 0.20
        sim.move_reserve(-amt)
        return [("buy", amt)]


class DcaAdaptive(Base):
    """Modelo 3 — DCA adaptativo (escada de multiplicador por dd + tranche no medo, S4+S5 do §11)."""
    NAME = "3. DCA adaptativo (mult por dd + medo)"

    LADDER = [(-10, 0.6), (-20, 1.5), (-30, 2.0), (-40, 2.5), (-50, 3.0), (-60, 3.5), (-70, 4.0), (-101, 4.0)]

    def aport(self, r, s, sim):
        dd = r["dd_ath"]
        m = next((mm for t, mm in self.LADDER if dd > t), 4.0)
        want = BASE * m
        if m < 1:
            return [("buy", BASE * m), ("res", BASE - BASE * m)]
        extra_room = min(BASE * 2, sim.reserve)
        buy = min(want, BASE + extra_room)
        sim.move_reserve(-(buy - BASE))
        return [("buy", buy)]

    def check(self, r, s, sim):
        f = r.get("fng_lag")
        if pd.notna(f) and f <= 25 and sim.reserve > 0 and s["i"] - s.get("last_tr", -999) >= 30:
            s["last_tr"] = s["i"]
            amt = min(sim.reserve * 0.25, BASE)
            sim.move_reserve(-amt)
            return [("buy", amt)]
        return None


class DcaDynamicBudget(Base):
    """Modelo 4 — orçamento dinâmico: 60/40 reserva; escada com dd_ATH E dd recente (90d);
    em BULL, dip recente (dd_90 ≤ −15%) também libera tranche (queda de curto prazo)."""
    NAME = "4. DCA orçamento dinâmico (dd ATH + 90d)"

    def aport(self, r, s, sim):
        return [("buy", BASE * 0.6), ("res", BASE * 0.4)]

    def check(self, r, s, sim):
        f = r.get("fng_lag")
        confirm = bool(r["stabil"]) or (pd.notna(f) and f <= 25) or (pd.notna(f) and f <= 40 and pd.notna(r.get("fng_d7")) and r["fng_d7"] >= 0)
        if not confirm or sim.reserve < 1 or s["i"] - s.get("last_tr", -999) < 30:
            return None
        used = s.setdefault("used_tiers", [])
        tiers = TIERS + ([-15.0] if r["regime"] == "BULL" else [])
        tier = next((t for t in sorted(tiers, reverse=True) if t not in used and (r["dd_ath"] <= t or r["dd_90"] <= t)), None)
        if tier is None:
            if r["dd_ath"] > -30 and r["dd_90"] > -15 and used:
                s["used_tiers"] = []
            return None
        used.append(tier)
        s["last_tr"] = s["i"]
        amt = min(sim.reserve * 0.25, BASE)
        sim.move_reserve(-amt)
        return [("buy", amt)]


def run_model(df, start, end, model):
    sub = df.loc[start:end]
    sim = Sim()
    s = {"month": None, "i": -1, "last_tr": -999, "used_tiers": []}
    for t, r in sub.iterrows():
        s["i"] += 1
        if t.day == 5 and s["month"] != (t.year, t.month):
            s["month"] = (t.year, t.month)
            for kind, amt in model.aport(r, s, sim):
                if kind == "buy":
                    sim.buy(amt, r["close"])
                else:
                    sim.move_reserve(amt)
        acts = model.check(r, s, sim) or []
        for kind, amt in acts:
            if kind == "buy":
                sim.buy(amt, r["close"])
        sim.equity.append(sim.btc * r["close"] + sim.reserve)
    eq = pd.Series(sim.equity, index=sub.index)
    px = sub["close"].iloc[-1]
    return {
        "btc": sim.btc,
        "value": sim.btc * px + sim.reserve,
        "invested": sim.invested,
        "avg_cost": sim.invested / sim.gross if sim.gross else np.nan,
        "btc_per_1000": sim.btc / sim.invested * 1000 if sim.invested else np.nan,
        "max_dd": (eq / eq.cummax() - 1).min() * 100,
        "reserve": sim.reserve,
        "n_buy": sim.n_buy,
    }


def models_study(df):
    print("=" * 104)
    print(f"SIT. 1 — APORTES RECORRENTES: 4 modelos com o MESMO capital ({START} → {END})")
    print("=" * 104)
    models = [DcaTrad(), DcaDipLadder(), DcaAdaptive(), DcaDynamicBudget()]
    for wname, w0, w1 in [("FULL", START, END), ("DEV 2018-22", "2018-02-01", "2022-12-31"), ("OOS 2023-26", "2023-01-01", END)]:
        print(f"\n--- {wname} ---")
        print(f"{'modelo':<46} {'BTC':>9} {'R$ final':>12} {'custo méd':>11} {'BTC/R$1k':>9} {'dd%':>7} {'reserva':>10}")
        base = None
        for m in models:
            r = run_model(df, w0, w1, m)
            if base is None:
                base = r["btc"]
            d = (r["btc"] / base - 1) * 100
            print(f"{m.NAME:<46} {r['btc']:>9.4f} {r['value']:>12,.0f} {r['avg_cost']:>11,.0f} {r['btc_per_1000']:>9.6f} {r['max_dd']:>6.1f}% {r['reserve']:>10,.0f}  ({d:+.1f}%)")
    return


def fng_evolution_study(df):
    print("=" * 104)
    print("SIT. 3 — CONFIRMAÇÃO POR EVOLUÇÃO DO F&G (mediana 180d; só dias com dd_ATH ≤ −40%)")
    print("=" * 104)
    c = df["close"]
    fwd180 = (c.shift(-180) / c - 1) * 100
    deep = df["dd_ath"] <= -40
    conds = {
        "dd profundo (base)": deep,
        "+ F&G ≤ 25": deep & (df["fng_lag"] <= 25),
        "+ F&G ≤ 40 SUBINDO 7d (d7 ≥ 0)": deep & (df["fng_lag"] <= 40) & (df["fng_d7"] >= 0),
        "+ F&G ≤ 40 subindo 14d": deep & (df["fng_lag"] <= 40) & (df["fng_d14"] >= 0),
        "+ F&G ≤ 40 subindo 30d": deep & (df["fng_lag"] <= 40) & (df["fng_d30"] >= 0),
        "+ F&G ≤ 25 SUBINDO 7d": deep & (df["fng_lag"] <= 25) & (df["fng_d7"] >= 0),
    }
    for name, m in conds.items():
        v = fwd180[m].dropna()
        if len(v) < 10:
            print(f"{name:<40} n insuficiente ({len(v)})")
            continue
        print(f"{name:<40} n={len(v):>4} | mediana 180d {v.median():>+6.1f}% | %positivo {(v>0).mean()*100:>3.0f}%")
    return


if __name__ == "__main__":
    df = prep()
    fng_evolution_study(df)
    models_study(df)
    out = lump_sum_study(df)
    out.to_csv("research/results/dca_models_lumpsum.csv", index=False)
    json.dump({"note": "ver RELATORIO_FINAL.md §12"}, open("research/results/dca_models.json", "w"))
    print("\nsalvos: research/results/dca_models_lumpsum.csv")
