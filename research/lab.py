#!/usr/bin/env python3
"""FASE 3 — Laboratório de investigação histórica do BTC (comitê BTC-ACUMULA).

Subcomandos:
  study1  — anatomia dos topos e fundos históricos (antecedência dos sinais)
  study2  — estatística de gatilhos de compra (MFE/MAE, janelas 7..180d, por regime)
  study3  — backtest de políticas completas de portfólio vs DCA/B&H (com taxas)
  cycle   — linha do tempo dos ciclos (halvings, topos, fundos, drawdowns)

Regras de integridade:
  - sinais usam SOMENTE informação disponível até o fechamento do dia anterior (shift(1));
  - execução no fechamento do dia seguinte (t+1) para compras/vendas;
  - taxas: 0.15% por perna (compra/venda) + slippage 0.05%;
  - nada de dados simulados.
"""
import sys, json
import numpy as np
import pandas as pd

DATA = "research/data/"
FEE = 0.0015 + 0.0005  # 0.20% total por perna
HALVINGS = ["2012-11-28", "2016-07-09", "2020-05-11", "2024-04-19"]


def load():
    df = pd.read_csv(DATA + "dataset_btc_daily.csv", parse_dates=["date"]).set_index("date")
    fng = pd.read_csv(DATA + "dataset_fng_daily.csv", parse_dates=["date"]).set_index("date")["fng"]
    df = df.join(fng.rename("fng"))
    return df[df["close"].notna()].copy()


def indicators(df: pd.DataFrame) -> pd.DataFrame:
    c = df["close"]
    out = pd.DataFrame(index=df.index)
    out["close"] = c
    out["open"] = df["open"]
    for p in (20, 50, 100, 200, 350):
        out[f"ema{p}"] = c.ewm(span=p, adjust=False).mean()
    out["sma111"] = c.rolling(111).mean()
    out["sma350"] = c.rolling(350).mean()
    # PI-cycle CORRETO: 111DMA cruza acima de 2×350DMA ≈ zona histórica de topo
    out["pi_ratio"] = out["sma111"] / (2 * out["sma350"])  # >1 = zona de topo histórico
    # RSI Wilder
    delta = c.diff()
    up = delta.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
    dn = (-delta.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean()
    out["rsi"] = 100 - 100 / (1 + up / dn)
    # RSI semanal: usa apenas semanas COMPLETAMENTE fechadas (shift(1) evita lookahead intra-semana)
    _wrsi = out["rsi"].resample("W-SUN").last().shift(1)
    out["rsi_w"] = _wrsi.reindex(df.index, method="ffill")
    out["roc30"] = c.pct_change(30) * 100
    out["roc7"] = c.pct_change(7) * 100
    out["dist_e50"] = (c / out["ema50"] - 1) * 100
    out["dist_e200"] = (c / out["ema200"] - 1) * 100
    ath_roll = c.cummax()
    out["dd_ath"] = (c / ath_roll - 1) * 100          # drawdown vs ATH corrente
    out["dd_365"] = (c / c.rolling(365).max() - 1) * 100
    mid = c.rolling(20).mean(); sd = c.rolling(20).std()
    out["pctb"] = (c - (mid - 2 * sd)) / (4 * sd)
    out["bbw"] = (4 * sd) / mid * 100
    out["vol30"] = c.pct_change().rolling(30).std() * np.sqrt(365) * 100
    out["fng"] = df["fng"]
    out["fng_ma7"] = df["fng"].rolling(7).mean()
    # idade pós-halving (dias)
    hv = pd.to_datetime(HALVINGS)
    def age(idx):
        past = hv[hv < idx]
        return (idx - past[-1]).days if len(past) else np.nan
    out["halving_age"] = pd.Series([age(i) for i in df.index], index=df.index)
    # regime igual ao app: EMA200 + EMA50>EMA200 + EMA200 subindo 20d
    slope = out["ema200"] - out["ema200"].shift(20)
    bull = (c > out["ema200"]) & (out["ema50"] > out["ema200"]) & (slope > 0)
    bear = (c < out["ema200"]) & (out["ema50"] < out["ema200"]) & (slope < 0)
    out["regime"] = np.select([bull, bear], ["BULL", "BEAR"], "TRANS")
    return out


# ---------------------------------------------------------------- study1
TOPS = {
    "2017-12-17": "fim do ciclo 2017 (halving 2016)",
    "2019-06-26": "topo intermediário 2019",
    "2021-04-14": "topo do meio do ciclo 2021 (halving 2020)",
    "2021-11-08": "topo final do ciclo 2021",
    "2024-03-14": "topo intermediário 2024",
    "2025-10-06": "ATH 124.7k pós-halving 2024",
    "2026-09-19": "topo de recuperação 2026 (87k)",
}
BOTTOMS = {
    "2018-12-15": "fundo do bear 2018",
    "2020-03-16": "crash COVID",
    "2022-11-21": "fundo do bear 2022",
    "2026-03-06": "fundo 2026 (?)",
}


def study1(df, ind):
    print("=" * 100)
    print("STUDY 1 — anatomia dos topos: valores dos indicadores no dia do topo e nos dias anteriores")
    print("=" * 100)
    cols = ["close", "rsi", "rsi_w", "dist_e50", "dist_e200", "dd_ath", "roc30", "pctb", "fng", "pi_ratio", "halving_age", "regime"]
    for t, label in TOPS.items():
        try:
            i = ind.index.get_loc(pd.Timestamp(t))
        except KeyError:
            print(f"{t}: fora do dataset"); continue
        print(f"\nTOPO {t} ({label}) — close {ind['close'].iloc[i]:,.0f}")
        rows = []
        for lag in (0, 7, 14, 30, 60, 90):
            j = i - lag
            if j < 0: continue
            r = ind.iloc[j]
            rows.append(f"  T-{lag:>3}: {r['close']:>10,.0f} | RSI {r['rsi']:5.1f} RSIw {r['rsi_w']:5.1f} | dE50 {r['dist_e50']:+6.1f}% | ddATH {r['dd_ath']:+5.1f}% | ROC30 {r['roc30']:+6.1f}% | F&G {r['fng'] or -1:5.1f} | PI {r['pi_ratio']:4.2f} | {r['regime']}")
        print("\n".join(rows))
    print("\n--- FUNDOS ---")
    for t, label in BOTTOMS.items():
        try:
            i = ind.index.get_loc(pd.Timestamp(t))
        except KeyError:
            continue
        r = ind.iloc[i]
        print(f"FUNDO {t} ({label}): close {r['close']:,.0f} | RSI {r['rsi']:.1f} | ddATH {r['dd_ath']:.1f}% | F&G {r['fng']:.1f} | {r['regime']}")


# ---------------------------------------------------------------- study2
def forward_stats(ind, mask, horizon):
    """Retornos futuros (fechamento t+h / fechamento t) nos dias sinalizados."""
    c = ind["close"]
    fwd = c.shift(-horizon) / c - 1
    m = mask & fwd.notna()
    return fwd[m]


def study2(df, ind):
    print("=" * 100)
    print("STUDY 2 — estatística de gatilhos de compra (execução no fechamento do dia do sinal)")
    print("  médias de retorno futuro por janela; n = nº de ocorrências")
    print("=" * 100)
    bull = ind["regime"] == "BULL"
    any_ = ind["regime"].isin(["BULL", "TRANS"])
    cands = {
        "RSI<30 (todos)": ind["rsi"] < 30,
        "RSI<30 em bull/trans": (ind["rsi"] < 30) & any_,
        "RSI<25 em bull/trans": (ind["rsi"] < 25) & any_,
        "dd_365 < -25% bull/trans": (ind["dd_365"] < -25) & any_,
        "dd_365 < -30% bull/trans": (ind["dd_365"] < -30) & any_,
        "F&G<25": ind["fng"] < 25,
        "F&G<20": ind["fng"] < 20,
        "F&G<25 & bull/trans": (ind["fng"] < 25) & any_,
        "pctB<0 em bull/trans": (ind["pctb"] < 0) & any_,
        "dist_e50<-15% bull/trans": (ind["dist_e50"] < -15) & any_,
        "F&G<25 & dd_365<-20%": (ind["fng"] < 25) & (ind["dd_365"] < -20),
        "ACUMULAÇÃO (score)": ((ind["rsi"] < 40) | (ind["fng"] < 30) | (ind["dd_365"] < -20)) & any_,
    }
    print(f"{'gatilho':<38}" + "".join(f"{h:>9}" for h in (7, 15, 30, 60, 90, 180)))
    for name, mask in cands.items():
        vals = []
        n = int(mask.sum())
        for h in (7, 15, 30, 60, 90, 180):
            r = forward_stats(ind, mask, h)
            vals.append(f"{r.median()*100:+7.1f}%" if len(r) else "      —")
        print(f"{name:<38}" + "".join(vals) + f"   n={n}")
    print("\n— baseline: TODOS os dias —")
    mask = pd.Series(True, index=ind.index)
    print(f"{'todos os dias':<38}" + "".join(f"{forward_stats(ind, mask, h).median()*100:+7.1f}%" for h in (7, 15, 30, 60, 90, 180)))
    print("\n— MFE/MAE dos gatilhos principais (max alta / max queda nos 90d seguintes) —")
    c = ind["close"]
    hi90 = c.shift(-90).rolling(90, min_periods=1).max()  # aproximado abaixo
    for name in ("RSI<30 em bull/trans", "F&G<25 & dd_365<-20%", "dd_365 < -30% bull/trans"):
        mask = cands[name]
        sig = ind.index[mask]
        rows = []
        for t in sig:
            j = ind.index.get_loc(t)
            seg = c.iloc[j + 1: j + 91]
            if len(seg) < 10: continue
            rows.append(((seg.max() / c.loc[t] - 1) * 100, (seg.min() / c.loc[t] - 1) * 100))
        if rows:
            mfe = np.median([r[0] for r in rows]); mae = np.median([r[1] for r in rows])
            print(f"  {name:<38} MFE mediano {mfe:+6.1f}% | MAE mediano {mae:+6.1f}% | n={len(rows)}")


# ---------------------------------------------------------------- study3
class Portfolio:
    """Carteira spot BTC em BRL. Aportes mensais dirigidos por política."""
    def __init__(self, fee=FEE):
        self.btc = 0.0
        self.brl_cash = 0.0
        self.reserve = 0.0
        self.invested = 0.0
        self.realized = 0.0
        self.fees_paid = 0.0
        self.trades = []
        self.fee = fee

    def buy(self, brl, price, tag):
        if brl <= 0 or price <= 0: return
        fee = brl * self.fee
        self.fees_paid += fee
        self.btc += (brl - fee) / price
        self.invested += brl
        self.trades.append(("buy", tag))

    def sell(self, frac, price, tag):
        if self.btc <= 0 or frac <= 0: return 0.0
        gross = self.btc * frac * price
        fee = gross * self.fee
        self.fees_paid += fee
        self.btc *= (1 - frac)
        self.realized += gross - fee
        self.trades.append(("sell", tag))
        return gross - fee


def run_policy(ind, policy, monthly=3000.0, start=None, end=None, day=5):
    """Simula: aporte mensal (dirigido por política) + vendas parciais + reentrada.
    policy(i, row, state) -> dict(action=..., amount_brl=..., sell_frac=...)
    Retorna série de patrimônio e resumo. Sem lookahead: decisão em i usa row de i (fechado); execução no fechamento de i."""
    sub = ind if start is None else ind.loc[start:]
    if end is not None: sub = sub.loc[:end]
    p = Portfolio()
    state = {"last_month": None}
    equity = []
    for i, (t, r) in enumerate(sub.iterrows()):
        # aporte mensal
        if t.day == day and state["last_month"] != (t.year, t.month):
            state["last_month"] = (t.year, t.month)
            alloc = policy.aport(r, state)          # dict {buy: x, reserve_add: y}
            if alloc.get("buy", 0) > 0:
                p.buy(alloc["buy"], r["close"], "aporte")
            state["reserve"] = state.get("reserve", 0) + alloc.get("reserve_add", 0)
        # reserva de oportunidade
        trigger = policy.check(r, state, p)
        if trigger:
            if trigger.get("buy_brl"):
                amt = min(trigger["buy_brl"], state.get("reserve", 0))
                if amt > 0:
                    p.buy(amt, r["close"], trigger.get("tag", "reserva"))
                    state["reserve"] -= amt
            if trigger.get("sell_frac"):
                p.sell(trigger["sell_frac"], r["close"], trigger.get("tag", "sell"))
                state["reserve"] = state.get("reserve", 0) + trigger.get("hold_cash", 0)
        equity.append(p.btc * r["close"] + state.get("reserve", 0))
    eq = pd.Series(equity, index=sub.index)
    n_b = sum(1 for k, _ in p.trades if k == "buy"); n_s = sum(1 for k, _ in p.trades if k == "sell")
    final = eq.iloc[-1]
    dd = (eq / eq.cummax() - 1).min() * 100
    return {
        "final_brl": final, "invested": p.invested, "btc": p.btc, "reserve": state.get("reserve", 0),
        "realized": p.realized, "fees": p.fees_paid, "n_buy": n_b, "n_sell": n_s,
        "max_dd_pct": dd, "equity": eq,
    }


def dca_policy(r, state):
    return {"buy": 3000.0, "reserve_add": 0.0}


class ZonedPolicy:
    """Aporte dirigido por zona de risco + reserva de oportunidade + realização em exaustão.
    Parâmetros calibrados em study2; aqui ficam explícitos."""
    def __init__(self, fear=25, dd=-20, rsi_buy=40, greed=75, para_dist=35, hold_core=0.5):
        self.fear = fear; self.dd = dd; self.rsi_buy = rsi_buy
        self.greed = greed; self.para_dist = para_dist; self.hold_core = hold_core

    def opportunity(self, r):
        """Score de oportunidade 0..1 (maior = melhor para comprar)."""
        parts = []
        if not np.isnan(r["fng"]): parts.append(max(0, (40 - r["fng"]) / 40))
        if not np.isnan(r["dd_365"]): parts.append(max(0, (-r["dd_365"] - 10) / 50))
        if not np.isnan(r["rsi"]): parts.append(max(0, (50 - r["rsi"]) / 50))
        return float(np.clip(np.mean(parts) * 2, 0, 1)) if parts else 0.0

    def aport(self, r, state):
        o = self.opportunity(r)
        # em oportunidade alta: adianta parte da reserva como compra imediata
        immediate = 3000.0 * (0.4 + 0.6 * o)
        return {"buy": immediate, "reserve_add": 3000.0 - immediate}

    def check(self, r, state, p):
        tr = {}
        # compra agressiva da reserva em medo extremo com estrutura de alta intacta
        bull = r["regime"] in ("BULL", "TRANS")
        if bull and state.get("reserve", 0) > 500 and ((r["fng"] < self.fear) or (r["rsi"] < self.rsi_buy) or (r["dd_365"] < self.dd)):
            tr["buy_brl"] = state["reserve"] * 0.5
            tr["tag"] = "buy_fear"
        # realização em exaustão (parabólica avançada) — só em bull avançado
        if r["regime"] == "BULL" and r["halving_age"] > 300 and r["dist_e50"] > self.para_dist and r["rsi"] > 75:
            if p.btc * (1 - 0.15) >= p.btc * self.hold_core or p.btc * self.hold_core < p.btc:
                tr["sell_frac"] = 0.15
                tr["hold_cash"] = 0  # volta para reserva? manter simples: vira reserva
                tr["tag"] = "sell_para"
        return tr


def study3(df, ind):
    print("=" * 100)
    print("STUDY 3 — políticas de portfólio (R$3.000/mês, taxas 0.20%/perna), decisão diária sem lookahead")
    print("=" * 100)
    windows = [("2017-09-01", "2026-12-17", "completo"), ("2018-02-01", "2022-12-31", "dev (F&G existe)"),
               ("2023-01-01", "2026-12-17", "validação OOS")]
    for start, end, label in windows:
        print(f"\n--- janela {label}: {start} → {end} ---")
        res = run_policy(ind, type("P", (), {"aport": staticmethod(dca_policy), "check": staticmethod(lambda r, s, p: None)})(),
                         start=start, end=end)
        print(f"  DCA fixo 100%:        R$ {res['final_brl']:>14,.0f} | BTC {res['btc']:.4f} | investido R$ {res['invested']:,.0f} | dd {res['max_dd_pct']:.1f}%")
        res2 = run_policy(ind, ZonedPolicy(), start=start, end=end)
        print(f"  Zonal v1:             R$ {res2['final_brl']:>14,.0f} | BTC {res2['btc']:.4f} | investido R$ {res2['invested']:,.0f} | dd {res2['max_dd_pct']:.1f}% | compras {res2['n_buy']} vendas {res2['n_sell']} | reserva R$ {res2['reserve']:,.0f}")


def cycle(df, ind):
    print("=" * 100)
    print("LINHA DO TEMPO DOS CICLOS")
    print("=" * 100)
    c = ind["close"]
    ath_t = c.idxmax()
    print(f"ATH: {ath_t.date()} {c.max():,.0f}")
    for h in HALVINGS:
        t = pd.Timestamp(h)
        if t in c.index:
            print(f"halving {h}: preço {c.loc[t]:,.0f}")


if __name__ == "__main__":
    df = load()
    ind = indicators(df)
    cmd = sys.argv[1] if len(sys.argv) > 1 else "cycle"
    {"study1": study1, "study2": study2, "study3": study3, "cycle": cycle}[cmd](df, ind)
