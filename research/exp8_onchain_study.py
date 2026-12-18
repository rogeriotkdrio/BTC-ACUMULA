#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-8 (comitê) — MVRV (CapMVRVCur, Coin Metrics) como CRITÉRIO hipotético de decisão.

Metodologia do comitê (mesma das 8 perguntas): antecedência dos sinais, taxa de
falsos alarmes, comparação com Buy & Hold na série completa E fora da amostra.

Critérios pré-registrados (2026-12-17, antes da execução):
  APROVADO como critério de decisão somente se TODOS:
    (a) antecedência ≥ 30 dias em ≥ 3 dos 5 topos de ciclo;
    (b) taxa de falsos alarmes ≤ 50% (episódio = falso alarme se drawdown máx.
        em 180d após o cruzamento < 30%);
    (c) estratégia banda (vende ≥2,5 / recompra ≤1,0) ≥ Buy & Hold no período
        completo E fora da amostra (2018+ e 2021+);
    (d) a banda não fica 100% fora do mercado por mais de 3 anos seguidos
        (sinal que nunca dispara não é critério útil).
  Caso contrário: REPROVADO → permanece CAMADA INFORMATIVA (contexto, não decisão).

Fonte: espelho GitHub oficial coinmetrics/data (community, csv/btc.csv, série
2010-07-18 → 2026-05-23). Execução local no sandbox — a série completa não é
obtível via fetch_page sem transcrição manual (vedada).
"""
import csv
import json
from datetime import date, timedelta

CSV = "/tmp/cmdata/csv/btc.csv"
SELL, BUY, FEE = 2.5, 1.0, 0.002
TOPS = ["2013-11-30", "2017-12-17", "2021-04-13", "2021-11-08", "2025-10-06"]

rows = []
for r in csv.DictReader(open(CSV)):
    if r["CapMVRVCur"] and r["PriceUSD"]:
        rows.append((date.fromisoformat(r["time"][:10]), float(r["CapMVRVCur"]), float(r["PriceUSD"])))
rows.sort()
by_day = {r[0]: r for r in rows}

# ---- 1) antecedência: 1º cruzamento NOVO de 2,5 dentro de 500d antes do topo
antecedence = {}
for t in TOPS:
    T = date.fromisoformat(t)
    first = None
    for d0, m, _p in rows:
        if T - timedelta(days=500) <= d0 <= T and m >= SELL:
            prior = [x[1] for x in rows if d0 - timedelta(days=90) <= x[0] < d0]
            if prior and max(prior) < SELL:  # cruzamento novo, não continuação
                first = d0
                break
    antecedence[t] = {"first_cross": first.isoformat() if first else None,
                      "days_before_top": (T - first).days if first else None,
                      "mvrv_at_top": by_day[T][1] if T in by_day else None}

# ---- 2) episódios ≥2,5 (tolerância de 3 dias para não fragmentar) e falsos alarmes
episodes, in_run, start, gap = [], False, None, 0
for d0, m, _p in rows:
    if m >= SELL:
        if not in_run:
            in_run, start = True, d0
        gap = 0
    elif in_run:
        gap += 1
        if gap > 3:
            episodes.append(start)
            in_run = False
if in_run:
    episodes.append(start)

alarms = []
for s in episodes:
    p0 = by_day[s][2]
    win = [r for r in rows if s <= r[0] <= s + timedelta(days=180)]
    if not win:
        continue
    mdd = min(r[2] for r in win) / p0 - 1
    alarms.append({"start": s.isoformat(), "mvrv_at_signal": by_day[s][1],
                   "maxDD_180d": round(mdd, 4), "maxUp_180d": round(max(r[2] for r in win) / p0 - 1, 4),
                   "true_alarm": mdd <= -0.30})

false_rate = 1 - sum(a["true_alarm"] for a in alarms) / len(alarms) if alarms else None

# ---- 3) banda vs Buy & Hold (US$ 10.000 iniciais, fee 0,2% por perna)
def band(partial: bool, from_date: date):
    usd, btc, exp = 10000.0, 0.0, 1.0  # exp: fração exposta ao BTC
    peak, mdd, curve = 0.0, 0.0, []
    for d0, m, p in rows:
        if d0 < from_date:
            continue
        if partial:
            if m >= SELL and exp == 1.0:
                usd += btc * 0.25 * p * (1 - FEE); btc *= 0.75; exp = 0.75
            elif m <= BUY and exp < 1.0:
                usd += usd * 0.0  # reserva permanece em USD
                btc += 0.0
                # recompra: usa 1/3 do caixa por vez até voltar a exposição cheia
                spend = min(usd, 0.5 * usd)
                btc += spend * (1 - FEE) / p; usd -= spend; exp = 1.0 if usd <= 0 else exp
                exp = 1.0
        else:
            if m >= SELL and exp == 1.0:
                usd += btc * p * (1 - FEE); btc = 0.0; exp = 0.0
            elif m <= BUY and exp == 0.0:
                btc += usd * (1 - FEE) / p; usd = 0.0; exp = 1.0
        v = usd + btc * p
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
        curve.append(v)
    return usd + btc * rows[-1][2] if d0 else 0.0, mdd, (usd, btc)

def bh(from_date: date):
    base = next(r for r in rows if r[0] >= from_date)
    return 10000.0 / base[2] * rows[-1][2]

FULL = date(2010, 7, 18); OOS18 = date(2018, 1, 1); OOS21 = date(2021, 1, 1)
res = {}
for name, fd in [("full", FULL), ("oos2018", OOS18), ("oos2021", OOS21)]:
    f_full, dd_full, _ = band(False, fd)
    f_part, dd_part, end_state = band(True, fd)
    b = bh(fd)
    res[name] = {"band_full": round(f_full, 2), "band_partial": round(f_part, 2),
                 "buy_hold": round(b, 2), "band_vs_bh_pct": round((f_full / b - 1) * 100, 1),
                 "partial_vs_bh_pct": round((f_part / b - 1) * 100, 1),
                 "band_maxDD": round(dd_full, 4), "bh_maxDD": None,
                 "final_state": {"usd": round(end_state[0], 2), "btc": round(end_state[1], 8)}}

# bh max dd
peak, bhdd = 0.0, 0.0
for d0, m, p in rows:
    if d0 < FULL:
        continue
    v = 10000.0 / next(r for r in rows if r[0] == next(x for x in rows if x[0] >= FULL)[0])[2] * p if False else None
# (cálculo direto simples)
base0 = rows[0][2]; peak = 0.0; bhdd = 0.0
for _d, _m, p in rows:
    v = 10000.0 / base0 * p
    peak = max(peak, v)
    bhdd = min(bhdd, v / peak - 1)
res["full"]["bh_maxDD"] = round(bhdd, 4)

# ---- 4) cobertura do sinal
days_above = sum(1 for r in rows if r[1] >= SELL)
last_above = max((r[0] for r in rows if r[1] >= SELL), default=None)
max_2025 = max(r[1] for r in rows if r[0] >= date(2025, 1, 1) and r[0] < date(2026, 1, 1))
longest_dry = 0; run = 0
for r in rows:
    if r[1] >= SELL:
        run = 0
    else:
        run += 1
        longest_dry = max(longest_dry, run)

# ---- veredito pré-registrado
a_ok = sum(1 for v in antecedence.values() if v["days_before_top"] is not None and v["days_before_top"] >= 30) >= 3
b_ok = false_rate is not None and false_rate <= 0.5
c_ok = res["full"]["band_vs_bh_pct"] >= 0 and res["oos2018"]["band_vs_bh_pct"] >= 0 and res["oos2021"]["band_vs_bh_pct"] >= 0
d_ok = longest_dry <= 3 * 365
verdict = "APROVADO" if (a_ok and b_ok and c_ok and d_ok) else "REPROVADO"

out = {
    "metric": "MVRV (CapMVRVCur, Coin Metrics community)", "threshold": SELL,
    "series": {"start": rows[0][0].isoformat(), "end": rows[-1][0].isoformat(), "days": len(rows)},
    "antecedence": antecedence,
    "episodes": {"count": len(episodes), "true_alarms": sum(a["true_alarm"] for a in alarms),
                 "false_alarm_rate": round(false_rate, 3) if false_rate is not None else None,
                 "detail": alarms},
    "band_vs_buyhold": res,
    "coverage": {"days_above_2.5": days_above, "frac_days": round(days_above / len(rows), 3),
                 "last_day_above_2.5": last_above.isoformat() if last_above else None,
                 "max_mvrv_2025": round(max_2025, 3), "longest_dry_days": longest_dry},
    "criteria": {"a_antecedencia": a_ok, "b_falsos_alarmes": b_ok, "c_vs_buyhold": c_ok, "d_cobertura": d_ok},
    "verdict": verdict,
}
json.dump(out, open("/home/user/BTC-ACUMULA/research/results/exp8_onchain.json", "w"), indent=1, ensure_ascii=False)

print("=== EXP-8 MVRV ≥ 2,5 ===")
print("série:", out["series"])
for t, v in antecedence.items():
    print(f"topo {t}: 1º cruzamento {v['first_cross']} ({v['days_before_top']}d antes) · MVRV no topo {v['mvrv_at_top']:.2f}" if v['mvrv_at_top'] else f"topo {t}: {v}")
print("episódios:", out["episodes"]["count"], "| verdadeiros:", out["episodes"]["true_alarms"], "| falsos:", out["episodes"]["false_alarm_rate"])
for k, v in res.items():
    print(f"{k}: banda {v['band_full']} · parcial {v['band_partial']} · B&H {v['buy_hold']} · banda vs B&H {v['band_vs_bh_pct']}% · dd banda {v['band_maxDD']}")
print("cobertura:", out["coverage"])
print("critérios:", out["criteria"], "→", verdict)
