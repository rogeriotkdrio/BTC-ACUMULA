"use client";

import { Check, X } from "lucide-react";
import { useMemo } from "react";
import { Disclaimer } from "@/components/Shell";
import { Badge, Card, Title } from "@/components/ui";
import { useMarket } from "@/context/market";
import { diagnoseCandles } from "@/lib/diagnostics";
import { fmtDate, fmtNum, fmtTime, timeAgo } from "@/lib/format";
import { computeFeatures } from "@/lib/indicators";
import type { Candle } from "@/lib/types";

const PENDING = [
  "Validação numérica do BUY contra o Pine Script v3.1 no TradingView (arquivo Pine não foi fornecido).",
  "Notificações nativas do Android via @capacitor/local-notifications (no navegador usa a Notification API).",
  "Backtest com candles históricos reais da Binance (os testes automatizados usam cenários sintéticos determinísticos).",
];

export default function DiagnosticsPage() {
  const m = useMarket();
  const sets: { tf: "1h" | "4h" | "1d"; c: Candle[] }[] = [
    { tf: "1d", c: m.candles.d },
    { tf: "4h", c: m.candles.h4 },
    { tf: "1h", c: m.candles.h1 },
  ];
  const diag = useMemo(() => sets.map((s) => ({ ...s, checks: diagnoseCandles(s.c, s.tf, m.now) })), [m.candles, m.now]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = m.analysis;
  const lastVals = useMemo(() => {
    const closed = m.candles.d.filter((c) => c.closeTime <= m.now);
    if (closed.length < 60) return null;
    const F = computeFeatures(closed);
    const i = closed.length - 1;
    return { date: closed[i].openTime, close: closed[i].close, rsi: F.rsi[i], macd: F.macd[i], stochK: F.stochK[i], ema20: F.ema20[i], ema50: F.ema50[i], pctB: F.pctB[i], roc: F.roc[i], dd: F.drawdown365[i] };
  }, [m.candles.d, m.now]);

  return (
    <>
      <Card>
        <Title right={<Badge tone={m.status === "live" ? "green" : m.status === "demo" ? "orange" : "yellow"}>{m.status.toUpperCase()}</Badge>}>Conexão e dados</Title>
        <ul className="space-y-1 text-xs">
          <li>Fonte: {m.demo ? "SIMULADO (modo demonstração)" : "Binance — endpoints públicos (ticker/price, ticker/24hr, klines)"}</li>
          <li>Última cotação: {m.ticker ? `${fmtTime(m.ticker.fetchedAt)} (há ${timeAgo(m.ticker.fetchedAt, m.now)})${m.ticker.fromCache ? " — CACHE" : ""}` : "—"}</li>
          <li>Klines desatualizados: {m.klinesStale ? "SIM (cache)" : "não"}</li>
          <li>Taxa USD/BRL implícita: {m.usdBrl ? fmtNum(m.usdBrl, 4) : "indisponível"}</li>
          <li>Erro: {m.error ?? "nenhum"}</li>
          <li>Candles carregados — 1D: {a.counts.d} · 4H: {a.counts.h4} · 1H: {a.counts.h1} (fechados)</li>
          <li>Análise: {a.ready ? `pronta (ref. ${new Date(a.asOf ?? 0).toISOString().replace("T", " ").slice(0, 16)} UTC)` : `indisponível — ${a.reason}`}</li>
        </ul>
      </Card>

      {diag.map((d) => (
        <Card key={d.tf}>
          <Title>Verificações {d.tf.toUpperCase()}</Title>
          <ul className="space-y-1">
            {d.checks.map((c) => (
              <li key={c.label} className="flex items-start gap-1.5 text-xs">
                {c.ok ? <Check size={13} className="mt-0.5 shrink-0 text-up" /> : <X size={13} className="mt-0.5 shrink-0 text-down" />}
                <span>{c.label}{c.detail ? ` — ${c.detail}` : ""}</span>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      <Card>
        <Title>Último candle diário fechado</Title>
        {lastVals ? (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <li>Data: {fmtDate(new Date(lastVals.date).toISOString())}</li>
            <li>Fechamento: {fmtNum(lastVals.close)}</li>
            <li>RSI14: {fmtNum(lastVals.rsi, 2)}</li>
            <li>MACD: {fmtNum(lastVals.macd, 2)}</li>
            <li>Stoch %K: {fmtNum(lastVals.stochK, 2)}</li>
            <li>EMA20: {fmtNum(lastVals.ema20)}</li>
            <li>EMA50: {fmtNum(lastVals.ema50)}</li>
            <li>Bollinger %B: {fmtNum(lastVals.pctB, 3)}</li>
            <li>ROC30: {fmtNum(lastVals.roc, 2)}%</li>
            <li>Drawdown 365d: {fmtNum(lastVals.dd, 2)}%</li>
          </ul>
        ) : (
          <p className="text-xs text-muted">Sem candles suficientes.</p>
        )}
        <p className="mt-2 text-[10px] text-muted">Compare estes valores com o TradingView (BINANCE:BTCUSDT, 1D) para conferir os cálculos.</p>
      </Card>

      <Card>
        <Title>Módulos pendentes / limitações</Title>
        <ul className="list-disc space-y-1 pl-4 text-xs text-muted">
          {PENDING.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </Card>
      <Disclaimer />
    </>
  );
}
