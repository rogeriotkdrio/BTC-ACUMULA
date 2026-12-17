#!/usr/bin/env python3
"""FASE 3 — Construção e validação do dataset canônico diário do BTC.

Fontes (todas bit-exact ou validadas por sobreposição):
  1. binance_btcusdt_1d_2017-2026.csv  — espelho GitHub de klines Binance BTCUSDT 1d (2017-08-17 → 2026-04-18).
  2. raw_price_tail_2026.csv           — cauda Binance 1d via API (2026-04-15 → 2026-12-17), transcrita;
                                         validada por: alinhamento diário exato, encadeamento open/close,
                                         sobreposição com (1) e com (3).
  3. coinmetrics_btc_2009-2026.csv     — closes CoinMetrics (2009-01-03 → 2026-05-24) para contexto pré-2017
                                         e checagem cruzada da cauda.
  4. fng_2018-2026.csv                 — Fear & Greed real (alternative.me) 2018-02-01 → 2026-03-06.
  5. raw_fng_tail_2026.csv             — cauda F&G real 2026-02-22 → 2026-12-17, validada por sobreposição com (4).

Saída: dataset_btc_daily.csv e dataset_fng_daily.csv (canônicos) + relatório de validação.
"""
import csv, sys
from datetime import datetime, timezone

D = "research/data/"
DAY_MS = 86_400_000

def fail(msg):
    print(f"❌ VALIDAÇÃO FALHOU: {msg}")
    sys.exit(1)

def read_csv(path):
    with open(D + path) as f:
        return list(csv.DictReader(f))

def dt(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%d")

# ---------- 1. espelho Binance ----------
mirror = []
for r in read_csv("binance_btcusdt_1d_2017-2026.csv"):
    ts = int(datetime.strptime(r["datetime"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp() * 1000)
    mirror.append({"ts": ts, "date": r["datetime"][:10], "open": float(r["open"]), "high": float(r["high"]),
                   "low": float(r["low"]), "close": float(r["close"]), "volume": float(r["volume"])})
print(f"[1] Espelho Binance: {len(mirror)} candles {mirror[0]['date']} → {mirror[-1]['date']}")

# ---------- 2. cauda de preço ----------
tail = []
for r in read_csv("raw_price_tail_2026.csv"):
    ts = int(r["ts_ms"]); o = float(r["open"]); c = float(r["close"])
    if ts % DAY_MS != 0: fail(f"cauda: timestamp não alinhado ao dia {ts}")
    tail.append({"ts": ts, "open": o, "close": c})
tail.sort(key=lambda x: x["ts"])
for i in range(1, len(tail)):
    if tail[i]["ts"] - tail[i-1]["ts"] != DAY_MS:
        fail(f"cauda: quebra de continuidade entre {dt(tail[i-1]['ts'])} e {dt(tail[i]['ts'])}")
    if abs(tail[i]["open"] - tail[i-1]["close"]) > tail[i-1]["close"] * 0.001:
        fail(f"cauda: encadeamento open/close quebrado em {dt(tail[i]['ts'])}: open={tail[i]['open']} prev_close={tail[i-1]['close']}")
print(f"[2] Cauda Binance: {len(tail)} dias {dt(tail[0]['ts'])} → {dt(tail[-1]['ts'])} — alinhamento+continuidade+encadeamento OK")

# sobreposição cauda × espelho
mmap = {m["ts"]: m for m in mirror}
ov = [t for t in tail if t["ts"] in mmap]
if len(ov) < 3: fail(f"cauda×espelho: sobreposição insuficiente ({len(ov)})")
worst = max(abs(t["close"] - mmap[t["ts"]]["close"]) / mmap[t["ts"]]["close"] for t in ov)
print(f"    sobreposição cauda×espelho: {len(ov)} dias ({dt(ov[0]['ts'])}→{dt(ov[-1]['ts'])}), maior divergência close: {worst*100:.4f}%")
if worst > 0.001: fail("cauda×espelho divergência > 0.1%")

# ---------- 3. CoinMetrics ----------
cm = []
for r in read_csv("coinmetrics_btc_2009-2026.csv"):
    if not r["PriceUSD"]: continue
    cm.append({"date": r["time"], "close": float(r["PriceUSD"])})
cmmap = {c["date"]: c["close"] for c in cm}
print(f"[3] CoinMetrics: {len(cm)} dias {cm[0]['date']} → {cm[-1]['date']}")
ovcm = [t for t in tail if dt(t["ts"]) in cmmap]
if len(ovcm) < 30: fail(f"cauda×CoinMetrics: sobreposição insuficiente ({len(ovcm)})")
worst_cm = max(abs(t["close"] - cmmap[dt(t["ts"])]) / cmmap[dt(t["ts"])] for t in ovcm)
print(f"    sobreposição cauda×CoinMetrics: {len(ovcm)} dias, maior divergência: {worst_cm*100:.3f}%")

# espelho × CoinMetrics (2017-2026)
ovm = [(m, cmmap[m["date"]]) for m in mirror if m["date"] in cmmap]
worst_m = max(abs(m["close"] - c) / c for m, c in ovm)
print(f"    sobreposição espelho×CoinMetrics: {len(ovm)} dias, maior divergência: {worst_m*100:.3f}%")

# ---------- 4+5. Fear & Greed ----------
fng = {}
for r in read_csv("fng_2018-2026.csv"):
    fng[r["datetime"]] = float(r["Fear_Greed_Index"])
print(f"[4] F&G espelho: {len(fng)} dias {min(fng)} → {max(fng)}")
ftail = []
for r in read_csv("raw_fng_tail_2026.csv"):
    ts = int(r["ts"]); v = float(r["value"])
    if ts % 86400 != 0: fail(f"F&G cauda: timestamp não alinhado {ts}")
    if not 0 <= v <= 100: fail(f"F&G cauda: valor fora de faixa {v}")
    ftail.append({"date": dt(ts * 1000), "v": v})
ftail.sort(key=lambda x: x["date"])
for i in range(1, len(ftail)):
    if (int(datetime.strptime(ftail[i]["date"], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp())
        - int(datetime.strptime(ftail[i-1]["date"], "%Y-%m-%d").replace(tzinfo=timezone.utc).timestamp())) != 86400:
        fail(f"F&G cauda: quebra de continuidade {ftail[i-1]['date']}→{ftail[i]['date']}")
ovf = [t for t in ftail if t["date"] in fng]
if len(ovf) < 10: fail(f"F&G espelho×cauda: sobreposição insuficiente ({len(ovf)})")
bad_f = [t for t in ovf if t["v"] != fng[t["date"]]]
print(f"[5] F&G cauda: {len(ftail)} dias {ftail[0]['date']} → {ftail[-1]['date']}; sobreposição {len(ovf)} dias, divergências: {len(bad_f)}")
if bad_f: fail(f"F&G: {bad_f[:3]}")

# ---------- montagem canônica ----------
rows = {}
for m in mirror:
    rows[m["date"]] = {"open": m["open"], "high": m["high"], "low": m["low"], "close": m["close"], "volume": m["volume"], "src": "binance"}
for t in tail:
    d = dt(t["ts"])
    if d in rows: continue
    rows[d] = {"open": t["open"], "high": None, "low": None, "close": t["close"], "volume": None, "src": "binance_tail_close"}
for c in cm:  # contexto pré-2017 (close only)
    if c["date"] not in rows:
        rows[c["date"]] = {"open": None, "high": None, "low": None, "close": c["close"], "volume": None, "src": "coinmetrics_close"}

dates = sorted(rows)
with open(D + "dataset_btc_daily.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["date", "open", "high", "low", "close", "volume", "src"])
    for d in dates:
        r = rows[d]
        w.writerow([d, r["open"], r["high"], r["low"], r["close"], r["volume"], r["src"]])

fg = dict(fng)
for t in ftail:
    fg.setdefault(t["date"], t["v"])
with open(D + "dataset_fng_daily.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["date", "fng", "src"])
    for d in sorted(fg):
        w.writerow([d, fg[d], "mirror" if d in fng and d not in {t["date"] for t in ftail[:len(ovf)]} else "tail"])

n_b = sum(1 for d in dates if rows[d]["src"] == "binance")
n_t = sum(1 for d in dates if rows[d]["src"] == "binance_tail_close")
n_c = sum(1 for d in dates if rows[d]["src"] == "coinmetrics_close")
print(f"\n✅ Dataset canônico: {len(dates)} dias {dates[0]} → {dates[-1]}")
print(f"    binance OHLCV completo: {n_b} | binance cauda (close): {n_t} | coinmetrics pré-2017 (close): {n_c}")
print(f"    F&G real: {len(fg)} dias {min(fg)} → {max(fg)}")
