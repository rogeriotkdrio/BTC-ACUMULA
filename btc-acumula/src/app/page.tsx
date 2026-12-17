"use client";

import { ChevronDown, ChevronUp, NotebookPen } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EngineDetails, IntelligenceCard, LayersPanel, StrategySummary } from "@/components/engine";
import { Disclaimer } from "@/components/Shell";
import { Badge, Card, pnlColor, Stat, Title } from "@/components/ui";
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

  return (
    <>
      <Card className="bg-gradient-to-br from-card to-card2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-btc text-xl font-black text-black">₿</span>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-muted">Bitcoin</div>
              <div className="text-xs font-bold">BTC</div>
            </div>
          </div>
          {t && <Badge tone={m.demo ? "orange" : m.stale ? "yellow" : "green"}>{m.demo ? "DEMO" : m.stale ? "DESATUALIZADO" : "TEMPO REAL"}</Badge>}
        </div>
        {t ? (
          <>
            <div className="mt-3 text-3xl font-black tracking-tight">{fmtUsd(t.usdt)}</div>
            <div className="text-lg font-bold text-muted">{t.brl != null ? fmtBrl(t.brl) : "BRL indisponível"}</div>
            <div className={`mt-2 text-sm font-bold ${up ? "text-up" : "text-down"}`}>
              {fmtPct(t.changePct)} <span className="font-normal text-muted">nas últimas 24h ({up ? "+" : "-"}{fmtUsd(Math.abs(t.changeAbs))})</span>
            </div>
            <div className="mt-2 text-[11px] text-muted">
              Atualizado às {fmtTime(t.fetchedAt)} (há {timeAgo(t.fetchedAt, m.now)}) · Binance BTCUSDT{t.brl != null ? " / BTCBRL" : ""}
              {m.demo ? " · SIMULADO" : ""}
            </div>
          </>
        ) : (
          <div className="mt-4 rounded-2xl bg-card2 p-4 text-sm text-muted">
            {m.status === "loading" ? "Buscando cotação na Binance…" : "Cotação indisponível. Nenhum preço será exibido até haver dados reais."}
          </div>
        )}
      </Card>

      <Card delay={60}>
        <Title right={<Link href="/carteira" className="text-xs font-bold text-gold">Gerenciar</Link>}>Patrimônio da carteira</Title>
        {pos.qty <= 0 && data.transactions.length === 0 ? (
          <div className="text-sm text-muted">
            Sua carteira está vazia. <Link href="/carteira" className="font-bold text-gold">Cadastre sua posição</Link> para acompanhar patrimônio e resultado.
          </div>
        ) : (
          <>
            <div className="text-3xl font-black">{val ? money(val.value) : "—"}</div>
            <div className="text-sm text-muted">{val ? alt(val.value) : "Aguardando cotação BRL"}{m.stale && val ? " · cotação desatualizada" : ""}</div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Stat label="Quantidade" value={fmtBtc(pos.qty)} />
              <Stat label="Preço médio" value={pos.qty > 0 ? money(pos.avgPrice, 0) : "—"} />
              <Stat label="Resultado não realizado" value={val ? money(val.unrealized) : "—"} valueClass={pnlColor(val?.unrealized)} />
              <Stat label="Rentabilidade" value={val ? fmtPct(val.unrealizedPct) : "—"} valueClass={pnlColor(val?.unrealizedPct)} />
            </div>
          </>
        )}
      </Card>

      <IntelligenceCard a={m.analysis} />
      <StrategySummary a={m.analysis} />

      <Card delay={220}>
        <button onClick={() => setMore(!more)} className="flex w-full items-center justify-between text-left">
          <span className="text-[11px] font-bold uppercase tracking-widest text-muted">Detalhes técnicos (1D · 4H · 1H)</span>
          {more ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {more && (
          <div className="mt-3 space-y-4">
            <LayersPanel a={m.analysis} />
            <EngineDetails a={m.analysis} />
          </div>
        )}
      </Card>

      <Link href="/diario" className="flex items-center gap-3 rounded-3xl border border-line bg-card p-4 active:bg-card2">
        <NotebookPen className="text-gold" size={20} />
        <div className="text-sm">
          <div className="font-bold">Diário de investimentos</div>
          <div className="text-xs text-muted">Registre o motivo de cada decisão e evite impulsos.</div>
        </div>
      </Link>
      <Disclaimer />
    </>
  );
}
