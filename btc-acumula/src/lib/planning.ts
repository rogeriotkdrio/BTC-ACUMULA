/** Planejamento: reserva de oportunidade, simulador de aportes e metas. Funções puras.
 *  Estudos: drawdown_study.py (§11) e dca_models_study.py (§12) — ver RELATORIO_FINAL.md. */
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

// ---------------- Capital disponível hoje (SIT. 2 do estudo dca_models §12) ----------------
export interface LumpPlan {
  /** total a investir (0 se inválido) */
  amount: number;
  /** "lump" = de uma vez; "parcels" = dividir em N parcelas mensais */
  mode: "lump" | "parcels";
  parcels: number;
  /** justificativa com a estatística do estudo */
  reason: string;
}

/** Sugestão para capital EXTRA disponível hoje (fora da renda mensal):
 *  lump sum vence 60-71% das janelas (167 entradas 2011-2024, horizonte 24m);
 *  EXCEÇÃO validada: entrando em BEAR, parcelar em 3 meses melhora a mediana
 *  (R$ 152k vs 148k; lump vence só 40%). Entrando em dd profundo + BEAR ⇒ 3 parcelas. */
export function lumpPlan(amount: number, regime: "BULL" | "TRANS" | "BEAR", ddAth: number | null): LumpPlan {
  const a = Math.max(0, Math.round(amount * 100) / 100);
  if (a <= 0) return { amount: 0, mode: "lump", parcels: 1, reason: "Informe um valor para receber a sugestão." };
  const bear = regime === "BEAR" || (ddAth !== null && ddAth <= -50);
  if (bear) {
    return {
      amount: a,
      mode: "parcels",
      parcels: 3,
      reason: `Entrando em mercado baixista/dd profundo, dividir em 3 parcelas mensais melhorou a mediana no estudo (167 janelas 2011-2024: lump vence só 40% dos casos em BEAR).`,
    };
  }
  return {
    amount: a,
    mode: "lump",
    parcels: 1,
    reason: `Investir de uma vez venceu o parcelamento na maioria das janelas históricas (lump vence 58% em BULL, 50% em TRANS; parcelar 3m vence só 40% do total). A exceção é entrada em BEAR.`,
  };
}

// ---------------- Reserva de oportunidade em escada (regra B da auditoria) ----------------
export interface ReserveLadder {
  /** tranche sugerida AGORA (R$); 0 = aguardar */
  tranche: number;
  /** motivo com evidência */
  reason: string;
  /** níveis da escada (dd_ATH) e % da reserva por nível */
  tiers: { dd: number; frac: number }[];
}

/** Sugestão de tranche da reserva por ESCADA de profundidade (nunca tudo de uma vez):
 *  −30%→20% · −40%→20% · −50%→25% · −60%→25% · −70%→30% (preserva para quedas maiores);
 *  confirmação por ESTABILIZAÇÃO de preço (F&G não é confirmação suficiente — §12);
 *  cooldown implícito: a UI sugere no máx. 1 tranche/mês. */
export function reserveLadder(reserve: number, ddAth: number | null, stabil: boolean, usedThisMonth: number, monthly: number): ReserveLadder {
  const tiers = [
    { dd: -30, frac: 0.2 },
    { dd: -40, frac: 0.2 },
    { dd: -50, frac: 0.25 },
    { dd: -60, frac: 0.25 },
    { dd: -70, frac: 0.3 },
  ];
  const cap = Math.max(0, Math.round(monthly));
  if (ddAth === null || !Number.isFinite(ddAth)) {
    return { tranche: 0, reason: "Sem dados de profundidade ainda.", tiers };
  }
  if (reserve <= 0) {
    return { tranche: 0, reason: "Reserva zerada — os reforços dependem de reserva acumulada (estudo §12: desviar a RENDA mensal para reserva custou −19,5% a −25% de BTC).", tiers };
  }
  if (!stabil) {
    return { tranche: 0, reason: "Escada armada, mas aguardando ESTABILIZAÇÃO (RSI↑ e fechamento↑) — F&G baixo não é confirmação suficiente (mediana +10,6% vs +38,9% do base).", tiers };
  }
  if (usedThisMonth >= cap) {
    return { tranche: 0, reason: "Teto mensal já utilizado — preserve a reserva para quedas maiores (regra B).", tiers };
  }
  const tier = [...tiers].reverse().find((t) => ddAth <= t.dd);
  if (!tier) {
    return { tranche: 0, reason: "Drawdown ainda leve (dd_ATH > −30%): a escada não libera tranche; siga o DCA integral.", tiers };
  }
  const tranche = Math.round(Math.min(reserve * tier.frac, cap - usedThisMonth, reserve) * 100) / 100;
  if (tranche <= 0) {
    return { tranche: 0, reason: "Teto mensal atingido — preserve a reserva para níveis mais profundos.", tiers };
  }
  return {
    tranche,
    reason: `Escada em dd_ATH ${ddAth.toFixed(0)}% (nível ≤ ${tier.dd}%): tranche de ${Math.round(tier.frac * 100)}% da reserva, capada ao teto mensal. Confirmação: estabilização de preço.`,
    tiers,
  };
}
