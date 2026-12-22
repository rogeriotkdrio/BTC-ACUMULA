"use client";

import { ChevronDown, ChevronUp, NotebookPen } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EngineDetails, IntelligenceCard, LayersPanel, StrategySummary } from "@/components/engine";
import { Disclaimer } from "@/components/Shell";
import { Badge, pnlColor } from "@/components/ui";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import { fmtBrl, fmtBtc, fmtPct, fmtTime, fmtUsd, timeAgo } from "@/lib/format";
import { computePosition, valuate } from "@/lib/portfolio";
import { useMoney } from "@/lib/useMoney";

export default function HomePage() {
  const { data } = useApp();
  const m = useMarket();
  const { money, alt } = useMoney();
  const [more, setMore] = useState(false);
  const pos = useMemo(() => computePosition(data.transactions), [data.transactions]);
  const priceBrl = m.ticker?.brl ?? null;
  const val = priceBrl != null ? valuate(pos, priceBrl) : null;
  const t = m.ticker;
  const up = (t?.changePct ?? 0) >= 0;
  const cycleAge = m.analysis.ready ? m.analysis.evaluation?.strat.cycleAge ?? null : null;
  const eraPct = cycleAge != null ? ((cycleAge % 1460) / 1460) * 100 : null;
  const hasWallet = pos.qty > 0 || data.transactions.length > 0;

  return (
    <>
      {/* ——— HERO EDITORIAL: preço × acumulação em uma única composição ——— */}
      <section className="fade-up grid-bg border border-line bg-card/60 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="kicker">Bitcoin · Binance BTCUSDT</span>
          {t && <Badge tone={m.demo ? "orange" : m.stale ? "yellow" : "green"}>{m.demo ? "DEMO" : m.stale ? "ATRASADO" : "TEMPO REAL"}</Badge>}
        </div>
        {t ? (
          <>
            <div key={t.fetchedAt} className="flash mt-3 font-mono text-[36px] font-semibold leading-none tracking-tight tabular-nums">
              {fmtUsd(t.usdt)}
            </div>
            <div className="mt-1.5 font-mono text-sm text-muted tabular-nums">{t.brl != null ? fmtBrl(t.brl) : "BRL indisponível"}</div>
            <div className={`mt-2 font-mono text-xs font-bold tabular-nums ${up ? "text-up" : "text-down"}`}>
              {up ? "▲" : "▼"} {fmtPct(t.changePct)} · 24h <span className="font-normal text-muted">({up ? "+" : "-"}{fmtUsd(Math.abs(t.changeAbs))})</span>
            </div>
            <div className="mt-1.5 font-mono text-[10px] text-muted">
              Atualizado às {fmtTime(t.fetchedAt)} (há {timeAgo(t.fetchedAt, m.now)}) · Binance BTCUSDT{t.brl != null ? " / BTCBRL" : ""}
              {m.demo ? " · SIMULADO" : ""}
            </div>
          </>
        ) : (
          <div className="mt-3 border border-dashed border-line p-4 font-mono text-xs text-muted">
            {m.status === "loading" ? "Buscando cotação na Binance…" : "Cotação indisponível. Nenhum preço será exibido até haver dados reais."}
          </div>
        )}

        <div className="tick-rule my-4" aria-hidden />

        {/* ACUMULADO — o número protagonista */}
        {hasWallet ? (
          <>
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="kicker">Acumulado</div>
                <div className="mt-1 font-mono text-[32px] font-bold leading-none text-btc tabular-nums">{fmtBtc(pos.qty)}</div>
                <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.18em] text-muted">BTC</div>
              </div>
              <div className="text-right">
                <div className="kicker">Posição</div>
                <div className="mt-1 font-mono text-lg font-semibold leading-none tabular-nums">{val ? money(val.value) : "—"}</div>
                <div className={`mt-1 font-mono text-xs font-bold tabular-nums ${pnlColor(val?.unrealizedPct)}`}>{val ? `${fmtPct(val.unrealizedPct)} não realizado` : "aguardando cotação BRL"}</div>
                {m.stale && val && <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-amber">cotação desatualizada</div>}
              </div>
            </div>
            <div className="mt-4 flex divide-x divide-line border-t border-line pt-3">
              <div className="min-w-0 flex-1 pr-3">
                <div className="kicker">Custo</div>
                <div className="mt-0.5 truncate font-mono text-sm tabular-nums">{money(pos.costBasis)}</div>
              </div>
              <div className="min-w-0 flex-1 px-3">
                <div className="kicker">Preço médio</div>
                <div className="mt-0.5 truncate font-mono text-sm tabular-nums">{pos.qty > 0 ? money(pos.avgPrice, 0) : "—"}</div>
              </div>
              <div className="min-w-0 flex-1 pl-3 text-right">
                <div className="kicker">Resultado</div>
                <div className={`mt-0.5 truncate font-mono text-sm font-bold tabular-nums ${pnlColor(val?.unrealized)}`}>{val ? money(val.unrealized) : "—"}</div>
              </div>
            </div>
            <Link href="/carteira" className="mt-2 inline-block font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-btc">
              Gerenciar carteira →
            </Link>
          </>
        ) : (
          <div className="border border-dashed border-line p-4 text-sm text-muted">
            Sua carteira está vazia. <Link href="/carteira" className="font-bold text-btc">Cadastre sua posição</Link> para acompanhar patrimônio e resultado.
          </div>
        )}

        {/* ERA DE HALVING — ciclo/tempo como assinatura (escassez) */}
        {cycleAge != null && eraPct != null && (
          <div className="mt-4">
            <div className="flex items-baseline justify-between">
              <span className="kicker">Era de halving · dia {Math.round(cycleAge)} do ciclo</span>
              <span className="font-mono text-[10px] font-bold text-btc tabular-nums">{eraPct.toFixed(0)}%</span>
            </div>
            <div className="mt-1.5 h-1 w-full bg-card2">
              <div className="h-full bg-btc transition-all duration-700" style={{ width: `${eraPct}%` }} />
            </div>
            <div className="tick-rule mt-1" aria-hidden />
          </div>
        )}
      </section>

      <IntelligenceCard a={m.analysis} />
      <StrategySummary a={m.analysis} />

      <section className="fade-up border border-line bg-card p-4" style={{ animationDelay: "220ms" }}>
        <button onClick={() => setMore(!more)} className="flex w-full items-center gap-3 text-left">
          <h2 className="font-display text-[19px] leading-tight">Detalhes técnicos</h2>
          <span className="h-px min-w-3 flex-1 bg-line" aria-hidden />
          {more ? <ChevronUp size={16} className="text-muted" /> : <ChevronDown size={16} className="text-muted" />}
        </button>
        {more && (
          <div className="mt-3 space-y-4">
            <LayersPanel a={m.analysis} />
            <EngineDetails a={m.analysis} />
          </div>
        )}
      </section>

      <Link href="/diario" className="fade-up flex items-center gap-3 border border-line bg-card p-4 active:bg-card2" style={{ animationDelay: "260ms" }}>
        <NotebookPen className="text-btc" size={20} />
        <div className="text-sm">
          <div className="font-display text-[17px] leading-tight">Diário de investimentos</div>
          <div className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-muted">Registre o motivo de cada decisão · evite impulsos</div>
        </div>
      </Link>
      <Disclaimer />
    </>
  );
}
