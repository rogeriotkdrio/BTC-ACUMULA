/** Planejamento: reserva de oportunidade, simulador de aportes e metas. Funções puras. */
import type { Goal, ReserveEntry } from "./types";

export interface ReserveSummary {
  balance: number;
  deposited: number;
  used: number;
  /** % da reserva sobre (reserva + capital já investido na estratégia) */
  pctOfStrategyCapital: number;
}

export function summarizeReserve(entries: ReserveEntry[], investedCost: number): ReserveSummary {
  const deposited = entries.filter((e) => e.kind === "deposit").reduce((s, e) => s + e.brl, 0);
  const used = entries.filter((e) => e.kind === "withdraw").reduce((s, e) => s + e.brl, 0);
  const balance = deposited - used;
  const cap = balance + investedCost;
  return { balance, deposited, used, pctOfStrategyCapital: cap > 0 ? (balance / cap) * 100 : 0 };
}

export function validateReserve(entries: ReserveEntry[]): string | null {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === "deposit" ? -1 : 1));
  let bal = 0;
  for (const e of sorted) {
    bal += e.kind === "deposit" ? e.brl : -e.brl;
    if (bal < -1e-9) return "A retirada é maior que o saldo da reserva.";
  }
  return null;
}

export function splitMonthly(monthly: number, immediatePct: number) {
  const pct = Math.max(0, Math.min(100, immediatePct));
  const immediate = (monthly * pct) / 100;
  return { immediate, reserve: monthly - immediate };
}

export interface SimInput {
  btcNow: number;
  walletValueBrl: number;
  monthlyBrl: number;
  avgBuyPriceUsd: number;
  futurePriceUsd: number;
  months: number;
  usdBrl: number;
}

export interface SimResult {
  btcFromContributions: number;
  btcTotal: number;
  investedContributions: number;
  futureWalletValueBrl: number;
  futureContributionsValueBrl: number;
  profitBrl: number; // sobre os aportes
  returnPct: number; // sobre os aportes
}

export function simulate(i: SimInput): SimResult | null {
  if (!(i.avgBuyPriceUsd > 0) || !(i.usdBrl > 0) || i.months < 0 || i.monthlyBrl < 0) return null;
  const invested = i.monthlyBrl * i.months;
  const btcFromContributions = invested / (i.avgBuyPriceUsd * i.usdBrl);
  const btcTotal = i.btcNow + btcFromContributions;
  const priceBrl = i.futurePriceUsd * i.usdBrl;
  const futureContributionsValueBrl = btcFromContributions * priceBrl;
  const profitBrl = futureContributionsValueBrl - invested;
  return {
    btcFromContributions,
    btcTotal,
    investedContributions: invested,
    futureWalletValueBrl: btcTotal * priceBrl,
    futureContributionsValueBrl,
    profitBrl,
    returnPct: invested > 0 ? (profitBrl / invested) * 100 : 0,
  };
}

export interface GoalProgress {
  current: number;
  target: number;
  pct: number;
  remaining: number;
  unit: "BRL" | "BTC";
  /** BTC necessário (meta em BRL) ao preço hipotético, ou BTC alvo (meta em BTC). */
  btcNeeded: number | null;
  /** valor projetado da carteira ao preço hipotético */
  projectedValueBrl: number | null;
  /** meta atingida ao preço hipotético? */
  reachedAtHypothetical: boolean | null;
}

export function goalProgress(goal: Goal, btcQty: number, valueBrl: number, usdBrl: number | null): GoalProgress {
  const isBrl = goal.kind === "brl";
  const current = isBrl ? valueBrl : btcQty;
  const pct = goal.target > 0 ? Math.min(100, (current / goal.target) * 100) : 0;
  const hyp = goal.hypotheticalPriceUsd && usdBrl ? goal.hypotheticalPriceUsd * usdBrl : null;
  const projected = hyp ? btcQty * hyp : null;
  return {
    current,
    target: goal.target,
    pct,
    remaining: Math.max(0, goal.target - current),
    unit: isBrl ? "BRL" : "BTC",
    btcNeeded: isBrl ? (hyp ? goal.target / hyp : null) : goal.target,
    projectedValueBrl: projected,
    reachedAtHypothetical: hyp ? (isBrl ? (projected as number) >= goal.target : btcQty >= goal.target) : null,
  };
}
