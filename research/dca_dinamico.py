#!/usr/bin/env python3
"""ESTUDO — DCA Puro vs DCA Dinâmico (Medo & Ganância).

Motivação: análises divulgadas no TradingView (US$100/semana, 2018-2023) relatam
ROI 124,8% no DCA fixo vs 140,1%-184,2% ajustando o aporte pelo F&G (comprar mais
no medo extremo, menos na ganância). Este script REPLICA com dados validados
(dataset canônico Binance + F&G real) e testa várias escalas, com honestidade:
  - decisão usa F&G do dia ANTERIOR (sem lookahead);
  - execução no fechamento do dia; taxa 0,20% por perna;
  - orçamento fixo (R$3.000/mês ou US$100/semana): multiplicador < 1 devolve o resto
    à RESERVA; multiplicador > 1 saca da reserva; reserva não rende;
  - comparação justa: valor final = BTC×preço_final + reserva (dinheiro parado conta);
    ROI reportado sobre o investido, mas o julgamento usa valor final e BTC.

REGRAS DE DECISÃO PRÉ-REGISTRADAS (antes de rodar):
  implementar no app somente se (a) a MAIORIA das escalas vencer o DCA fixo em
  VALOR FINAL e BTC na janela FULL; (b) não for pior na OOS; (c) replicar a direção
  da alegação na janela 2018-2023 semanal.
"""
import sys
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load

FEE = 0.0020


def bands_step_tv(fng):
    # escala "clássica" dos estudos divulgados
    if fng <= 24: return 2.0
    if fng <= 44: return 1.5
    if fng <= 54: return 1.0
    if fng <= 74: return 0.75
    return 0.5


def bands_step_agg(fng):
    if fng <= 24: return 3.0
    if fng <= 44: return 1.75
    if fng <= 54: return 1.0
    if fng <= 74: return 0.5
    return 0.25


def linear(fng):
    return float(np.clip(2 - fng / 50, 0.25, 2.0))


def linear_soft(fng):
    return float(np.clip(1.5 - fng / 100, 0.5, 1.5))


def fear_only(fng):
    return 2.0 if fng <= 24 else 1.0


def defer_only(fng):
    return 0.5 if fng >= 75 else 1.0


def step_tv_bear_guard(fng, bear):
    m = bands_step_tv(fng)
    if bear and m > 1.0:
        m = 1.0  # não reforça compra em bear (study2: F&G baixo sozinho é ruim)
    return m


SCHEDULES = {
    "fixed": lambda fng, bear=False: 1.0,
    "step_tv": lambda fng, bear=False: bands_step_tv(fng),
    "step_agg": lambda fng, bear=False: bands_step_agg(fng),
    "linear": lambda fng, bear=False: linear(fng),
    "linear_soft": lambda fng, bear=False: linear_soft(fng),
    "fear_only": lambda fng, bear=False: fear_only(fng),
    "defer_only": lambda fng, bear=False: defer_only(fng),
    "step_tv_guard": lambda fng, bear=False: step_tv_bear_guard(fng, bear),
}


def run_dynamic(df, start, end, base, freq, sched, fng_shift=1):
    sub = df.loc[start:end].copy()
    fng_lag = sub["fng"].shift(fng_shift)
    bear = sub["close"] < sub["close"].ewm(span=200, adjust=False).mean()
    # regime com confirmação simples (EMA200 + EMA50<EMA200) para o bear_guard
    e200 = sub["close"].ewm(span=200, adjust=False).mean()
    e50 = sub["close"].ewm(span=50, adjust=False).mean()
    bear = (sub["close"] < e200) & (e50 < e200)

    btc = 0.0
    reserve = 0.0
    invested = 0.0
    fees = 0.0
    equity = []
    spent_curve = []
    if freq == "weekly":
        # primeiro Monday >= start
        dates = sub.index[sub.index.dayofweek == 0]
    else:
        dates = sub.index[sub.index.day == 5]
    buy_dates = set(dates)
    for t, r in sub.iterrows():
        px = r["close"]
        if t in buy_dates:
            f = fng_lag.get(t, np.nan)
            m = sched(f, bear.get(t, False)) if np.isfinite(f) else 1.0
            want = base * m
            fresh = base  # orçamento novo do período
            if want <= fresh:
                spend = want
                reserve += fresh - want  # sobra vai à reserva
            else:
                draw = min(want - fresh, reserve)
                spend = fresh + draw
                reserve -= draw
            if spend > 0:
                fee = spend * FEE
                fees += fee
                btc += (spend - fee) / px
                invested += spend
        equity.append(btc * px + reserve)
        spent_curve.append(invested)
    eq = pd.Series(equity, index=sub.index)
    last_px = sub["close"].iloc[-1]
    return {
        "final_value": eq.iloc[-1],
        "final_btc": btc,
        "reserve": reserve,
        "invested": invested,
        "fees": fees,
        "roi_pct": (eq.iloc[-1] / invested - 1) * 100 if invested else 0,
        "max_dd": (eq / eq.cummax() - 1).min() * 100,
        "n_periods": len(buy_dates),
        "equity": eq,
    }


def window_report(df, name, start, end, base, freq):
    print(f"\n== {name} | {'semanal' if freq=='weekly' else 'mensal'} base {base} | {start} → {end} ==")
    print(f"{'escala':<13} {'valor final':>13} {'BTC final':>10} {'investido':>12} {'reserva':>10} {'ROI%':>8} {'dd%':>7} {'vs fixed':>9}")
    base_res = None
    rows = []
    for sname, fn in SCHEDULES.items():
        r = run_dynamic(df, start, end, base, freq, fn)
        rows.append((sname, r))
        if sname == "fixed":
            base_res = r
    for sname, r in rows:
        delta = (r["final_value"] / base_res["final_value"] - 1) * 100
        print(f"{sname:<13} {r['final_value']:>13,.0f} {r['final_btc']:>10.4f} {r['invested']:>12,.0f} {r['reserve']:>10,.0f} {r['roi_pct']:>7.1f}% {r['max_dd']:>6.1f}% {delta:>+8.1f}%")
    wins_value = sum(1 for _, r in rows if r["final_value"] > base_res["final_value"])
    wins_btc = sum(1 for _, r in rows if r["final_btc"] > base_res["final_btc"])
    print(f"  → vencem fixed em VALOR FINAL: {wins_value}/{len(rows)} | em BTC: {wins_btc}/{len(rows)}")
    return rows


def main():
    df = load()
    # TV replication: US$100/semana 2018-2023 (preço USDT; base "100")
    window_report(df, "Replicação TV", "2018-01-01", "2023-12-31", 100.0, "weekly")
    # Mesma janela em mecânica mensal R$3k
    window_report(df, "Mensal 2018-2023", "2018-02-01", "2023-12-31", 3000.0, "monthly")
    # FULL com dados validados (até 2026-12-16)
    window_report(df, "FULL 2018-2026", "2018-02-01", "2026-12-16", 3000.0, "monthly")
    # OOS
    window_report(df, "OOS 2023-2026", "2023-01-01", "2026-12-16", 3000.0, "monthly")


if __name__ == "__main__":
    main()
