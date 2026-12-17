"use client";

import { Check, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Disclaimer } from "@/components/Shell";
import { Badge, Btn, Card, Title } from "@/components/ui";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import type { AppData } from "@/lib/storage";
import { diagnoseCandles } from "@/lib/diagnostics";
import { fmtDate, fmtNum, fmtTime, timeAgo } from "@/lib/format";
import { computeFeatures } from "@/lib/indicators";
import type { Candle } from "@/lib/types";

const PENDING = [
  "Notificações nativas no Android via @capacitor/local-notifications (no navegador usa a Notification API; no iOS Safari, notificações exigem o app instalado na Tela de Início — iOS 16.4+).",
  "Backtest interativo dentro do app (o backtest oficial roda em research/ com o dataset canônico validado — ver research/RELATORIO_FINAL.md).",
];

function BackupCard() {
  const { data, replaceAll } = useApp();
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const payload = () => JSON.stringify({ app: "btc-acumula", version: 4, exportedAt: new Date().toISOString(), data }, null, 2);

  const exportFile = () => {
    const blob = new Blob([payload()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `btc-acumula-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg("Backup baixado. Guarde o arquivo (no iPhone ele vai para a pasta Downloads/Arquivos).");
  };

  const copyClipboard = async () => {
    try {
      await navigator.clipboard.writeText(payload());
      setMsg("Backup copiado para a área de transferência — cole num email, nota ou arquivo.");
    } catch {
      setMsg("Não foi possível acessar a área de transferência neste navegador.");
    }
  };

  const importFile = async (f: File) => {
    try {
      const j = JSON.parse(await f.text()) as { data?: unknown } | unknown;
      const d = (j && typeof j === "object" && "data" in (j as object) ? (j as { data: unknown }).data : j) as AppData;
      if (!d || typeof d !== "object" || !Array.isArray((d as AppData).transactions) || !(d as AppData).settings) {
        throw new Error("estrutura não reconhecida");
      }
      if (!window.confirm("Restaurar este backup? Os dados locais atuais serão SUBSTITUÍDOS.")) return;
      await replaceAll(d);
      setMsg("Backup restaurado com sucesso.");
    } catch (e) {
      setMsg(`Falha ao importar: ${e instanceof Error ? e.message : "arquivo inválido"}`);
    }
  };

  return (
    <Card>
      <Title>Backup e restauração</Title>
      <p className="text-xs text-muted">
        Seus dados (transações, reserva, metas, configurações) ficam apenas neste dispositivo. No iPhone, o Safari pode limpar
        dados de sites não usados por 7 dias — instale o app na Tela de Início e/ou exporte backups periodicamente.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn onClick={exportFile}>Exportar backup</Btn>
        <Btn onClick={copyClipboard}>Copiar backup</Btn>
        <Btn onClick={() => fileRef.current?.click()}>Importar backup</Btn>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {msg && <p className="mt-2 text-xs">{msg}</p>}
    </Card>
  );
}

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

      <BackupCard />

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
