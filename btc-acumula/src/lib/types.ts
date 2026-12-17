/** Tipos compartilhados do BTC ACUMULA. */

export interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  closeTime: number;
}

export type Interval = "1h" | "4h" | "1d" | "1w";

export type Regime = "BULL" | "TRANSICAO" | "BEAR";

export type TxType = "initial" | "buy" | "sell";

/** Transação da carteira. Valores monetários sempre em BRL. */
export interface Transaction {
  id: string;
  type: TxType;
  date: string; // ISO yyyy-mm-dd
  qty: number; // BTC
  /** buy/initial: total pago (sem taxa). sell: valor recebido bruto. */
  brl: number;
  fee: number;
  /** Preço do BTC na operação (BRL). */
  price: number;
  note?: string;
}

export type ReserveKind = "deposit" | "withdraw";

export interface ReserveEntry {
  id: string;
  kind: ReserveKind;
  date: string;
  brl: number;
  note?: string;
}

export type JournalKind = "buy" | "sell" | "deposit" | "withdraw" | "reserve_use" | "note";

export interface JournalEntry {
  id: string;
  kind: JournalKind;
  date: string;
  reason: string;
  note?: string;
  marketLabel?: string;
}

export interface Goal {
  id: string;
  title: string;
  kind: "brl" | "btc";
  target: number;
  /** preço futuro hipotético em USD para projeção */
  hypotheticalPriceUsd?: number;
}

export interface Settings {
  currency: "BRL" | "USD";
  theme: "dark" | "light";
  monthlyAmount: number;
  contributionDay: number;
  immediatePct: number; // % compra imediata (o restante vai para reserva)
  /** Aporte dinâmico por F&G (opcional, default OFF — ver RELATORIO_FINAL.md §10) */
  dynamicDca: boolean;
  refreshSec: number;
  demoMode: boolean;
  notifications: {
    enabled: boolean;
    technical: boolean;
    informative: boolean;
    minIntervalMin: number;
  };
  monitoring: {
    buyAlertScore: number;
    sellAlertScore: number;
  };
}

export const DEFAULT_SETTINGS: Settings = {
  currency: "BRL",
  theme: "dark",
  monthlyAmount: 1000,
  contributionDay: 5,
  immediatePct: 50,
  dynamicDca: false,
  refreshSec: 30,
  demoMode: false,
  notifications: { enabled: false, technical: true, informative: true, minIntervalMin: 360 },
  monitoring: { buyAlertScore: 60, sellAlertScore: 65 },
};
