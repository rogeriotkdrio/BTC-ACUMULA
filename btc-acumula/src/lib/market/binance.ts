/**
 * Cliente de dados PÚBLICOS da Binance (somente leitura). Nunca usa chave, segredo ou login.
 * Endpoints: GET /api/v3/ticker/price, GET /api/v3/ticker/24hr, GET /api/v3/klines.
 *
 * - Fallback de host: api.binance.com → data-api.binance.vision (espelho público de market data).
 * - Controle de limite: requisições idênticas dentro de `MIN_GAP_MS` reutilizam a resposta em memória.
 * - Cache dos últimos dados válidos em IndexedDB (sempre marcado como "cache" na interface).
 */
import { kvGet, kvSet } from "../storage";
import type { Candle, Interval } from "../types";

const HOSTS = ["https://api.binance.com", "https://data-api.binance.vision"];
const MIN_GAP_MS = 4000;
const inflight = new Map<string, { t: number; p: Promise<unknown> }>();

async function getJson<T>(path: string, params: Record<string, string | number>, timeoutMs = 9000): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const key = `${path}?${qs}`;
  const hit = inflight.get(key);
  if (hit && Date.now() - hit.t < MIN_GAP_MS) return hit.p as Promise<T>;
  const p = (async () => {
    let lastErr: unknown = null;
    for (const host of HOSTS) {
      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(`${host}${path}?${qs}`, { signal: ctrl.signal, cache: "no-store" });
        if (res.status === 429 || res.status === 418) throw new Error("Limite de requisições da Binance atingido. Tente novamente em instantes.");
        if (!res.ok) throw new Error(`Binance respondeu HTTP ${res.status}`);
        return (await res.json()) as T;
      } catch (e) {
        lastErr = e;
      } finally {
        clearTimeout(to);
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("Falha de conexão com a Binance.");
  })();
  inflight.set(key, { t: Date.now(), p });
  p.catch(() => inflight.delete(key));
  return p;
}

export interface Ticker24h {
  symbol: string;
  price: number;
  changePct: number;
  changeAbs: number;
  high: number;
  low: number;
  volume: number;
}

export async function fetchPrice(symbol: string): Promise<number> {
  const r = await getJson<{ price: string }>("/api/v3/ticker/price", { symbol });
  const v = Number(r.price);
  if (!Number.isFinite(v) || v <= 0) throw new Error("Preço inválido recebido da Binance.");
  return v;
}

export async function fetchTicker24h(symbol: string): Promise<Ticker24h> {
  const r = await getJson<Record<string, string>>("/api/v3/ticker/24hr", { symbol });
  const price = Number(r.lastPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error("Cotação inválida recebida da Binance.");
  return {
    symbol,
    price,
    changePct: Number(r.priceChangePercent),
    changeAbs: Number(r.priceChange),
    high: Number(r.highPrice),
    low: Number(r.lowPrice),
    volume: Number(r.volume),
  };
}

export function parseKlines(rows: unknown[][]): Candle[] {
  return rows.map((r) => ({
    openTime: Number(r[0]),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
    closeTime: Number(r[6]),
  }));
}

export async function fetchKlines(symbol: string, interval: Interval, limit = 1000): Promise<Candle[]> {
  const rows = await getJson<unknown[][]>("/api/v3/klines", { symbol, interval, limit });
  const c = parseKlines(rows);
  if (c.length === 0 || c.some((x) => [x.open, x.high, x.low, x.close].some((v) => !Number.isFinite(v)))) throw new Error("Candles inválidos recebidos da Binance.");
  return c;
}

export const KLINE_TTL_MS: Record<Interval, number> = { "1h": 60_000, "4h": 120_000, "1d": 300_000, "1w": 600_000 };

export interface Cached<T> {
  data: T;
  fetchedAt: number;
  fromCache: boolean;
}

/** Busca com TTL; em falha devolve o último dado válido do cache marcado `fromCache: true`. */
export async function cachedKlines(symbol: string, interval: Interval, limit: number, force = false): Promise<Cached<Candle[]>> {
  const key = `cache:klines:${symbol}:${interval}`;
  const stored = await kvGet<{ data: Candle[]; fetchedAt: number }>(key).catch(() => undefined);
  if (!force && stored && Date.now() - stored.fetchedAt < KLINE_TTL_MS[interval]) return { ...stored, fromCache: false };
  try {
    const data = await fetchKlines(symbol, interval, limit);
    const rec = { data, fetchedAt: Date.now() };
    kvSet(key, rec).catch(() => undefined);
    return { ...rec, fromCache: false };
  } catch (e) {
    if (stored) return { ...stored, fromCache: true };
    throw e;
  }
}
