/**
 * MOTOR COLHEITADEIRA v3 (arbitrado) — espelho em TypeScript do bot local (bot/colheitadeira.py).
 * Estratégia: reversão à média bidirecional em extremos de 1h, escada ponderada 4 camadas a 5x,
 * realização por toque na EMA20(1h) com trailing de overshoot, disjuntor de emergência.
 *
 * Regras de casa (herdadas do motor do app):
 *  - Funções puras; decisões só em candle FECHADO (penúltimo índice); sem informação futura.
 *  - A aba é um GUIA/SIMULADOR-SOMBRA: nunca executa ordens. O executor é o bot local.
 *  - Especificação completa e arbitragens: docs/COLHEITADEIRA.md.
 */
import { bollinger, ema, rsi } from "./indicators";
import type { Candle } from "./types";

// ---------------------------------------------------------------------------
// Configuração canônica v3 — idêntica ao bot (bot/colheitadeira.py)
// ---------------------------------------------------------------------------
export const CFG = {
  tf: "1h",
  lev: 5,
  /** Margem por ciclo em USDT (spec do usuário). Recomendação de banca ≥ 2× ciclo. */
  cycleMargin: 200,
  /** Gatilhos ULTRA-EXTREMO (spec v2 do usuário). */
  rsiLong: 18,
  rsiShort: 82,
  bbPeriod: 20,
  bbMult: 2.6,
  /** Escada ponderada: offsets desde o gatilho e peso de cada camada (soma 1.0). */
  offsets: [0, 0.015, 0.035, 0.06],
  weights: [0.1, 0.175, 0.275, 0.45],
  /** Realização: take-all no toque da EMA20(1h) com ganho mínimo; trailing para overshoot. */
  emaPeriod: 20,
  emaMinGain: 0.0005,
  trailOn: 0.012,
  trailCb: 0.008,
  /** Disjuntor de emergência ±8,5% da camada 1. */
  stopPct: 0.085,
  /** Proteções arbitrárias. */
  timeStopH: 72,
  cooldownH: 6,
  rearmLong: 40,
  rearmShort: 60,
  /** Guarda de cascata: |retorno 24h| acima disso bloqueia NOVOS ciclos (espera estabilização). */
  cascadePct: 12,
  feeTaker: 0.0005,
  feeMaker: 0.0002,
  /** Banca inicial do simulador-sombra. */
  bankStart: 400,
} as const;

export type Side = "LONG" | "SHORT";

// ---------------------------------------------------------------------------
// Visão de mercado (indicadores 1h) — reaproveita o motor de indicadores do app
// ---------------------------------------------------------------------------
export interface ColheitaView {
  closed: Candle | null;
  forming: Candle | null;
  /** RSI14 no candle fechado (o que o bot usa para decidir). */
  rsiClosed: number | null;
  /** RSI14 no candle em formação (apenas informativo). */
  rsiNow: number | null;
  bbuClosed: number | null;
  bblClosed: number | null;
  /** EMA20(1h) atual (região de realização). */
  ema20: number | null;
  /** Retorno 24h em % (guarda de cascata). */
  ret24h: number | null;
  /** Preço de referência: ticker ao vivo ou fechamento do candle em formação. */
  price: number;
}

const num = (v: number | undefined) => (v != null && Number.isFinite(v) ? v : null);

export function computeView(candles: Candle[], livePrice: number | null): ColheitaView | null {
  const n = candles.length;
  if (n < 60) return null;
  const close = candles.map((c) => c.close);
  const r = rsi(close, 14);
  const bb = bollinger(close, CFG.bbPeriod, CFG.bbMult);
  const e = ema(close, CFG.emaPeriod);
  const ic = n - 2;
  const iff = n - 1;
  const ret24 = n > 25 ? (close[iff] / close[iff - 24] - 1) * 100 : NaN;
  const price = livePrice ?? candles[iff].close;
  if (!Number.isFinite(price) || price <= 0) return null;
  return {
    closed: candles[ic] ?? null,
    forming: candles[iff] ?? null,
    rsiClosed: num(r[ic]),
    rsiNow: num(r[iff]),
    bbuClosed: num(bb.upper[ic]),
    bblClosed: num(bb.lower[ic]),
    ema20: num(e[iff]),
    ret24h: Number.isFinite(ret24) ? ret24 : null,
    price,
  };
}

// ---------------------------------------------------------------------------
// Escada ponderada
// ---------------------------------------------------------------------------
export interface LadderRow {
  idx: number;
  offsetPct: number;
  weightPct: number;
  margin: number;
  notional: number;
  price: number;
  qty: number;
}

export function buildLadder(trigger: number, side: Side): LadderRow[] {
  const sgn = side === "LONG" ? -1 : 1;
  return CFG.offsets.map((o, k) => {
    const margin = CFG.cycleMargin * CFG.weights[k];
    const price = trigger * (1 + sgn * o);
    const notional = margin * CFG.lev;
    return { idx: k + 1, offsetPct: o * 100, weightPct: CFG.weights[k] * 100, margin, notional, price, qty: notional / price };
  });
}

/** Preço médio se TODAS as camadas preencherem (média harmônica ponderada pela margem). */
export function weightedAvg(rows: LadderRow[]): number {
  const m = rows.reduce((a, r) => a + r.margin, 0);
  const d = rows.reduce((a, r) => a + r.margin / r.price, 0);
  return d > 0 ? m / d : NaN;
}

export function breakerPrice(trigger: number, side: Side): number {
  return trigger * (1 + (side === "LONG" ? -1 : 1) * CFG.stopPct);
}

// ---------------------------------------------------------------------------
// Simulador-sombra — máquina de estados espelhando o bot
// ---------------------------------------------------------------------------
export interface ShadowLayer {
  idx: number;
  price: number;
  qty: number;
  margin: number;
  filled: boolean;
  canceled: boolean;
  filledAt: number | null;
  /** true se o operador ajustou o preço manualmente (auditoria usa o preço real dele). */
  edited?: boolean;
}

export interface ShadowCycle {
  side: Side;
  openedAt: number;
  /** Preço da camada 1 (base do ciclo). */
  base: number;
  layers: ShadowLayer[];
  filledQty: number;
  avgPrice: number | null;
  breaker: number;
  trailOn: boolean;
  peak: number | null;
  /** Modo auditor: true quando o operador confirmou que posicionou as ordens na corretora. */
  placed?: boolean;
  placedAt?: number | null;
}

export type EvKind = "TRIGGER" | "LAYER" | "TRAIL_ON" | "HARVEST" | "BREAKER" | "TIME_STOP" | "ARM" | "COOLDOWN_END" | "INFO" | "PLACED" | "EDIT";

export interface ShadowEvent {
  t: number;
  kind: EvKind;
  side?: Side;
  msg: string;
  pnl?: number;
}

export interface ShadowHistoryItem {
  side: Side;
  openedAt: number;
  closedAt: number;
  reason: string;
  pnl: number;
  layersFilled: number;
  avg: number | null;
  exit: number;
  bankAfter: number;
}

export interface ShadowState {
  v: 3;
  bank: number;
  cycle: ShadowCycle | null;
  armed: { LONG: boolean; SHORT: boolean };
  cooldownUntil: number;
  harvests: number;
  breakers: number;
  log: ShadowEvent[];
  history: ShadowHistoryItem[];
}

export const SHADOW_KEY = "colheita:shadow:v3";

export function newShadowState(): ShadowState {
  return { v: 3, bank: CFG.bankStart, cycle: null, armed: { LONG: true, SHORT: true }, cooldownUntil: 0, harvests: 0, breakers: 0, log: [], history: [] };
}

export function sanitizeShadow(raw: unknown): ShadowState {
  const s = newShadowState();
  if (!raw || typeof raw !== "object") return s;
  const r = raw as Partial<ShadowState>;
  if (r.v !== 3) return s;
  return {
    v: 3,
    bank: typeof r.bank === "number" ? r.bank : s.bank,
    cycle: r.cycle
      ? { ...r.cycle, placed: r.cycle.placed === true, placedAt: r.cycle.placedAt ?? null }
      : null,
    armed: { LONG: r.armed?.LONG ?? true, SHORT: r.armed?.SHORT ?? true },
    cooldownUntil: typeof r.cooldownUntil === "number" ? r.cooldownUntil : 0,
    harvests: typeof r.harvests === "number" ? r.harvests : 0,
    breakers: typeof r.breakers === "number" ? r.breakers : 0,
    log: Array.isArray(r.log) ? r.log.slice(-300) : [],
    history: Array.isArray(r.history) ? r.history.slice(0, 100) : [],
  };
}

export interface StepInput {
  now: number;
  closed: Candle | null;
  forming: Candle | null;
  livePrice: number | null;
  rsiClosed: number | null;
  bbuClosed: number | null;
  bblClosed: number | null;
  ema20: number | null;
  ret24h: number | null;
}

export interface StepResult {
  state: ShadowState;
  events: ShadowEvent[];
}

const sgnOf = (side: Side) => (side === "LONG" ? 1 : -1);

function refreshCycle(cyc: ShadowCycle) {
  let q = 0;
  let cost = 0;
  for (const L of cyc.layers) {
    if (L.filled) {
      q += L.qty;
      cost += L.qty * L.price;
    }
  }
  cyc.filledQty = q;
  cyc.avgPrice = q > 0 ? cost / q : null;
}

function closeCycle(st: ShadowState, cyc: ShadowCycle, exit: number, reason: string, kind: EvKind, now: number, events: ShadowEvent[]) {
  const sgn = sgnOf(cyc.side);
  let pnl = 0;
  let fees = 0;
  let filled = 0;
  for (const L of cyc.layers) {
    if (!L.filled) continue;
    filled++;
    fees += L.qty * L.price * (L.idx === 1 ? CFG.feeTaker : CFG.feeMaker);
    pnl += L.qty * (exit - L.price) * sgn;
  }
  fees += cyc.filledQty * exit * CFG.feeTaker;
  pnl -= fees;
  st.bank += pnl;
  if (kind === "BREAKER") st.breakers++;
  else st.harvests++;
  st.history.unshift({ side: cyc.side, openedAt: cyc.openedAt, closedAt: now, reason, pnl, layersFilled: filled, avg: cyc.avgPrice, exit, bankAfter: st.bank });
  events.push({ t: now, kind, side: cyc.side, msg: `${cyc.side} encerrado (${reason}) @ ${exit.toFixed(1)} · ${filled}/4 camadas · PnL ${pnl >= 0 ? "+" : ""}${pnl.toFixed(2)} USDT`, pnl });
  st.cycle = null;
}

/** Um passo da simulação (idempotente por candle fechado). Segue a ordem exata do bot. */
export function stepShadow(prev: ShadowState, inp: StepInput): StepResult {
  const st: ShadowState = {
    ...prev,
    armed: { ...prev.armed },
    log: prev.log.slice(),
    history: prev.history.slice(),
    cycle: prev.cycle
      ? { ...prev.cycle, layers: prev.cycle.layers.map((L) => ({ ...L })) }
      : null,
  };
  const events: ShadowEvent[] = [];
  const push = (e: ShadowEvent) => {
    events.push(e);
    st.log.push(e);
  };
  st.log = st.log.slice(-300);

  const { closed, forming, now } = inp;
  const price = inp.livePrice ?? forming?.close ?? null;
  if (!closed || !price || price <= 0) return { state: st, events: [] };

  if (st.cycle) {
    const cyc = st.cycle;
    const sgn = sgnOf(cyc.side);

    // 1) preenchimento de camadas limite (ordens reais do bot ficam na corretora; aqui, intrabar)
    for (const L of cyc.layers) {
      if (L.filled || L.canceled || L.idx === 1) continue;
      const hit = cyc.side === "LONG" ? (forming?.low ?? price) <= L.price : (forming?.high ?? price) >= L.price;
      if (hit) {
        L.filled = true;
        L.filledAt = forming?.openTime ?? now;
        push({ t: now, kind: "LAYER", side: cyc.side, msg: `Camada ${L.idx} preenchida @ ${L.price.toFixed(1)} (${L.margin.toFixed(0)} USDT margem)` });
      }
    }
    refreshCycle(cyc);

    // 2) disjuntor de emergência (STOP_MARKET na corretora — checa intrabar)
    const brkHit = cyc.side === "LONG" ? (forming?.low ?? price) <= cyc.breaker : (forming?.high ?? price) >= cyc.breaker;
    if (brkHit) {
      closeCycle(st, cyc, cyc.breaker, "DISJUNTOR", "BREAKER", now, events);
      st.cooldownUntil = now + CFG.cooldownH * 3_600_000;
      st.armed[cyc.side] = false;
      return { state: st, events };
    }

    // 3) time stop 72h
    if (now - cyc.openedAt > CFG.timeStopH * 3_600_000) {
      closeCycle(st, cyc, price, "TIME STOP 72h", "TIME_STOP", now, events);
      return { state: st, events };
    }

    // 4) realização: EMA20 take-all (primário) e trailing (overshoot)
    const avg = cyc.avgPrice;
    if (avg && cyc.filledQty > 0) {
      const profit = ((price - avg) / avg) * sgn;
      if (!cyc.trailOn && profit >= CFG.trailOn) {
        cyc.trailOn = true;
        cyc.peak = price;
        for (const L of cyc.layers) if (!L.filled) L.canceled = true; // congela o tamanho (como o bot)
        push({ t: now, kind: "TRAIL_ON", side: cyc.side, msg: `Trailing ativado (${(profit * 100).toFixed(2)}% sobre o médio) · camadas restantes canceladas` });
      }
      if (cyc.trailOn && cyc.peak != null) {
        cyc.peak = sgn > 0 ? Math.max(cyc.peak, price) : Math.min(cyc.peak, price);
        const giveback = ((cyc.peak - price) / cyc.peak) * sgn;
        if (giveback >= CFG.trailCb) {
          closeCycle(st, cyc, price, "TRAILING", "HARVEST", now, events);
          return { state: st, events };
        }
      } else if (inp.ema20) {
        const touch = cyc.side === "LONG" ? (forming?.high ?? price) >= inp.ema20 : (forming?.low ?? price) <= inp.ema20;
        const minGain = sgn > 0 ? price >= avg * (1 + CFG.emaMinGain) : price <= avg * (1 - CFG.emaMinGain);
        if (touch && minGain) {
          closeCycle(st, cyc, price, "EMA20(1h)", "HARVEST", now, events);
          return { state: st, events };
        }
      }
    }
    return { state: st, events };
  }

  // --- sem ciclo aberto ---
  // cooldown pós-disjuntor (ordem do bot: cooldown impede tudo, inclusive rearm)
  if (st.cooldownUntil > 0 && now >= st.cooldownUntil) {
    st.cooldownUntil = 0;
    push({ t: now, kind: "COOLDOWN_END", msg: `Cooldown pós-disjuntor encerrado (${CFG.cooldownH}h)` });
  }
  const inCooldown = st.cooldownUntil > 0 && now < st.cooldownUntil;
  if (inCooldown || st.bank < CFG.cycleMargin) return { state: st, events };

  // re-arm por histerese (RSI volta a 40/60) — cascata NÃO bloqueia rearm (paridade com o bot)
  const rc = inp.rsiClosed;
  if (rc != null) {
    if (!st.armed.LONG && rc >= CFG.rearmLong) {
      st.armed.LONG = true;
      push({ t: now, kind: "ARM", side: "LONG", msg: `Lado LONG rearmado (RSI ${rc.toFixed(1)} ≥ ${CFG.rearmLong})` });
    }
    if (!st.armed.SHORT && rc <= CFG.rearmShort) {
      st.armed.SHORT = true;
      push({ t: now, kind: "ARM", side: "SHORT", msg: `Lado SHORT rearmado (RSI ${rc.toFixed(1)} ≤ ${CFG.rearmShort})` });
    }
  }

  // guarda de cascata: |retorno 24h| > limite pausa NOVOS ciclos (espera estabilização)
  const cascade = inp.ret24h != null && Math.abs(inp.ret24h) > CFG.cascadePct;
  if (cascade) return { state: st, events };

  // gatilho no candle FECHADO (idêntico ao bot)
  const cc = closed.close;
  const canLong = rc != null && rc <= CFG.rsiLong && inp.bblClosed != null && cc < inp.bblClosed && st.armed.LONG;
  const canShort = rc != null && rc >= CFG.rsiShort && inp.bbuClosed != null && cc > inp.bbuClosed && st.armed.SHORT;
  if (!canLong && !canShort) return { state: st, events };
  const side: Side = canLong ? "LONG" : "SHORT";
  const base = forming?.open ?? price;

  const rows = buildLadder(base, side);
  st.cycle = {
    side,
    openedAt: now,
    base,
    layers: rows.map((r) => ({ idx: r.idx, price: r.price, qty: r.qty, margin: r.margin, filled: r.idx === 1, canceled: false, filledAt: r.idx === 1 ? now : null })),
    filledQty: rows[0].qty,
    avgPrice: rows[0].price,
    breaker: breakerPrice(base, side),
    trailOn: false,
    peak: null,
  };
  st.armed[side] = false;
  push({
    t: now,
    kind: "TRIGGER",
    side,
    msg: `CICLO ${side} aberto @ ${base.toFixed(1)} · RSI ${rc?.toFixed(1)} · camadas 2-4 limit (${side === "LONG" ? "−" : "+"}1,5/3,5/6%) · disjuntor ${st.cycle.breaker.toFixed(1)}`,
  });
  return { state: st, events };
}

// ---------------------------------------------------------------------------
// Helpers de exibição
// ---------------------------------------------------------------------------
export function cyclePnl(cyc: ShadowCycle, price: number): number | null {
  if (!cyc.avgPrice || cyc.filledQty <= 0) return null;
  const sgn = sgnOf(cyc.side);
  let fees = 0;
  let pnl = 0;
  for (const L of cyc.layers) {
    if (!L.filled) continue;
    fees += L.qty * L.price * (L.idx === 1 ? CFG.feeTaker : CFG.feeMaker);
    pnl += L.qty * (price - L.price) * sgn;
  }
  fees += cyc.filledQty * price * CFG.feeTaker;
  return pnl - fees;
}

export function filledCount(cyc: ShadowCycle): number {
  return cyc.layers.filter((L) => L.filled).length;
}

// ---------------------------------------------------------------------------
// Modo AUDITOR — o operador posiciona as ordens programadas e o app audita
// ---------------------------------------------------------------------------
export interface TransformResult {
  state: ShadowState;
  event: ShadowEvent | null;
}

/** Confirma que o pacote de ordens foi posicionado na corretora → auditoria ativa. */
export function placeDossier(prev: ShadowState): TransformResult {
  if (!prev.cycle || prev.cycle.placed) return { state: prev, event: null };
  const now = Date.now();
  const cyc: ShadowCycle = { ...prev.cycle, placed: true, placedAt: now };
  const ev: ShadowEvent = { t: now, kind: "PLACED", side: cyc.side, msg: `Ordens confirmadas na corretora — auditoria ativa (${filledCount(cyc)}/4 camadas já executadas)` };
  return { state: { ...prev, cycle: cyc, log: [...prev.log, ev].slice(-300) }, event: ev };
}

/** Ajusta o preço real de uma ordem limite pendente (margem constante; qty recalculada). */
export function editLayerPrice(prev: ShadowState, idx: number, price: number): TransformResult {
  if (!prev.cycle || !Number.isFinite(price) || price <= 0) return { state: prev, event: null };
  const cyc = prev.cycle;
  const L = cyc.layers.find((x) => x.idx === idx);
  if (!L || L.filled || L.canceled || L.idx === 1) return { state: prev, event: null };
  const now = Date.now();
  const layers = cyc.layers.map((x) => (x.idx === idx ? { ...x, price, qty: (x.margin * CFG.lev) / price, edited: true } : x));
  const ev: ShadowEvent = { t: now, kind: "EDIT", side: cyc.side, msg: `Preço da C${idx} ajustado para ${fmtPx(price)} (${fmtQty(layers[idx - 1].qty)} BTC) — auditoria passa a usar o seu preço real` };
  return { state: { ...prev, cycle: { ...cyc, layers }, log: [...prev.log, ev].slice(-300) }, event: ev };
}

/** Estado legível de cada ordem do pacote para a tabela de auditoria. */
export type OrderAudit = "PENDENTE" | "EXECUTADA" | "CANCELADA";

export function auditState(L: ShadowLayer): OrderAudit {
  if (L.filled) return "EXECUTADA";
  if (L.canceled) return "CANCELADA";
  return "PENDENTE";
}

export function distToBreakerPct(cyc: ShadowCycle, price: number): number {
  return ((cyc.breaker - price) / price) * 100 * sgnOf(cyc.side);
}

// ---------------------------------------------------------------------------
// Avaliação de status para a aba (guia de oportunidade)
// ---------------------------------------------------------------------------
export type StatusKind = "SEM_DADOS" | "CICLO" | "GATILHO" | "PREPARA" | "AGUARDAR";
export type Tone = "green" | "orange" | "red" | "gray" | "yellow";

export interface Assessment {
  kind: StatusKind;
  side?: Side;
  tone: Tone;
  headline: string;
  detail: string;
  cascade: boolean;
}

export function assess(v: ColheitaView, st: ShadowState): Assessment {
  const cascade = v.ret24h != null && Math.abs(v.ret24h) > CFG.cascadePct;
  if (st.cycle) {
    const cyc = st.cycle;
    const pnl = cyclePnl(cyc, v.price);
    const d = distToBreakerPct(cyc, v.price);
    if (!cyc.placed) {
      return {
        kind: "CICLO",
        side: cyc.side,
        tone: "yellow",
        headline: `POSIIONE O PACOTE ${cyc.side}`,
        detail: `O gatilho abriu o pacote de ordens (${cyc.base.toFixed(1)}). Posicione as ordens do cartão FAÇA ISSO na Binance Futures e confirme com "Ordens posicionadas ✓" para ativar a auditoria.`,
        cascade,
      };
    }
    return {
      kind: "CICLO",
      side: cyc.side,
      tone: cyc.side === "LONG" ? "green" : "orange",
      headline: `AUDITORIA ATIVA — ${cyc.side}`,
      detail: `${filledCount(cyc)}/4 camadas executadas · médio ${cyc.avgPrice?.toFixed(1) ?? "—"} · PnL ${pnl != null ? (pnl >= 0 ? "+" : "") + pnl.toFixed(2) : "—"} USDT · disjuntor a ${d.toFixed(1)}%${cyc.trailOn ? " · TRAILING ON" : ""} · sente e aguarde: o app avisa cada execução.`,
      cascade,
    };
  }
  const rc = v.rsiClosed;
  const cc = v.closed?.close ?? null;
  const now = Date.now();
  const inCooldown = st.cooldownUntil > 0 && now < st.cooldownUntil;
  const triggerSide: Side | null =
    rc != null && cc != null && v.bblClosed != null && rc <= CFG.rsiLong && cc < v.bblClosed && st.armed.LONG
      ? "LONG"
      : rc != null && cc != null && v.bbuClosed != null && rc >= CFG.rsiShort && cc > v.bbuClosed && st.armed.SHORT
        ? "SHORT"
        : null;
  if (triggerSide) {
    const blocked = cascade || inCooldown || st.bank < CFG.cycleMargin;
    return {
      kind: "GATILHO",
      side: triggerSide,
      tone: blocked ? "yellow" : triggerSide === "LONG" ? "green" : "orange",
      headline: blocked ? `GATILHO ${triggerSide} BLOQUEADO` : `GATILHO ${triggerSide} — O BOT ABRIRIA CICLO`,
      detail: blocked
        ? `Sinal presente, mas ${cascade ? "guarda de cascata (|24h| > 12%)" : inCooldown ? "cooldown pós-disjuntor" : "banca insuficiente"} segura a entrada. Aguardando estabilização.`
        : `RSI ${rc?.toFixed(1)} com fechamento fora da banda ${triggerSide === "LONG" ? "inferior" : "superior"} (2,6σ). Abertura de ciclo ${triggerSide} no próximo tick do bot.`,
      cascade,
    };
  }
  if (rc != null && rc <= 30 && v.bblClosed != null && cc != null) {
    const gap = ((v.bblClosed - cc) / cc) * 100;
    return {
      kind: "PREPARA",
      side: "LONG",
      tone: "gray",
      headline: "PREPARAÇÃO LONG",
      detail: `RSI ${rc.toFixed(1)} (alvo ≤${CFG.rsiLong}) · banda inferior a ${gap >= 0 ? "+" : ""}${gap.toFixed(2)}% · mantenha o bot ligado.`,
      cascade,
    };
  }
  if (rc != null && rc >= 70 && v.bbuClosed != null && cc != null) {
    const gap = ((cc - v.bbuClosed) / v.bbuClosed) * 100;
    return {
      kind: "PREPARA",
      side: "SHORT",
      tone: "gray",
      headline: "PREPARAÇÃO SHORT",
      detail: `RSI ${rc.toFixed(1)} (alvo ≥${CFG.rsiShort}) · banda superior a ${gap >= 0 ? "+" : ""}${gap.toFixed(2)}% · mantenha o bot ligado.`,
      cascade,
    };
  }
  return {
    kind: "AGUARDAR",
    tone: "gray",
    headline: "AGUARDAR EXTREMO",
    detail: rc != null ? `RSI ${rc.toFixed(1)} em zona neutra. O sistema só atua em capitulação (≤${CFG.rsiLong}) ou euforia (≥${CFG.rsiShort}).` : "Aquecendo indicadores.",
    cascade,
  };
}

// ---------------------------------------------------------------------------
// Alertas locais (mesmo padrão de lib/notifications.ts — sem repetição)
// ---------------------------------------------------------------------------
export interface PlannedAlert {
  key: string;
  title: string;
  body: string;
}

const ALERT_KINDS: EvKind[] = ["TRIGGER", "HARVEST", "BREAKER", "TIME_STOP"];

export function planAlerts(events: ShadowEvent[], sent: Record<string, number>, now: number, minGapMs = 60_000): { alerts: PlannedAlert[]; sent: Record<string, number> } {
  const next = { ...sent };
  const alerts: PlannedAlert[] = [];
  const relevant = events.filter((e) => ALERT_KINDS.includes(e.kind));
  const last = relevant[relevant.length - 1];
  if (!last) return { alerts, sent: next };
  const key = `${last.kind}:${last.t}`;
  if (next[key]) return { alerts, sent: next };
  if (now - Math.max(0, ...Object.values(next)) < minGapMs && Object.keys(next).length > 0) return { alerts, sent: next };
  const tag = "Guia Colheitadeira — simulador informativo, não é recomendação.";
  if (last.kind === "TRIGGER") {
    alerts.push({
      key,
      title: `🎯 Gatilho ${last.side}: ciclo ${last.side} abriria agora`,
      body: `${last.msg}. ${tag}`,
    });
  } else if (last.kind === "HARVEST") {
    alerts.push({ key, title: `🌾 Colheita realizada (${last.pnl != null && last.pnl >= 0 ? "+" : ""}${last.pnl?.toFixed(2)} USDT)`, body: `${last.msg}. ${tag}` });
  } else if (last.kind === "BREAKER") {
    alerts.push({ key, title: `🛑 Disjuntor de emergência (${last.pnl?.toFixed(2)} USDT)`, body: `${last.msg}. Cooldown de ${CFG.cooldownH}h antes de novo ciclo. ${tag}` });
  } else {
    alerts.push({ key, title: "⏱ Time stop 72h", body: `${last.msg}. ${tag}` });
  }
  next[key] = now;
  return { alerts, sent: next };
}

// ---------------------------------------------------------------------------
// Rótulos
// ---------------------------------------------------------------------------
export const REASON_LABEL: Record<string, string> = {
  "EMA20(1h)": "alvo EMA20",
  TRAILING: "trailing",
  DISJUNTOR: "disjuntor",
  "TIME STOP 72h": "time stop",
};

// ---------------------------------------------------------------------------
// Plano manual "FAÇA ISSO" — a operação pronta para execução manual na
// Binance Futures, com todas as especificações de preço/quantidade.
// Os números vêm dos MESMOS cálculos do simulador-sombra (buildLadder/breaker).
// ---------------------------------------------------------------------------
export type PlanKind = "MERCADO" | "LIMITE" | "DISJUNTOR" | "ALVO";

export interface PlanStep {
  idx: number;
  kind: PlanKind;
  action: "COMPRAR" | "VENDER" | "FECHAR";
  /** Quantidade em BTC já com o stepSize de 0,001 da Binance aplicado (arredondamento para baixo). */
  qtyBtc: number | null;
  price: number | null;
  offsetPct: number | null;
  margin: number | null;
  note: string;
}

export interface ManualPlan {
  side: Side;
  base: number;
  ema20: number | null;
  steps: PlanStep[];
  avgIfFilled: number;
  totalMargin: number;
  maxNotional: number;
  breaker: number;
}

/** Quantidade em BTC como a Binance aceita (stepSize 0,001 — sempre para baixo). */
export const fmtQty = (q: number) => (Math.floor(q * 1000) / 1000).toFixed(3);
/** Preço com 1 decimal (tickSize 0,1). */
export const fmtPx = (p: number) => p.toFixed(1);

export function buildManualPlan(side: Side, base: number, ema20: number | null): ManualPlan {
  if (!Number.isFinite(base) || base <= 0) return { side, base: NaN, ema20, steps: [], avgIfFilled: NaN, totalMargin: CFG.cycleMargin, maxNotional: CFG.cycleMargin * CFG.lev, breaker: NaN };
  const rows = buildLadder(base, side);
  const steps: PlanStep[] = rows.map((r) => ({
    idx: r.idx,
    kind: r.idx === 1 ? "MERCADO" : "LIMITE",
    action: side === "LONG" ? "COMPRAR" : "VENDER",
    qtyBtc: r.qty,
    price: r.price,
    offsetPct: r.offsetPct,
    margin: r.margin,
    note: r.idx === 1 ? "a mercado, imediato no fechamento do gatilho" : "ordem limite (maker) descansando na corretora",
  }));
  const brk = breakerPrice(base, side);
  steps.push({
    idx: 5,
    kind: "DISJUNTOR",
    action: "FECHAR",
    qtyBtc: null,
    price: brk,
    offsetPct: null,
    margin: null,
    note: "STOP-MARKET fecha TUDO automaticamente ao tocar (proteção server-side)",
  });
  steps.push({
    idx: 6,
    kind: "ALVO",
    action: "FECHAR",
    qtyBtc: null,
    price: ema20,
    offsetPct: null,
    margin: null,
    note: "feche TUDO a mercado quando o preço tocar a EMA20(1h)",
  });
  return { side, base, ema20, steps, avgIfFilled: weightedAvg(rows), totalMargin: CFG.cycleMargin, maxNotional: CFG.cycleMargin * CFG.lev, breaker: brk };
}

/** Texto pronto para acompanhar/colar — versão textual do cartão. */
export function planToText(plan: ManualPlan): string {
  const sell = plan.side === "LONG" ? "COMPRAR" : "VENDER";
  const buy = plan.side === "LONG" ? "VENDER" : "COMPRAR";
  const close = `FECHAR TUDO (${buy} a mercado, reduceOnly)`;
  const L: string[] = [];
  L.push(`FAÇA ISSO — COLHEITADEIRA ${plan.side} (base ${fmtPx(plan.base)})`);
  for (const s of plan.steps) {
    if (s.kind === "MERCADO" || s.kind === "LIMITE") {
      const off = s.offsetPct ? ` (${plan.side === "LONG" ? "−" : "+"}${s.offsetPct.toFixed(1)}%)` : "";
      L.push(`${s.idx}. ${s.kind} ${sell} ${fmtQty(s.qtyBtc ?? 0)} BTC @ ${fmtPx(s.price ?? 0)}${off} — ${s.note} [margem ${s.margin?.toFixed(0)} USDT]`);
    } else if (s.kind === "DISJUNTOR") {
      L.push(`${s.idx}. DISJUNTOR ${close} @ ${fmtPx(s.price ?? 0)} (±8,5%) — ${s.note}`);
    } else {
      L.push(`${s.idx}. ALVO ${close} quando tocar ${s.price != null ? fmtPx(s.price) : "EMA20(1h)"} — ${s.note}`);
    }
  }
  L.push(`Médio se encher: ${fmtPx(plan.avgIfFilled)} | Margem total: ${plan.totalMargin.toFixed(0)} USDT | 5x ISOLADA | Nocional máx: ${plan.maxNotional.toFixed(0)} USDT`);
  L.push("Valide alavancagem e margem disponível antes de enviar. Guia informativo — não é recomendação.");
  return L.join("\n");
}

export interface Directive {
  headline: string;
  detail: string;
}

/** Próxima ação do operador durante um ciclo vivo (ordem do bot; modo auditor ajusta o texto). */
export function nextDirective(cyc: ShadowCycle, ema20: number | null, price: number, placed = false): Directive {
  const sell = cyc.side === "LONG" ? "COMPRAR" : "VENDER";
  const pending = cyc.layers.find((L) => !L.filled && !L.canceled);
  if (pending) {
    const off = CFG.offsets[pending.idx - 1] * 100;
    if (placed) {
      const dist = ((pending.price - price) / price) * 100 * sgnOf(cyc.side);
      return {
        headline: `Aguardando a ordem C${pending.idx} executar`,
        detail: `LIMITE ${sell} ${fmtQty(pending.qty)} BTC @ ${fmtPx(pending.price)} (faltam ${Math.abs(dist).toFixed(2)}% do preço atual). Nada a fazer: a ordem está na corretora. Se o preço chegar, ela executa sozinha — o app avisa.`,
      };
    }
    return {
      headline: `Deixe descansando a ordem LIMITE C${pending.idx}`,
      detail: `${sell} ${fmtQty(pending.qty)} BTC @ ${fmtPx(pending.price)} (${cyc.side === "LONG" ? "−" : "+"}${off.toFixed(1)}%) na Binance Futures. Não a cancele: ela é parte do médio. Disjuntor ${fmtPx(cyc.breaker)} já deve estar posicionado.`,
    };
  }
  if (cyc.trailOn && cyc.peak != null) {
    const alvo = cyc.side === "LONG" ? cyc.peak * (1 - CFG.trailCb) : cyc.peak * (1 + CFG.trailCb);
    return {
      headline: placed ? "FECHE TUDO no recuo de 0,8% do pico" : "Trailing ativo — feche TUDO no recuo de 0,8% do pico",
      detail: `Pico ${fmtPx(cyc.peak)} → gatilho de saída ${fmtPx(alvo)} (agora ${fmtPx(price)}). Ao disparar: ${sell === "COMPRAR" ? "VENDER" : "COMPRAR"} ${fmtQty(cyc.filledQty)} BTC a mercado reduceOnly e cancelar ordens.`,
    };
  }
  return {
    headline: placed ? "FECHE TUDO no toque da EMA20(1h)" : "Alvo: feche TUDO no toque da EMA20(1h)",
    detail: `Posição atual ${fmtQty(cyc.filledQty)} BTC (médio ${cyc.avgPrice ? fmtPx(cyc.avgPrice) : "—"}). Feche a mercado reduceOnly quando o preço tocar ${ema20 != null ? fmtPx(ema20) : "a EMA20"} (agora ${fmtPx(price)}), com ganho ≥ custos sobre o médio.`,
  };
}
