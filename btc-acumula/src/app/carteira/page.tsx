"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { BackupPanel } from "@/components/BackupPanel";
import { EquityChart } from "@/components/EquityChart";
import { Disclaimer } from "@/components/Shell";
import { Badge, Btn, Card, Empty, Field, pnlColor, Segmented, Sheet, Stat, Title } from "@/components/ui";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import { marketIntelligence } from "@/lib/engine/explore";
import { fmtBrl, fmtBtc, fmtDate, fmtPct, parseNum, todayIso, uid } from "@/lib/format";
import { accumulationMetrics, completeTriplet, computePosition, equitySeries, maxDrawdown, recordSnapshot, sortTx, valuate, validateTransactions, type EquitySnapshot, type RangeKey } from "@/lib/portfolio";
import { summarizeReserve } from "@/lib/planning";
import { kvGet, kvSet } from "@/lib/storage";
import type { JournalEntry, Transaction, TxType } from "@/lib/types";
import { useMoney } from "@/lib/useMoney";

type Mode = null | { kind: TxType; editing?: Transaction };

export default function WalletPage() {
  const { data, update } = useApp();
  const m = useMarket();
  const { money, alt } = useMoney();
  const [range, setRange] = useState<RangeKey>("30d");
  const [mode, setMode] = useState<Mode>(null);
  const [err, setErr] = useState<string | null>(null);

  const pos = useMemo(() => computePosition(data.transactions), [data.transactions]);
  const val = m.ticker?.brl != null ? valuate(pos, m.ticker.brl) : null;
  const reserve = useMemo(() => summarizeReserve(data.reserve, pos.costBasis), [data.reserve, pos.costBasis]);

  // snapshots diários do patrimônio (regra D-8: máxima perda histórica)
  const [snaps, setSnaps] = useState<EquitySnapshot[]>([]);
  useEffect(() => {
    kvGet<EquitySnapshot[]>("equity:snapshots").then((l) => setSnaps(l ?? [])).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (val == null) return;
    const today = todayIso();
    setSnaps((prev) => {
      if (prev.length && prev[prev.length - 1].date === today && prev[prev.length - 1].value === val.value) return prev;
      const next = recordSnapshot(prev, today, val.value);
      kvSet("equity:snapshots", next).catch(() => undefined);
      return next;
    });
  }, [val?.value]); // eslint-disable-line react-hooks/exhaustive-deps

  const metrics = useMemo(
    () => accumulationMetrics(pos, reserve, val?.value ?? null, m.usdBrl, snaps),
    [pos, reserve, val?.value, m.usdBrl, snaps],
  );
  const series = useMemo(() => equitySeries(data.transactions, m.dailyBrl, range), [data.transactions, m.dailyBrl, range]);
  const initial = data.transactions.find((t) => t.type === "initial");

  const remove = (t: Transaction) => {
    const next = data.transactions.filter((x) => x.id !== t.id);
    const e = validateTransactions(next);
    if (e) return setErr(`Não é possível remover: ${e}`);
    setErr(null);
    update("transactions", next);
  };

  return (
    <>
      <Card>
        <Title right={m.stale && <Badge tone="yellow">cotação desatualizada</Badge>}>Patrimônio atual</Title>
        <div className="text-3xl font-black">{val ? money(val.value) : "—"}</div>
        <div className="text-sm text-muted">{val ? alt(val.value) : "Aguardando cotação BTC/BRL da Binance"}</div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Stat label="Quantidade de BTC" value={fmtBtc(pos.qty)} />
          <Stat label="Preço médio (custo ÷ qtd)" value={pos.qty > 0 ? money(pos.avgPrice, 0) : "—"} sub="inclui taxas registradas" />
          <Stat label="Total investido (custo)" value={money(pos.costBasis)} />
          <Stat label="Rentabilidade (não realizada)" value={val ? fmtPct(val.unrealizedPct) : "—"} valueClass={pnlColor(val?.unrealizedPct)} />
          <Stat label="Resultado não realizado" value={val ? money(val.unrealized) : "—"} valueClass={pnlColor(val?.unrealized)} />
          <Stat label="Resultado realizado" value={money(pos.realized)} valueClass={pnlColor(pos.realized)} />
          <Stat label="Rentabilidade acumulada" value={val ? fmtPct(val.totalReturnPct) : "—"} sub="realizado + não realizado" valueClass={pnlColor(val?.totalReturnPct)} />
        </div>
        <p className="mt-2 text-[10px] text-muted">
          Fonte única: quantidade e custo vêm das movimentações registradas; preço médio = custo total (inclui taxas) ÷ quantidade. O preço unitário
          exibido em cada movimentação é o valor digitado na compra (sem taxa) — por isso pode divergir do preço médio. Patrimônio = quantidade ×
          cotação Binance BTCUSDT{m.lastUpdate ? ` · atualizado ${new Date(m.lastUpdate).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}.
        </p>
      </Card>

      <Card delay={60}>
        <Title right={<Badge tone="gray">regra D da auditoria</Badge>}>Métricas de acumulação</Title>
        <div className="grid grid-cols-2 gap-3">
          <Stat label="BTC acumulada" value={fmtBtc(metrics.btcTotal)} />
          <Stat label="BTC por R$ 1.000 investido" value={metrics.btcPer1000 !== null ? `${metrics.btcPer1000.toFixed(6)}` : "—"} sub="eficiência do capital" />
          <Stat label="Custo total investido" value={money(metrics.investedTotal)} />
          <Stat label="Preço médio ponderado" value={metrics.avgPrice > 0 ? money(metrics.avgPrice, 0) : "—"} />
          <Stat label="Patrimônio (R$ · US$)" value={metrics.equityBrl !== null ? `${money(metrics.equityBrl)}${metrics.equityUsd !== null ? ` · US$ ${Math.round(metrics.equityUsd).toLocaleString("pt-BR")}` : ""}` : "—"} />
          <Stat label="Rentabilidade sobre investido" value={metrics.returnPct !== null ? fmtPct(metrics.returnPct) : "—"} valueClass={pnlColor(metrics.returnPct ?? undefined)} sub="inclui reserva" />
          <Stat label="Reserva disponível" value={money(metrics.reserveAvailable)} sub={`${metrics.reserveUsedPct.toFixed(0)}% já utilizada`} />
          <Stat label="Máxima perda histórica" value={metrics.maxPortfolioDd !== null ? `${metrics.maxPortfolioDd.toFixed(1)}%` : "—"} sub={metrics.ddHistoryDays >= 2 ? `desde ${fmtDate(snaps[0].date)} (${metrics.ddHistoryDays} dias)` : "coletando histórico diário"} valueClass={pnlColor(metrics.maxPortfolioDd ?? undefined)} />
        </div>
        <p className="mt-2 text-[10px] text-muted">
          Métricas priorizadas pela auditoria (BTC acumulada primeiro). A máxima perda histórica usa snapshots diários
          armazenados no aparelho — começa a contar a partir do primeiro dia de uso.
        </p>
      </Card>

      <div className="grid grid-cols-3 gap-2">
        <Btn onClick={() => setMode({ kind: "buy" })} className="flex items-center justify-center gap-1"><Plus size={16} />Compra</Btn>
        <Btn variant="soft" onClick={() => setMode({ kind: "sell" })} className="flex items-center justify-center gap-1"><Plus size={16} />Venda</Btn>
        <Btn variant="ghost" onClick={() => setMode({ kind: "initial", editing: initial })} className="flex items-center justify-center gap-1"><Pencil size={14} />{initial ? "Posição" : "Inicial"}</Btn>
      </div>
      {err && <p className="text-xs text-down">{err}</p>}

      <Card delay={80}>
        <Title>Evolução patrimonial</Title>
        <Segmented
          value={range}
          onChange={setRange}
          options={[{ v: "7d", l: "7D" }, { v: "30d", l: "30D" }, { v: "90d", l: "90D" }, { v: "1y", l: "1A" }, { v: "all", l: "Tudo" }]}
        />
        <div className="mt-3">
          {series.length < 2 ? (
            <Empty>{data.transactions.length === 0 ? "Cadastre sua posição para ver o gráfico." : m.dailyBrl.length === 0 ? "Aguardando histórico de preços da Binance." : "Sem pontos suficientes neste período."}</Empty>
          ) : (
            <EquityChart points={series} />
          )}
        </div>
        <p className="mt-2 text-[10px] text-muted">
          Valor = quantidade em carteira × fechamento diário {m.brlDerived ? "(BTCUSDT convertido pela taxa atual — aproximação)" : m.demo ? "(SIMULADO)" : "BTCBRL (Binance)"}. Linha tracejada = custo.
        </p>
      </Card>

      <Card delay={120}>
        <Title>Movimentações</Title>
        {data.transactions.length === 0 ? (
          <Empty>Nenhuma movimentação registrada.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {sortTx(data.transactions).reverse().map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <Badge tone={t.type === "sell" ? "red" : t.type === "buy" ? "green" : "orange"}>{t.type === "sell" ? "VENDA" : t.type === "buy" ? "COMPRA" : "INICIAL"}</Badge>
                    {fmtBtc(t.qty)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted">
                    {fmtDate(t.date)} · {fmtBrl(t.brl)} · {fmtBrl(t.price, 0)}/BTC{t.fee ? ` · taxa ${fmtBrl(t.fee)}` : ""}
                  </div>
                  {t.note && <div className="truncate text-[11px] italic text-muted">“{t.note}”</div>}
                </div>
                <div className="flex shrink-0 gap-1">
                  <button aria-label="Editar" onClick={() => setMode({ kind: t.type, editing: t })} className="rounded-full bg-card2 p-2"><Pencil size={14} /></button>
                  <button aria-label="Remover" onClick={() => remove(t)} className="rounded-full bg-card2 p-2 text-down"><Trash2 size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card delay={160}>
        <Title>Segurança e dados</Title>
        <p className="mb-3 text-xs text-muted">Seus dados ficam somente neste dispositivo (IndexedDB). Faça backups periódicos.</p>
        <BackupPanel />
      </Card>
      <Disclaimer />

      {mode && <TxSheet mode={mode} onClose={() => setMode(null)} />}
    </>
  );
}

function TxSheet({ mode, onClose }: { mode: NonNullable<Mode>; onClose: () => void }) {
  const { data, update } = useApp();
  const m = useMarket();
  const e = mode.editing;
  const kind = mode.kind;
  const [date, setDate] = useState(e?.date ?? todayIso());
  const [qty, setQty] = useState(e ? String(e.qty) : "");
  const [brl, setBrl] = useState(e ? String(e.brl) : "");
  const [price, setPrice] = useState(e ? String(e.price) : "");
  const [fee, setFee] = useState(e?.fee ? String(e.fee) : "");
  const [note, setNote] = useState(e?.note ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const title = (e ? "Editar " : "") + (kind === "buy" ? "compra" : kind === "sell" ? "venda" : "posição inicial");

  const submit = () => {
    const q = parseNum(qty);
    const b = parseNum(brl);
    const p = parseNum(price);
    const f = fee ? parseNum(fee) : 0;
    const trip = completeTriplet({ qty: Number.isFinite(q) ? q : undefined, brl: Number.isFinite(b) ? b : undefined, price: Number.isFinite(p) ? p : undefined });
    if (!trip || !(trip.qty > 0) || !(trip.brl > 0)) return setError("Informe ao menos dois entre: quantidade, valor e preço (valores positivos).");
    if (!Number.isFinite(f) || f < 0) return setError("Taxa inválida.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Data inválida.");
    const tx: Transaction = { id: e?.id ?? uid(), type: kind, date, qty: trip.qty, brl: trip.brl, price: trip.price, fee: kind === "initial" ? 0 : f, note: note || undefined };
    let list = data.transactions.filter((x) => x.id !== tx.id);
    if (kind === "initial") list = list.filter((x) => x.type !== "initial");
    list = [...list, tx];
    const v = validateTransactions(list);
    if (v) return setError(v);
    update("transactions", list);
    if (reason.trim() && !e) {
      const entry: JournalEntry = { id: uid(), kind: kind === "sell" ? "sell" : "buy", date, reason: reason.trim(), note: `${kind === "sell" ? "Venda" : "Compra"} de ${trip.qty} BTC por ${fmtBrl(trip.brl)}`, marketLabel: marketIntelligence(m.analysis).label };
      update("journal", (j) => [entry, ...j]);
    }
    onClose();
  };

  return (
    <Sheet open onClose={onClose} title={title.charAt(0).toUpperCase() + title.slice(1)}>
      <div className="space-y-3">
        <Field label="Data" type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
        <Field label="Quantidade (BTC)" inputMode="decimal" placeholder="0,00100000" value={qty} onChange={(ev) => setQty(ev.target.value)} />
        <Field label={kind === "sell" ? "Valor recebido (R$)" : kind === "initial" ? "Total investido (R$)" : "Valor pago em reais (R$)"} inputMode="decimal" value={brl} onChange={(ev) => setBrl(ev.target.value)} />
        <Field label={kind === "initial" ? "Preço médio de aquisição (R$/BTC)" : "Preço do BTC na operação (R$)"} inputMode="decimal" value={price} onChange={(ev) => setPrice(ev.target.value)} hint="Preencha dois dos três campos: o terceiro é calculado." />
        {kind !== "initial" && <Field label="Taxas (R$)" inputMode="decimal" value={fee} onChange={(ev) => setFee(ev.target.value)} />}
        <Field label="Observações (opcional)" value={note} onChange={(ev) => setNote(ev.target.value)} />
        {!e && kind !== "initial" && <Field label="Motivo da decisão (vai para o Diário)" value={reason} onChange={(ev) => setReason(ev.target.value)} hint="Opcional. Registra também a classificação do mercado neste momento." />}
        {error && <p className="text-xs text-down">{error}</p>}
        <Btn className="w-full" onClick={submit}>Salvar</Btn>
      </div>
    </Sheet>
  );
}
