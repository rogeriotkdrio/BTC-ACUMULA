"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { analyze, emptyResult, type AnalysisResult } from "@/lib/engine/engine";
import { cachedKlines, fetchTicker24h } from "@/lib/market/binance";
import { cachedFng } from "@/lib/market/fng";
import { to4h, toDaily, toWeekly } from "@/lib/market/aggregate";
import { deliver, emptyNotifState, planNotifications, type NotifState } from "@/lib/notifications";
import { kvGet, kvSet } from "@/lib/storage";
import { demoCandles1h } from "@/lib/synthetic";
import type { Candle, Interval } from "@/lib/types";
import { useApp } from "./app";

export interface TickerInfo {
  usdt: number;
  brl: number | null;
  changePct: number;
  changeAbs: number;
  fetchedAt: number;
  fromCache: boolean;
}

export type MarketStatus = "loading" | "live" | "stale" | "error" | "demo";
const DEMO_USDBRL = 5.5;

interface MarketCtx {
  ticker: TickerInfo | null;
  usdBrl: number | null;
  analysis: AnalysisResult;
  candles: { h1: Candle[]; h4: Candle[]; d: Candle[]; w: Candle[] };
  dailyBrl: { date: string; close: number }[];
  brlDerived: boolean;
  status: MarketStatus;
  stale: boolean;
  klinesStale: boolean;
  lastUpdate: number | null;
  error: string | null;
  refreshing: boolean;
  demo: boolean;
  now: number;
  /** F&G real: últimos ~35 valores diários (antigo → recente) — evolução 7/14/30d */
  fngHistory: number[];
  refresh: (force?: boolean) => Promise<void>;
  getChartCandles: (i: Interval) => Promise<Candle[]>;
}

const Ctx = createContext<MarketCtx | null>(null);
const none = { h1: [] as Candle[], h4: [] as Candle[], d: [] as Candle[], w: [] as Candle[] };

export function MarketProvider({ children }: { children: ReactNode }) {
  const { data, ready } = useApp();
  const s = data.settings;
  const [ticker, setTicker] = useState<TickerInfo | null>(null);
  const [candles, setCandles] = useState(none);
  const [dBrl, setDBrl] = useState<Candle[]>([]);
  const fngRef = useRef<number | null>(null);
  const [fngHistory, setFngHistory] = useState<number[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisResult>(() => emptyResult("Aguardando dados de mercado da Binance."));
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [klinesStale, setKlinesStale] = useState(false);
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [loaded, setLoaded] = useState(false);
  const busy = useRef(false);
  const notif = useRef<NotifState | null>(null);

  const demo = s.demoMode;

  const applyCandles = useCallback((h1: Candle[], h4: Candle[], d: Candle[]) => {
    const w = toWeekly(d); // semanas fechadas (agregação descarta semana incompleta)
    setCandles({ h1, h4, d, w });
    setAnalysis(analyze({ h1, h4, d, w }, Date.now(), fngRef.current));
  }, []);

  const refresh = useCallback(
    async (force = false) => {
      if (busy.current) return;
      busy.current = true;
      setRefreshing(true);
      try {
        if (demo) {
          const h1 = demoCandles1h();
          const last = h1[h1.length - 1];
          const ago = h1[h1.length - 25] ?? h1[0];
          setTicker({ usdt: last.close, brl: last.close * DEMO_USDBRL, changePct: ((last.close - ago.close) / ago.close) * 100, changeAbs: last.close - ago.close, fetchedAt: Date.now(), fromCache: false });
          const d = toDaily(h1);
          applyCandles(h1, to4h(h1), d);
          setDBrl(d.map((c) => ({ ...c, close: c.close * DEMO_USDBRL })));
          setKlinesStale(false);
          setError(null);
          setLastUpdate(Date.now());
          return;
        }
        const [tu, tb] = await Promise.allSettled([fetchTicker24h("BTCUSDT"), fetchTicker24h("BTCBRL")]);
        if (tu.status === "rejected") {
          setError(tu.reason instanceof Error ? tu.reason.message : "Falha de conexão com a Binance.");
        } else {
          const t: TickerInfo = {
            usdt: tu.value.price,
            brl: tb.status === "fulfilled" ? tb.value.price : null,
            changePct: tu.value.changePct,
            changeAbs: tu.value.changeAbs,
            fetchedAt: Date.now(),
            fromCache: false,
          };
          setTicker(t);
          kvSet("cache:ticker", t).catch(() => undefined);
          setError(null);
          setLastUpdate(t.fetchedAt);
        }
        const [k1, k4, kd, kb] = await Promise.allSettled([
          cachedKlines("BTCUSDT", "1h", 1000, force),
          cachedKlines("BTCUSDT", "4h", 1000, force),
          cachedKlines("BTCUSDT", "1d", 1000, force),
          cachedKlines("BTCBRL", "1d", 1000, force),
        ]);
        if (k1.status === "fulfilled" && k4.status === "fulfilled" && kd.status === "fulfilled") {
          applyCandles(k1.value.data, k4.value.data, kd.value.data);
          setKlinesStale(k1.value.fromCache || k4.value.fromCache || kd.value.fromCache);
        } else {
          const r = [k1, k4, kd].find((x) => x.status === "rejected") as PromiseRejectedResult | undefined;
          setError((e) => e ?? (r?.reason instanceof Error ? r.reason.message : "Falha ao obter candles."));
        }
        if (kb.status === "fulfilled") setDBrl(kb.value.data);
        // Medo & Ganância REAL (alternative.me, sem credenciais) — contexto do motor
        if (!demo) {
          const fg = await cachedFng(force);
          if (fg) {
            fngRef.current = fg.value;
            if (fg.history?.length) setFngHistory(fg.history);
          }
        }
      } finally {
        busy.current = false;
        setRefreshing(false);
      }
    },
    [demo, applyCandles],
  );

  // snapshot do cache para exibição imediata (sempre marcado como desatualizado)
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    (async () => {
      if (!demo) {
        const t = await kvGet<TickerInfo>("cache:ticker").catch(() => undefined);
        if (alive && t) setTicker({ ...t, fromCache: true });
      } else {
        setTicker(null);
      }
      if (alive) setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [ready, demo]);

  useEffect(() => {
    if (!ready || !loaded) return;
    refresh();
    const ms = Math.max(15, s.refreshSec) * 1000;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, ms);
    const vis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", vis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", vis);
    };
  }, [ready, loaded, s.refreshSec, refresh]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  // notificações locais (sem repetição a cada atualização de preço)
  useEffect(() => {
    if (!ready || demo || !analysis.ready || klinesStale) return;
    (async () => {
      if (!notif.current) notif.current = (await kvGet<NotifState>("notif").catch(() => undefined)) ?? emptyNotifState();
      const { send, state } = planNotifications(analysis, s, notif.current, Date.now());
      notif.current = state;
      kvSet("notif", state).catch(() => undefined);
      send.forEach(deliver);
    })();
  }, [analysis, ready, demo, klinesStale, s]);

  const staleAfter = Math.max(3 * s.refreshSec * 1000, 90_000);
  const stale = !demo && (!ticker || ticker.fromCache || now - ticker.fetchedAt > staleAfter);
  const usdBrl = ticker && ticker.brl ? ticker.brl / ticker.usdt : null;
  const status: MarketStatus = demo ? "demo" : !ticker ? (error ? "error" : "loading") : stale ? "stale" : "live";

  const dailyBrl = useMemo(() => {
    const iso = (c: Candle) => new Date(c.openTime).toISOString().slice(0, 10);
    if (dBrl.length) return dBrl.map((c) => ({ date: iso(c), close: c.close }));
    if (usdBrl) return candles.d.map((c) => ({ date: iso(c), close: c.close * usdBrl }));
    return [];
  }, [dBrl, candles.d, usdBrl]);

  const getChartCandles = useCallback(
    async (i: Interval) => {
      if (i === "1h") return candles.h1;
      if (i === "4h") return candles.h4;
      if (i === "1d") return candles.d;
      if (demo) return toWeekly(candles.d);
      return (await cachedKlines("BTCUSDT", "1w", 400)).data;
    },
    [candles, demo],
  );

  const value: MarketCtx = {
    ticker,
    usdBrl: demo ? DEMO_USDBRL : usdBrl,
    analysis,
    candles,
    dailyBrl,
    brlDerived: !demo && dBrl.length === 0 && dailyBrl.length > 0,
    status,
    stale,
    klinesStale,
    lastUpdate,
    error,
    refreshing,
    demo,
    now,
    fngHistory,
    refresh,
    getChartCandles,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMarket() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useMarket fora do MarketProvider");
  return c;
}
