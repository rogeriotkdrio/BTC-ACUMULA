/**
 * BANCO DE ANALOGIAS HISTÓRICAS no app (EXP-9, research/analogs_study.py).
 *
 * Dados: ANALOGOS_CSV — série diária 2012→2026 com dd_ATH, duração da queda, F&G,
 * RSI, distância da EMA200, ROC30, vol30, retornos futuros (7/30/90/180/365d) e
 * máx. drawdown posterior de 180d — calculados SEM lookahead no estudo.
 * Matching: distância euclidiana ponderada em z-scores (pesos idênticos ao estudo:
 * dd 2.0 · duração 1.5 · F&G 1.5 · dist_EMA200 1.5 · RSI 1.0 · ROC30 1.0 · vol30 1.0).
 * DIFERENÇA METODOLÓGICA DOCUMENTADA (auditoria final/EXP-17): o estudo offline (analogs_study.py)
 * incluía MVRV com peso 1.5 e exclusão por par (NaN); aqui a dimensão MVRV é OMITIDA para que TODAS
 * as linhas comparem as MESMAS 7 dimensões (MVRV ausente antes de 2011 tornaria as distâncias
 * heterogêneas). Efeito medido no EXP-17: K=40 do snapshot = 40/40 com dd≤−50, mediana +45,1%
 * — métrica mais conservadora que a principal; a divergência vs estudo é declarada nos relatórios.
 * dimensões ausentes (−999) são excluídas por par com renormalização de pesos.
 * A leitura é HONESTA: inclui os análogos que deram errado (ex.: 2014-09/10).
 */
import { ANALOGOS_CSV } from "./analogos-data";

const COLS = ["date", "dd", "dur", "fng", "rsi", "d200", "roc", "vol", "f7", "f30", "f90", "f180", "f365", "mdd180", "mvrv"] as const;
const NUM_COLS = COLS.filter((c) => c !== "date");
const SENTINEL = -999;

export interface AnalogRow {
  date: string;
  dd: number;
  dur: number;
  fng: number | null;
  rsi: number;
  d200: number;
  roc: number;
  vol: number;
  f7: number | null;
  f30: number | null;
  f90: number | null;
  f180: number | null;
  f365: number | null;
  mdd180: number | null;
  mvrv: number | null;
  /** distância em desvios-padrão ponderados ao estado consultado */
  dist?: number;
}

interface AnalogDb {
  rows: AnalogRow[];
  mean: Record<string, number>;
  sd: Record<string, number>;
}

let db: AnalogDb | null = null;

function loadDb(): AnalogDb {
  if (db) return db;
  const rows: AnalogRow[] = ANALOGOS_CSV.map((line) => {
    const p = line.split("|");
    const num = (s: string) => (Number(s) === SENTINEL ? null : Number(s));
    return {
      date: p[0],
      dd: Number(p[1]),
      dur: Number(p[2]),
      fng: num(p[3]),
      rsi: Number(p[4]),
      d200: Number(p[5]),
      roc: Number(p[6]),
      vol: Number(p[7]),
      f7: num(p[8]),
      f30: num(p[9]),
      f90: num(p[10]),
      f180: num(p[11]),
      f365: num(p[12]),
      mdd180: num(p[13]),
      mvrv: num(p[14]),
    };
  });
  const mean: Record<string, number> = {};
  const sd: Record<string, number> = {};
  for (const col of NUM_COLS) {
    const vals = rows.map((r) => r[col]).filter((v): v is number => v !== null && Number.isFinite(v));
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    mean[col] = m;
    sd[col] = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length) || 1e-9;
  }
  db = { rows, mean, sd };
  return db;
}

export const ANALOG_WEIGHTS: Record<string, number> = { dd: 2, dur: 1.5, fng: 1.5, d200: 1.5, rsi: 1, roc: 1, vol: 1 };

export interface AnalogSnapshot {
  dd: number;
  dur: number;
  fng: number | null;
  rsi: number;
  d200: number;
  roc: number;
  vol: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const pct = (xs: number[]) => (xs.length ? (xs.filter((x) => x > 0).length / xs.length) * 100 : null);

export interface AnalogResult {
  top: AnalogRow[];
  worst: AnalogRow[];
  agg: { [k in "f7" | "f30" | "f90" | "f180" | "f365" | "mdd180"]: { mediana: number | null; pos_pct: number | null; n: number; min: number | null; max: number | null } };
}

/** Dias do fim da base excluídos do pool (evita auto-matching com o próprio momento — igual ao EXP-9). */
const POOL_END_GAP = 45;

/** K vizinhos mais próximos + agregados honestos (inclui os piores). */
export function findAnalogues(snap: AnalogSnapshot, k = 40): AnalogResult {
  const { rows, mean, sd } = loadDb();
  const z = (v: number | null, col: string) => (v === null || !Number.isFinite(v) ? null : (v - mean[col]) / sd[col]);
  const dims = Object.keys(ANALOG_WEIGHTS);
  const snapZ: (number | null)[] = dims.map((d) => z(snap[d as keyof AnalogSnapshot] as number | null, d));
  const pool = rows.slice(0, Math.max(0, rows.length - POOL_END_GAP));
  const scored = pool.map((r) => {
    let wsum = 0;
    let acc = 0;
    dims.forEach((d, i) => {
      const rz = z(r[d as keyof AnalogRow] as number | null, d);
      if (rz === null || snapZ[i] === null) return;
      const w = ANALOG_WEIGHTS[d];
      acc += w * (rz - snapZ[i]!) ** 2;
      wsum += w;
    });
    return { r, dist: wsum > 0 ? Math.sqrt(acc / wsum) : Number.POSITIVE_INFINITY };
  });
  scored.sort((a, b) => a.dist - b.dist);
  const top = scored.slice(0, k).map(({ r, dist }) => ({ ...r, dist: Math.round(dist * 1000) / 1000 }));
  const agg = {} as AnalogResult["agg"];
  for (const col of ["f7", "f30", "f90", "f180", "f365", "mdd180"] as const) {
    const vals = top.map((t) => t[col]).filter((v): v is number => v !== null);
    agg[col] = { mediana: median(vals) === null ? null : Math.round(median(vals)! * 10) / 10, pos_pct: pct(vals) === null ? null : Math.round(pct(vals)! * 10) / 10, n: vals.length, min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null };
  }
  const worst = [...top].sort((a, b) => (a.f180 ?? 0) - (b.f180 ?? 0)).slice(0, 5);
  return { top, worst, agg };
}

/** Dias desde a máxima histórica da janela carregada (mesma base do drawdownATH). */
export function daysSinceAthFromCandles(closes: number[], i: number): number {
  let ath = -Infinity;
  let athIdx = -1;
  for (let j = 0; j <= i; j++) {
    if (closes[j] > ath) {
      ath = closes[j];
      athIdx = j;
    }
  }
  return i - athIdx;
}
