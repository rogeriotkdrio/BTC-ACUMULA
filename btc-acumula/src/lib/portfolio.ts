/**
 * Gestão da carteira (custo médio ponderado). Valores em BRL. Funções puras e testáveis.
 *
 * Regras:
 *  - Compra: custo = valor pago + taxa. Quantidade e custo acumulam → preço médio = custo / quantidade.
 *  - Venda : baixa de custo proporcional ao preço médio vigente.
 *            Resultado realizado = (valor recebido − taxa) − (preço médio × quantidade vendida).
 *  - Posição inicial é tratada como uma compra (tipo "initial").
 */
import type { Transaction } from "./types";

export interface Position {
  qty: number;
  /** custo remanescente (base de custo) em BRL */
  costBasis: number;
  /** preço médio ponderado em BRL por BTC */
  avgPrice: number;
  realized: number;
  /** soma de tudo que foi gasto em compras (incl. taxas) */
  totalBought: number;
  /** soma líquida recebida em vendas */
  totalSoldNet: number;
}

const ORDER: Record<string, number> = { initial: 0, buy: 1, sell: 2 };

export function sortTx(txs: Transaction[]): Transaction[] {
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : ORDER[a.t.type] - ORDER[b.t.type] || a.i - b.i))
    .map((x) => x.t);
}

const EPS = 1e-9;

export function emptyPosition(): Position {
  return { qty: 0, costBasis: 0, avgPrice: 0, realized: 0, totalBought: 0, totalSoldNet: 0 };
}

export function applyTx(p: Position, tx: Transaction): Position {
  const n = { ...p };
  if (tx.type === "sell") {
    if (tx.qty > p.qty + EPS) throw new Error("Quantidade vendida maior do que a quantidade em carteira.");
    const avg = p.qty > 0 ? p.costBasis / p.qty : 0;
    const costSold = avg * tx.qty;
    n.qty = Math.max(0, p.qty - tx.qty);
    n.costBasis = n.qty <= EPS ? 0 : p.costBasis - costSold;
    n.realized = p.realized + (tx.brl - tx.fee - costSold);
    n.totalSoldNet = p.totalSoldNet + (tx.brl - tx.fee);
  } else {
    const cost = tx.brl + tx.fee;
    n.qty = p.qty + tx.qty;
    n.costBasis = p.costBasis + cost;
    n.totalBought = p.totalBought + cost;
  }
  n.avgPrice = n.qty > EPS ? n.costBasis / n.qty : 0;
  return n;
}

export function computePosition(txs: Transaction[]): Position {
  return sortTx(txs).reduce(applyTx, emptyPosition());
}

/** Valida a lista inteira em ordem cronológica. Retorna mensagem de erro ou null. */
export function validateTransactions(txs: Transaction[]): string | null {
  try {
    computePosition(txs);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Transação inválida.";
  }
}

export interface Valuation {
  value: number; // patrimônio atual em BRL
  unrealized: number;
  unrealizedPct: number;
  /** resultado total (realizado + não realizado) sobre o total comprado */
  totalReturnPct: number;
}

export function valuate(p: Position, priceBrl: number): Valuation {
  const value = p.qty * priceBrl;
  const unrealized = value - p.costBasis;
  const unrealizedPct = p.costBasis > 0 ? (unrealized / p.costBasis) * 100 : 0;
  const totalReturnPct = p.totalBought > 0 ? ((value + p.totalSoldNet - p.totalBought) / p.totalBought) * 100 : 0;
  return { value, unrealized, unrealizedPct, totalReturnPct };
}

/** Dado dois entre (qtd, valor, preço), calcula o terceiro. */
export function completeTriplet(v: { qty?: number; brl?: number; price?: number }) {
  const { qty, brl, price } = v;
  if (qty && brl && !price) return { qty, brl, price: brl / qty };
  if (qty && price && !brl) return { qty, brl: qty * price, price };
  if (brl && price && !qty) return { qty: brl / price, brl, price };
  if (qty && brl && price) return { qty, brl, price };
  return null;
}

export interface EquityPoint {
  date: string;
  value: number;
  invested: number;
}

export type RangeKey = "7d" | "30d" | "90d" | "1y" | "all";
const RANGE_DAYS: Record<RangeKey, number> = { "7d": 7, "30d": 30, "90d": 90, "1y": 365, all: Infinity };

/** Evolução patrimonial usando fechamentos diários REAIS (BRL). Só gera pontos após a primeira transação. */
export function equitySeries(txs: Transaction[], daily: { date: string; close: number }[], range: RangeKey): EquityPoint[] {
  const sorted = sortTx(txs);
  if (sorted.length === 0 || daily.length === 0) return [];
  const first = sorted[0].date;
  const lastDate = daily[daily.length - 1].date;
  const lastMs = Date.parse(lastDate);
  const minDate = Number.isFinite(RANGE_DAYS[range]) ? new Date(lastMs - RANGE_DAYS[range] * 86400000).toISOString().slice(0, 10) : "0000";
  const out: EquityPoint[] = [];
  let p = emptyPosition();
  let k = 0;
  for (const c of daily) {
    while (k < sorted.length && sorted[k].date <= c.date) {
      p = applyTx(p, sorted[k]);
      k++;
    }
    if (c.date < first || c.date < minDate) continue;
    out.push({ date: c.date, value: p.qty * c.close, invested: p.costBasis });
  }
  return out;
}

// ---------------- Métricas de acumulação (regra D da auditoria — dca_models_study §12) ----------------

/** Drawdown máximo (%) de uma série de patrimônio — 0 se série vazia. */
export function maxDrawdown(values: number[]): number {
  let peak = -Infinity;
  let dd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    if (peak > 0) dd = Math.min(dd, (v / peak - 1) * 100);
  }
  return dd;
}

export interface EquitySnapshot {
  /** data ISO (yyyy-mm-dd) — 1 registro por dia */
  date: string;
  value: number;
}

/** Registra/atualiza o snapshot diário do patrimônio (substitui o registro do mesmo dia). */
export function recordSnapshot(list: EquitySnapshot[], date: string, value: number): EquitySnapshot[] {
  if (!Number.isFinite(value)) return list;
  const idx = list.findIndex((x) => x.date === date);
  const next = [...list];
  if (idx >= 0) next[idx] = { date, value };
  else next.push({ date, value });
  return next;
}

export interface AccumulationMetrics {
  btcTotal: number;
  investedTotal: number;
  avgPrice: number;
  equityBrl: number | null;
  equityUsd: number | null;
  /** rentabilidade sobre o capital efetivamente investido (%) */
  returnPct: number | null;
  reserveAvailable: number;
  /** % da reserva já utilizada (0-100) */
  reserveUsedPct: number;
  /** BTC acumulado por R$ 1.000 investido */
  btcPer1000: number | null;
  /** máxima perda histórica do patrimônio (%) — desde o primeiro snapshot registrado */
  maxPortfolioDd: number | null;
  ddHistoryDays: number;
}

export function accumulationMetrics(
  pos: Position,
  reserve: { balance: number; deposited: number; used: number },
  valueBrl: number | null,
  usdBrl: number | null,
  snapshots: EquitySnapshot[],
): AccumulationMetrics {
  const invested = pos.totalBought;
  const btcPer1000 = invested > 0 ? (pos.qty / invested) * 1000 : null;
  const returnPct = invested > 0 && valueBrl !== null ? ((valueBrl + reserve.balance) / invested - 1) * 100 : null;
  const eqUsd = valueBrl !== null && usdBrl && usdBrl > 0 ? valueBrl / usdBrl : null;
  return {
    btcTotal: pos.qty,
    investedTotal: invested,
    avgPrice: pos.avgPrice,
    equityBrl: valueBrl,
    equityUsd: eqUsd,
    returnPct,
    reserveAvailable: reserve.balance,
    reserveUsedPct: reserve.deposited > 0 ? (reserve.used / reserve.deposited) * 100 : 0,
    btcPer1000,
    maxPortfolioDd: snapshots.length >= 2 ? maxDrawdown(snapshots.map((x) => x.value)) : null,
    ddHistoryDays: snapshots.length,
  };
}
