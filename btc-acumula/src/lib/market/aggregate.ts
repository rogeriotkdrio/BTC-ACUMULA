import type { Candle } from "../types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Agrega candles menores em maiores. Só devolve grupos COMPLETOS. `offset` alinha a semana (segunda-feira = 4 dias). */
export function aggregateCandles(src: Candle[], bucketMs: number, expectedPerBucket: number, offset = 0): Candle[] {
  const out: Candle[] = [];
  let cur: Candle | null = null;
  let count = 0;
  let curKey = -1;
  const flush = () => {
    if (cur && count === expectedPerBucket) out.push(cur);
  };
  for (const c of src) {
    const key = Math.floor((c.openTime - offset) / bucketMs);
    if (!cur || key !== curKey) {
      flush();
      curKey = key;
      cur = { ...c, openTime: key * bucketMs + offset };
      count = 1;
    } else {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume += c.volume;
      cur.closeTime = c.closeTime;
      count++;
    }
  }
  flush();
  return out;
}

export const to4h = (h1: Candle[]) => aggregateCandles(h1, 4 * HOUR, 4);
export const toDaily = (h1: Candle[]) => aggregateCandles(h1, DAY, 24);
export const toWeekly = (daily: Candle[]) => aggregateCandles(daily, 7 * DAY, 7, 4 * DAY);
