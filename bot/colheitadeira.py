# =====================================================================
# COLHEITADEIRA v3 (ARBITRADA) - BTC perpetuo | 1h | 5x | executor local
# Spec canônica + arbitragens: btc-acumula/docs/COLHEITADEIRA.md
#
# Estratégia: reversão à média bidirecional em extremos de 1h.
#   Gatilho LONG : RSI14(1h) <= 18  E fechamento < BB inferior (20, 2.6sigma)
#   Gatilho SHORT: RSI14(1h) >= 82  E fechamento > BB superior  (20, 2.6sigma)
#   Escada 4 camadas: mercado 10% @0% | limite 17.5% @1.5% | 27.5% @3.5% | 45% @6%
#   Realização: toque na EMA20(1h) com ganho mínimo OU trailing (+1.2% ativa,
#               callback 0.8% do pico; ao ativar, camadas pendentes são canceladas)
#   Disjuntor: STOP_MARKET closePosition a ±8.5% da camada 1 (server-side)
#   Proteções: time stop 72h | histerese rearm 40/60 | cooldown 6h pós-disjuntor
#              guarda de cascata |24h|>12% | guarda diária -8% da banca
#
# Métrica-mestra: colheitas:disjuntores > 4:1 para o sistema viver
# (1 disjuntor ≈ -47,60 USDT ≈ 23,8% da margem do ciclo com escada cheia).
# Banca recomendada: >= 400 USDT (2x ciclo). Lucros ficam em Futuros (sweep manual).
#
# RODAR PRIMEIRO EM TESTNET (padrão). Código revisado/compilado, NÃO backtestado —
# faça backtest 1-2 anos (1h, ccxt) antes de capital real. Não é recomendação financeira.
# Dependências: pip install ccxt pandas pandas-ta
# =====================================================================
import os, json, time
import ccxt
import pandas as pd
import pandas_ta as ta

SYMBOL     = 'BTC/USDT:USDT'           # perpétuo USDⓈ-M (formato unificado ccxt)
TF         = '1h'
LEV        = 5
CAP_CICLO  = float(os.getenv('CAP_CICLO', '200'))   # margem por ciclo (spec: 200 USDT)

RSI_L, RSI_S       = 18, 82            # gatilhos ULTRA-EXTREMO (spec v2 do usuário)
REARM_L, REARM_S   = 40, 60            # histerese de reentrada
BB_LEN, BB_STD     = 20, 2.6
OFFS               = [0.0, 0.015, 0.035, 0.060]
WTS                = [0.10, 0.175, 0.275, 0.45]    # soma 1.00 (médio ≈ -3,97% se encher)
EMA_N              = 20                # alvo primário: toque da EMA20(1h)
EMA_MIN_GAIN       = 0.0005            # só realiza se o PnL cobrir custos
TRAIL_ON, TRAIL_CB = 0.012, 0.008      # trailing de overshoot (callback arbitrado: 0.8%)
STOP_PCT           = 0.085             # disjuntor ±8.5% da camada 1
TIME_STOP_H        = 72
COOLDOWN_H         = 6
CASCADE_PCT        = 12                # |retorno 24h| > 12% pausa NOVOS ciclos
DAILY_LOSS         = 0.08              # pausa o dia após -8% da banca
REGIME_EMA200      = False             # OFF por padrão (ver arbitragem 3 no docs)

EX = ccxt.binance({
    'apiKey': os.getenv('BINANCE_KEY', ''),         # chaves via ambiente — NUNCA no código
    'secret': os.getenv('BINANCE_SECRET', ''),
    'enableRateLimit': True,
    'options': {'defaultType': 'future'},
})
EX.set_sandbox_mode(True)               # TESTNET. Mude para False só após validar tudo.

S = {'side': None, 'closing': False, 'armed_l': True, 'armed_s': True,
     't0': 0, 'stop_ts': 0, 'trail': False, 'pico': 0.0,
     'dia': '', 'saldo_dia': None}

def save():
    json.dump(S, open('state.json', 'w'))

def load():
    try:
        S.update(json.load(open('state.json')))
    except Exception:
        pass

def setup():
    try:
        EX.set_margin_mode('isolated', SYMBOL)
    except Exception:
        pass
    EX.set_leverage(LEV, SYMBOL)
    print(f'[OK] {SYMBOL} isolado {LEV}x | ciclo {CAP_CICLO} USDT | TESTNET')

def posicao():
    for p in EX.fetch_positions([SYMBOL]):
        c = float(p.get('contracts') or 0)
        if c > 0:
            return {'side': p['side'], 'size': c, 'entry': float(p['entryPrice'])}
    return None

def indicadores():
    """Uma única busca por tick; decisões SEMPRE no último candle FECHADO (iloc[-2])."""
    o = EX.fetch_ohlcv(SYMBOL, TF, limit=300)
    df = pd.DataFrame(o, columns=['ts', 'o', 'h', 'l', 'c', 'v'])
    bb = ta.bbands(df['c'], length=BB_LEN, std=BB_STD)
    df['bbu'] = bb[bb.filter(regex='^BBU').columns[0]]
    df['bbl'] = bb[bb.filter(regex='^BBL').columns[0]]
    df['rsi'] = ta.rsi(df['c'], length=14)
    df['ema'] = ta.ema(df['c'], length=EMA_N)
    return df

def iniciar(dir_, base):
    S.update(side=dir_, closing=False, trail=False, pico=base, t0=EX.milliseconds())
    EX.cancel_all_orders(SYMBOL)
    total = CAP_CICLO * LEV / base
    l1 = 'buy' if dir_ == 'long' else 'sell'
    l2 = 'sell' if dir_ == 'long' else 'buy'
    for i, (off, w) in enumerate(zip(OFFS, WTS)):
        qtd = float(EX.amount_to_precision(SYMBOL, total * w))
        if i == 0:
            EX.create_order(SYMBOL, 'market', l1, qtd)
        else:
            px = base * ((1 - off) if dir_ == 'long' else (1 + off))
            EX.create_order(SYMBOL, 'limit', l1, qtd, float(EX.price_to_precision(SYMBOL, px)))
    # Disjuntor com closePosition: serve a QUALQUER tamanho atual (C1 só, ou escada cheia)
    pxs = base * ((1 - STOP_PCT) if dir_ == 'long' else (1 + STOP_PCT))
    EX.create_order(SYMBOL, 'STOP_MARKET', l2, None, None,
                    {'stopPrice': float(EX.price_to_precision(SYMBOL, pxs)), 'closePosition': True})
    print(f'[CICLO {dir_.upper()}] base ${base:.1f} | disjuntor ${pxs:.1f}')
    save()

def encerrar(dir_, motivo):
    S['closing'] = True
    EX.cancel_all_orders(SYMBOL)
    p = posicao()                          # tamanho ATUAL (evita posição residual)
    if p:
        qtd = float(EX.amount_to_precision(SYMBOL, p['size']))
        EX.create_order(SYMBOL, 'market', 'sell' if dir_ == 'long' else 'buy',
                        qtd, None, {'reduceOnly': True})
    print(f'[CICLO ENCERRADO ({motivo})] {dir_}')
    S.update(side=None, closing=False, trail=False)
    save()

def gerenciar(p, df, preco):
    medio = p['entry']
    sgn = 1 if p['side'] == 'long' else -1
    lucro = (preco - medio) / medio * sgn

    if (EX.milliseconds() - S['t0']) > TIME_STOP_H * 3600000:
        return encerrar(p['side'], 'time-stop-72h')

    if not S['trail'] and lucro >= TRAIL_ON:
        S['trail'] = True                  # trailing de overshoot: congela o tamanho
        S['pico'] = preco
        try:
            EX.cancel_all_orders(SYMBOL)
        except Exception:
            pass
        print(f'[TRAILING ON] {p["side"]} +{lucro*100:.2f}% sobre o médio')

    if S['trail']:
        S['pico'] = max(S['pico'], preco) if sgn > 0 else min(S['pico'], preco)
        recuo = (S['pico'] - preco) / S['pico'] * sgn
        if recuo >= TRAIL_CB:
            return encerrar(p['side'], 'trailing')
    elif pd.notna(df['ema'].iloc[-1]):
        # alvo primário: toque na EMA20(1h) com ganho mínimo (PnL >= custos)
        toque = preco >= df['ema'].iloc[-1] if sgn > 0 else preco <= df['ema'].iloc[-1]
        ganho_min = preco >= medio * (1 + EMA_MIN_GAIN) if sgn > 0 else preco <= medio * (1 - EMA_MIN_GAIN)
        if toque and ganho_min:
            return encerrar(p['side'], 'ema20-take')

def guarda_dia():
    d = time.strftime('%Y-%m-%d', time.gmtime())
    saldo = float(EX.fetch_balance({'type': 'future'})['USDT']['total'])
    if S['dia'] != d:
        S['dia'] = d
        S['saldo_dia'] = saldo
        save()
    return saldo >= S['saldo_dia'] * (1 - DAILY_LOSS)

load()
setup()
while True:
    try:
        df = indicadores()
        k = df.iloc[-2]                    # último candle FECHADO
        preco = float(EX.fetch_ticker(SYMBOL)['last'])
        p = posicao()

        if p:
            gerenciar(p, df, preco)
        else:
            if S['side']:                  # posição sumiu: foi o disjuntor (server-side)
                if not S['closing']:
                    S['stop_ts'] = EX.milliseconds()
                    if S['side'] == 'long':
                        S['armed_l'] = False
                    if S['side'] == 'short':
                        S['armed_s'] = False
                    print('[DISJUNTOR] ciclo fechado pela corretora; cooldown iniciado')
                S.update(side=None, closing=False, trail=False)
                save()
            if EX.fetch_open_orders(SYMBOL):
                EX.cancel_all_orders(SYMBOL)
            if not guarda_dia():
                print('[PAUSA] limite de perda diária atingido')
                time.sleep(300)
                continue
            if EX.milliseconds() - S['stop_ts'] < COOLDOWN_H * 3600000:
                time.sleep(60)
                continue

            # histerese de reentrada (RSI volta a 40/60)
            if k['rsi'] >= REARM_L:
                S['armed_l'] = True
            if k['rsi'] <= REARM_S:
                S['armed_s'] = True

            # guarda de cascata: |retorno 24h| alto -> espera estabilização
            c = df['c']
            ret24 = (c.iloc[-2] / c.iloc[-26] - 1) * 100 if len(c) > 26 else 0.0
            cascata = abs(ret24) > CASCADE_PCT

            bloqueia_long = bloqueia_short = False
            if REGIME_EMA200:
                d1 = pd.DataFrame(EX.fetch_ohlcv(SYMBOL, '1d', limit=250),
                                  columns=['ts', 'o', 'h', 'l', 'c', 'v'])
                ema200 = float(d1['c'].ewm(span=200, adjust=False).mean().iloc[-1])
                bloqueia_long = k['c'] < ema200
                bloqueia_short = k['c'] > ema200

            s_long = (k['rsi'] <= RSI_L) and (k['c'] < k['bbl']) and S['armed_l'] and not bloqueia_long
            s_short = (k['rsi'] >= RSI_S) and (k['c'] > k['bbu']) and S['armed_s'] and not bloqueia_short

            print(f'[1H] ${preco:.1f} | RSI {k["rsi"]:.1f} | 24h {ret24:+.1f}% | '
                  f'armed L/S {S["armed_l"]}/{S["armed_s"]} | cascata {"SIM" if cascata else "nao"}')

            if s_long and not cascata:
                S['armed_l'] = False
                iniciar('long', float(preco))
            elif s_short and not cascata:
                S['armed_s'] = False
                iniciar('short', float(preco))
            save()
        time.sleep(15)
    except Exception as e:
        print('[ERRO]', e, '- reconectando em 15s')
        time.sleep(15)
