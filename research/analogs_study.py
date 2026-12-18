#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EXP-9 (missão 2026-12-18) — BANCO DE ANALOGIAS HISTÓRICAS do BTC ACUMULA.

Pergunta central: o momento atual (2026-12-16) tem características historicamente
associadas a boas regiões de acumulação? Quais situações do passado se assemelham —
considerando SIMULTANEAMENTE profundidade, duração, sentimento, RSI, distância das
médias, momentum, volatilidade e MVRV — e o que aconteceu DEPOIS delas?

Método (pré-registrado antes da execução):
  - Features diárias calculadas SOMENTE com informação passada (sem lookahead);
  - Similaridade = distância euclidiana ponderada em z-scores (janela de ajuste = o próprio pool);
    pesos pré-registrados: dd_ATH 2.0 · duração da queda 1.5 · F&G 1.5 · dist_EMA200 1.5 ·
    RSI 1.0 · ROC30 1.0 · vol30 1.0 · MVRV 1.5 (dimensões ausentes são excluídas e o peso renormalizado);
  - K = 60 vizinhos mais próximos do snapshot atual (pool exclui os últimos 45 dias — sem auto-match);
  - Métricas futuras por analogia: retorno 7/30/90/180/365d, MAX drawdown posterior 180d,
    participação de resultados positivos, quartis — INCLUINDO os casos que deram errado;
  - Classes por condição (dd+F&G+RSI+médias) para leitura estrutural além do KNN;
  - Análise do CUSTO DE ESPERAR: nos estados análogos, o que acontece se esperar a estabilização
    ou esperar o preço subir +20% antes de comprar.
Fontes: dataset_btc_daily.csv (5996d, 2010→2026-12-16, QA'd) · dataset_fng_daily.csv (alternative.me)
· espelho GitHub oficial coinmetrics/data (MVRV 2010-07→2026-05-23) · MVRV do snapshot: fetch direto
da API Coin Metrics em 2026-12-17 = 0,9013 (documentado; defasagem de 1 dia vs fechamento 12-16).
Saídas: research/results/exp9_analogs.json + src embutido no app (analogos-data.ts).
"""
import json
import sys
import numpy as np
import pandas as pd

sys.path.insert(0, "research")
from lab import load, indicators  # noqa: E402

DATA = "research/data/"
MVRV_CSV = "/tmp/cmdata/csv/btc.csv"
SNAP_MVRV = 0.9013  # fetch direto da API Coin Metrics 2026-12-17 (ver docs)
POOL_START = "2012-01-01"
POOL_END_GAP = 45  # dias excluídos antes do snapshot (evita auto-match)
K = 60
WEIGHTS = {"dd_ath": 2.0, "dur_ath": 1.5, "fng": 1.5, "dist_e200": 1.5, "rsi": 1.0, "roc30": 1.0, "vol30": 1.0, "mvrv": 1.5}
HORIZONS = (7, 30, 90, 180, 365)

df = load()
ind = indicators(df)
c = df["close"]

# ---------------------------------------------------------------- features extras
ath = c.cummax()
ind["dur_ath"] = (ind.index - ind.index.to_series().where(c >= ath).ffill()).dt.days
ind["dur_ath"] = ind["dur_ath"].astype(float)
ind["dist_e20"] = (c / ind["ema20"] - 1) * 100
ind["dist_e100"] = (c / ind["ema100"] - 1) * 100
ind["macd_hist"] = (c.ewm(span=12, adjust=False).mean() - c.ewm(span=26, adjust=False).mean()) - (c.ewm(span=12, adjust=False).mean() - c.ewm(span=26, adjust=False).mean()).ewm(span=9, adjust=False).mean()
rsi14 = ind["rsi"]
ind["stoch_rsi"] = (rsi14 - rsi14.rolling(14).min()) / (rsi14.rolling(14).max() - rsi14.rolling(14).min()) * 100
ind["rsi_up"] = rsi14 > rsi14.shift(1)
ind["close_up"] = c > c.shift(1)
ind["stabil"] = ind["rsi_up"] & ind["close_up"]
hl = df[["high", "low"]].copy()
if hl["high"].notna().sum() > 100:
    prev_c = c.shift(1)
    tr = pd.concat([(df["high"] - df["low"]), (df["high"] - prev_c).abs(), (df["low"] - prev_c).abs()], axis=1).max(axis=1)
    ind["atr_pct"] = tr.ewm(alpha=1 / 14, adjust=False).mean() / c * 100
    up_move = np.maximum(c - prev_c, 0.0)
    dn_move = np.maximum(prev_c - c, 0.0)
    plus = up_move.ewm(alpha=1 / 14, adjust=False).mean()
    minus = dn_move.ewm(alpha=1 / 14, adjust=False).mean()
    pdi = 100 * plus / tr.ewm(alpha=1 / 14, adjust=False).mean()
    mdi = 100 * minus / tr.ewm(alpha=1 / 14, adjust=False).mean()
    dx = (100 * (pdi - mdi).abs() / (pdi + mdi).replace(0, np.nan)).ewm(alpha=1 / 14, adjust=False).mean()
    ind["adx"] = dx
    obv = (np.sign(c.diff()).fillna(0) * df["volume"].fillna(0)).cumsum()
    ind["obv_up20"] = obv > obv.shift(20)
if df["volume"].notna().sum() > 100:
    ind["relvol"] = df["volume"] / df["volume"].rolling(20).mean()
# MVRV do espelho Coin Metrics
try:
    cm = pd.read_csv(MVRV_CSV, usecols=["time", "CapMVRVCur"], parse_dates=["time"]).set_index("time")
    mv = pd.to_numeric(cm["CapMVRVCur"], errors="coerce")
    mv.index = mv.index.normalize()
    ind["mvrv"] = mv.reindex(ind.index)
    ind["nupl"] = 1 - 1 / ind["mvrv"]
except Exception as e:  # mirror indisponível — segue sem MVRV
    print("AVISO MVRV:", e)
    ind["mvrv"] = np.nan
    ind["nupl"] = np.nan
ind["fng_chg7"] = ind["fng"] - ind["fng"].shift(7)
ind["fng_chg30"] = ind["fng"] - ind["fng"].shift(30)

# ---------------------------------------------------------------- snapshot atual (última linha do dataset)
snap = ind.iloc[-1]
snap_date = ind.index[-1].date().isoformat()
mvrv_snap = SNAP_MVRV if np.isnan(snap["mvrv"]) else float(snap["mvrv"])

fwd_stats = {}
for h in HORIZONS:
    fut = c.shift(-h) / c - 1
    ind[f"f{h}"] = fut * 100
ind["mdd180"] = (c.rolling(180).min() / c - 1).shift(-180).mul(100).fillna(np.nan)
# mdd180 correto: min dos próximos 180 dias / close atual — forward rolling
fmin = pd.Series(index=ind.index, dtype=float)
arr = c.values
n = len(arr)
win = 180
fmin_arr = np.full(n, np.nan)
for i in range(n):
    j = min(n, i + 1 + win)
    if i + 1 < j:
        fmin_arr[i] = arr[i + 1 : j].min()
ind["mdd180"] = (fmin_arr / arr - 1) * 100

def stats(series, mask=None):
    s = series.dropna() if mask is None else series[mask].dropna()
    if len(s) == 0:
        return None
    q = s.quantile([0.25, 0.5, 0.75]).round(1).tolist()
    return {"n": int(len(s)), "q25": q[0], "mediana": q[1], "q75": q[2], "min": round(s.min(), 1), "max": round(s.max(), 1), "pos_pct": round((s > 0).mean() * 100, 1)}

# ---------------------------------------------------------------- pool + z-scores + KNN
pool = ind.loc[POOL_START : ind.index[-(POOL_END_GAP + 1)]].copy()
dims = list(WEIGHTS)
mv_cut = pool["mvrv"].notna()
pool["mvrv_filled"] = pool["mvrv"]  # linhas sem MVRV ficam NaN e a dimensão é excluída por par
Z = {}
for d in dims:
    mu, sd = pool[d].mean(), pool[d].std()
    Z[d] = ((pool[d] - mu) / sd).values if sd and not np.isnan(sd) else np.full(len(pool), np.nan)
Zdf = pd.DataFrame(Z, index=pool.index)

snap_vec = {}
for d in dims:
    v = snap[d] if d != "mvrv" else mvrv_snap
    mu, sd = pool[d].mean(), pool[d].std()
    snap_vec[d] = (v - mu) / sd if sd and not np.isnan(sd) and not (d == "mvrv" and np.isnan(v)) else np.nan

W = np.array([WEIGHTS[d] for d in dims])
dist = []
Pz = Zdf.values
for i in range(len(pool)):
    ok = ~np.isnan(Pz[i]) & ~np.isnan(np.array([snap_vec[d] for d in dims]))
    if ok.sum() == 0:
        dist.append(np.inf)
        continue
    w = W[ok]
    diff = (Pz[i][ok] - np.array([snap_vec[d] for d in dims])[ok])
    dist.append(float(np.sqrt((w * diff**2).sum() / w.sum())))
pool["dist"] = dist
nn = pool.nsmallest(K, "dist")

res_analogs = []
for t, r in nn.iterrows():
    row = {"date": t.date().isoformat(), "close": round(float(r["close"]), 0), "dd_ath": round(float(r["dd_ath"]), 1), "dur_ath": int(r["dur_ath"]) if not np.isnan(r["dur_ath"]) else None, "fng": None if np.isnan(r["fng"]) else int(r["fng"]), "rsi": round(float(r["rsi"]), 0), "dist_e200": round(float(r["dist_e200"]), 1), "roc30": round(float(r["roc30"]), 1), "vol30": round(float(r["vol30"]), 0), "regime": r["regime"], "dist": round(float(r["dist"]), 3)}
    for h in HORIZONS:
        row[f"f{h}"] = None if np.isnan(r[f"f{h}"]) else round(float(r[f"f{h}"]), 1)
    row["mdd180"] = None if np.isnan(r["mdd180"]) else round(float(r["mdd180"]), 1)
    res_analogs.append(row)

agg = {}
for h in HORIZONS:
    agg[f"f{h}"] = stats(nn[f"f{h}"])
agg["mdd180"] = stats(nn["mdd180"])

# ---------------------------------------------------------------- classes por condição
def cls(mask, label):
    sub = pool[mask]
    out = {"label": label, "n": int(len(sub))}
    for h in HORIZONS:
        out[f"f{h}"] = stats(sub[f"f{h}"])
    out["mdd180"] = stats(sub["mdd180"])
    out["dates_worst"] = [d.date().isoformat() for d in sub.nsmallest(5, "f180").index] if len(sub) else []
    return out

classes = {
    "atual_like": cls((pool["dd_ath"] <= -55) & (pool["fng"] <= 15) & (pool["rsi"] < 45) & (pool["dist_e200"] < 0), "dd≤−55 · F&G≤15 · RSI<45 · abaixo EMA200"),
    "atual_like_estabil": cls((pool["dd_ath"] <= -55) & (pool["fng"] <= 15) & (pool["stabil"]), "como atual + estabilização"),
    "dd60_estabil": cls((pool["dd_ath"] <= -60) & (pool["stabil"]), "dd≤−60 + estabilização"),
    "dd50_estabil": cls((pool["dd_ath"] <= -50) & (pool["dd_ath"] > -60) & (pool["stabil"]), "dd −60..−50 + estabilização"),
    "capitulacao": cls((pool["rsi"] <= 25) & (pool["dd_ath"] <= -50), "capitulação (RSI≤25 · dd≤−50)"),
    "dd50_sem_stab": cls((pool["dd_ath"] <= -50) & (~pool["stabil"]), "dd≤−50 SEM estabilização"),
    "mvrv_below1_dd": cls((pool["mvrv"] < 1) & (pool["dd_ath"] <= -50), "MVRV<1 + dd≤−50"),
    "bear_longo": cls((pool["dur_ath"] >= 300) & (pool["dd_ath"] <= -50), "queda ≥300d de duração + dd≤−50"),
    "bear_curto": cls((pool["dur_ath"] < 300) & (pool["dd_ath"] <= -50), "queda <300d + dd≤−50"),
    "base_dd50": cls(pool["dd_ath"] <= -50, "base: todo dd≤−50"),
    "base_todo": cls(pd.Series(True, index=pool.index), "base: todos os dias do pool"),
}

# ---------------------------------------------------------------- custo de esperar (nos análogos)
close_pos = {t: float(v) for t, v in c.items()}
def wait_analysis(sub):
    days_stab, chg_stab, f365_stab = [], [], []
    days_p20, chg_p20, f365_p20 = [], [], []
    idx = list(ind.index)
    pos = {t: i for i, t in enumerate(idx)}
    for t in sub.index:
        i0 = pos[t]
        # esperar estabilização
        for j in range(i0 + 1, min(i0 + 121, len(idx))):
            if bool(ind["stabil"].iloc[j]):
                days_stab.append(j - i0)
                chg_stab.append(arr[j] / arr[i0] - 1)
                if j + 365 < len(idx):
                    f365_stab.append(arr[j + 365] / arr[j] - 1)
                break
        # esperar +20%
        for j in range(i0 + 1, min(i0 + 366, len(idx))):
            if arr[j] >= 1.2 * arr[i0]:
                days_p20.append(j - i0)
                chg_p20.append(arr[j] / arr[i0] - 1)
                if j + 365 < len(idx):
                    f365_p20.append(arr[j + 365] / arr[j] - 1)
                break
    med = lambda x: round(float(np.median(x)) * 100, 1) if x else None
    return {
        "esperar_estabilizacao": {"n": len(days_stab), "dias_mediana": round(float(np.median(days_stab)), 0) if days_stab else None, "variacao_preco_mediana_pct": med(chg_stab), "fwd365_da_espera_mediana_pct": med(f365_stab)},
        "esperar_preco_mais20": {"n": len(days_p20), "dias_mediana": round(float(np.median(days_p20)), 0) if days_p20 else None, "variacao_preco_mediana_pct": med(chg_p20), "fwd365_da_espera_mediana_pct": med(f365_p20)},
    }

wait_nn = wait_analysis(nn)
cls_mask_A = (pool["dd_ath"] <= -55) & (pool["fng"] <= 15) & (pool["rsi"] < 45) & (pool["dist_e200"] < 0)
wait_A = wait_analysis(pool[cls_mask_A])

# red flags: o que diferencia análogos que deram errado
ok_ = nn[nn["f180"].notna()]
win = ok_[ok_["f180"] >= 0]
lose = ok_[ok_["f180"] < 0]
flags = {}
for col in ["dd_ath", "dur_ath", "fng", "rsi", "dist_e200", "roc30", "vol30"]:
    flags[col] = {"ganhadores": None if len(win) == 0 else round(float(win[col].median()), 1), "perdedores": None if len(lose) == 0 else round(float(lose[col].median()), 1), "n_lose": int(len(lose)), "n_win": int(len(win))}

# ---------------------------------------------------------------- relatório do snapshot (missão §2)
snap_report = {
    "date": snap_date,
    "close": round(float(snap["close"]), 2),
    "dd_ath": round(float(snap["dd_ath"]), 1),
    "dur_ath_dias": int(snap["dur_ath"]),
    "dd_365": round(float(snap["dd_365"]), 1),
    "dist_e20": round(float(snap["dist_e20"]), 1),
    "dist_e50": round(float(snap["dist_e50"]), 1),
    "dist_e100": round(float(snap["dist_e100"]), 1),
    "dist_e200": round(float(snap["dist_e200"]), 1),
    "rsi_d": round(float(snap["rsi"]), 1),
    "rsi_w": None if np.isnan(snap["rsi_w"]) else round(float(snap["rsi_w"]), 1),
    "macd_hist": round(float(snap["macd_hist"]), 1),
    "stoch_rsi": round(float(snap["stoch_rsi"]), 1),
    "stabil": bool(snap["stabil"]),
    "atr_pct": None if np.isnan(snap["atr_pct"]) else round(float(snap["atr_pct"]), 2),
    "adx": None if np.isnan(snap["adx"]) else round(float(snap["adx"]), 1),
    "obv_up20": None if not "obv_up20" in ind or np.isnan(snap["obv_up20"]) else bool(snap["obv_up20"]),
    "vol30_pct": round(float(snap["vol30"]), 0),
    "fng": None if np.isnan(snap["fng"]) else int(snap["fng"]),
    "fng_chg7": None if np.isnan(snap["fng_chg7"]) else int(snap["fng_chg7"]),
    "fng_chg30": None if np.isnan(snap["fng_chg30"]) else int(snap["fng_chg30"]),
    "mvrv": round(mvrv_snap, 3),
    "nupl": round(1 - 1 / mvrv_snap, 3),
    "regime": snap["regime"],
    "estabilizacao": bool(snap["stabil"]),
}

out = {
    "snapshot": snap_report,
    "metodo": {"pool": f"{pool.index[0].date().isoformat()}→{pool.index[-1].date().isoformat()}", "k": K, "pesos": WEIGHTS, "horizontes": list(HORIZONS)},
    "knn_agregado": agg,
    "analogos_top20": res_analogs[:20],
    "analogos_piores5": res_analogs[-5:] if len(res_analogs) > 5 else res_analogs,
    "classes": classes,
    "custo_de_esperar": {"knn": wait_nn, "classe_atual_like": wait_A},
    "red_flags": flags,
}
json.dump(out, open("research/results/exp9_analogs.json", "w"), indent=1, ensure_ascii=False, default=str)

# ---------------------------------------------------------------- dados embutidos no app (compactos)
emb = ind.loc["2012-01-01":]
rows = []
for t, r in emb.iterrows():
    if np.isnan(r["rsi"]) or np.isnan(r["dist_e200"]) or np.isnan(r["dd_ath"]):
        continue
    vals = [t.date().isoformat(), int(round(r["dd_ath"])), int(r["dur_ath"]), -999 if np.isnan(r["fng"]) else int(r["fng"]), int(round(r["rsi"])), int(round(r["dist_e200"])), int(round(r["roc30"])), int(round(r["vol30"])), -999 if np.isnan(r["f7"]) else int(round(r["f7"])), -999 if np.isnan(r["f30"]) else int(round(r["f30"])), -999 if np.isnan(r["f90"]) else int(round(r["f90"])), -999 if np.isnan(r["f180"]) else int(round(r["f180"])), -999 if np.isnan(r["f365"]) else int(round(r["f365"])), -999 if np.isnan(r["mdd180"]) else int(round(r["mdd180"])), -999 if np.isnan(r["mvrv"]) else round(float(r["mvrv"]), 2)]
    rows.append("|".join(str(x) for x in vals))
ts = "// GERADO POR research/analogs_study.py (EXP-9) — NÃO EDITAR À MÃO.\n"
ts += "// Banco de analogias diárias: date|dd_ATH%|dias_desde_ATH|fng(-999=sem)|rsi|dist_EMA200%|roc30%|vol30%|f7%|f30%|f90%|f180%|f365%|mdd180%|mvrv(-999=sem)\n"
ts += "// Fontes: dataset_btc_daily.csv (QA'd) + alternative.me + espelho coinmetrics/data. Sem lookahead.\n"
ts += f"// Último dia: {snap_date} · {len(rows)} dias desde 2012.\n"
ts += 'export const ANALOGOS_CSV = [\n'
for r in rows:
    ts += f'  "{r}",\n'
ts += "];\n"
open("btc-acumula/src/lib/engine/analogos-data.ts", "w").write(ts)

# ---------------------------------------------------------------- impressão
print("=== SNAPSHOT", snap_date, "===")
print(json.dumps(snap_report, ensure_ascii=False, indent=1))
print("\n=== KNN K=%d AGREGADO ===" % K)
print(json.dumps(agg, ensure_ascii=False, indent=1))
print("\n=== TOP-15 ANALOGIAS ===")
for a in res_analogs[:15]:
    print(f"{a['date']} dd{a['dd_ath']} dur{a['dur_ath']} fng{a['fng']} rsi{a['rsi']} d200{a['dist_e200']} vol{a['vol30']} {a['regime']} | f180 {a['f180']} f365 {a['f365']} mdd {a['mdd180']} (d={a['dist']})")
print("\n=== CLASSES ===")
for k_, v in classes.items():
    f365 = v.get("f365")
    print(f"{k_}: n={v['n']} f180={v['f180']['mediana'] if v['f180'] else '—'} f365={f365['mediana'] if f365 else '—'} mdd={v['mdd180']['mediana'] if v['mdd180'] else '—'} pos%={f365['pos_pct'] if f365 else '—'}")
print("\n=== CUSTO DE ESPERAR (KNN) ===", json.dumps(wait_nn, ensure_ascii=False))
print("=== CUSTO DE ESPERAR (classe atual-like) ===", json.dumps(wait_A, ensure_ascii=False))
print("\n=== RED FLAGS (ganhadores vs perdedores, f180) ===", json.dumps(flags, ensure_ascii=False))
print(f"\nEMBUTIDO: {len(rows)} dias · {len(rows[0])} chars/linha aprox")
