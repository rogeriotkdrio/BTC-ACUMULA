"use client";

import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Disclaimer } from "@/components/Shell";
import { Badge, Btn, Card, Empty, Field, Select, Sheet, Title } from "@/components/ui";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import { marketIntelligence } from "@/lib/engine/explore";
import { fmtDate, todayIso, uid } from "@/lib/format";
import type { JournalEntry, JournalKind } from "@/lib/types";

const KIND: Record<JournalKind, { l: string; t: "green" | "red" | "orange" | "gray" | "yellow" }> = {
  buy: { l: "COMPRA", t: "green" },
  sell: { l: "VENDA", t: "red" },
  deposit: { l: "APORTE", t: "yellow" },
  withdraw: { l: "RETIRADA", t: "orange" },
  reserve_use: { l: "USO DA RESERVA", t: "orange" },
  note: { l: "NOTA", t: "gray" },
};

export default function JournalPage() {
  const { data, update } = useApp();
  const m = useMarket();
  const [open, setOpen] = useState(false);
  const list = [...data.journal].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return (
    <>
      <Card>
        <Title right={<button onClick={() => setOpen(true)} className="flex items-center gap-1 text-xs font-bold text-gold"><Plus size={14} />Novo registro</button>}>Diário de investimentos</Title>
        <p className="text-xs text-muted">Anote o motivo de cada decisão. Revisitar o histórico ajuda a perceber impulsos e FOMO.</p>
      </Card>
      {list.length === 0 ? (
        <Empty>Nenhum registro ainda.</Empty>
      ) : (
        list.map((e) => (
          <Card key={e.id}>
            <div className="flex items-center justify-between">
              <Badge tone={KIND[e.kind].t}>{KIND[e.kind].l}</Badge>
              <span className="text-xs text-muted">{fmtDate(e.date)}</span>
            </div>
            <p className="mt-2 text-sm font-medium">{e.reason}</p>
            {e.note && <p className="mt-1 text-xs text-muted">{e.note}</p>}
            {e.marketLabel && <p className="mt-2 text-[11px] text-muted">Mercado na ocasião: <b>{e.marketLabel}</b></p>}
            <button aria-label="Remover registro" onClick={() => update("journal", data.journal.filter((x) => x.id !== e.id))} className="mt-2 text-muted"><Trash2 size={14} /></button>
          </Card>
        ))
      )}
      {open && <NewEntry label={marketIntelligence(m.analysis).label} onClose={() => setOpen(false)} />}
      <Disclaimer />
    </>
  );
}

function NewEntry({ label, onClose }: { label: string; onClose: () => void }) {
  const { update } = useApp();
  const [kind, setKind] = useState<JournalKind>("note");
  const [date, setDate] = useState(todayIso());
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const save = () => {
    if (!reason.trim()) return setErr("Descreva o motivo da decisão.");
    const e: JournalEntry = { id: uid(), kind, date, reason: reason.trim(), note: note.trim() || undefined, marketLabel: label };
    update("journal", (j) => [e, ...j]);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title="Novo registro">
      <div className="space-y-3">
        <Select label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as JournalKind)}>
          {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.l}</option>)}
        </Select>
        <Field label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Field label="Motivo da decisão" value={reason} onChange={(e) => setReason(e.target.value)} />
        <Field label="Observações pessoais" value={note} onChange={(e) => setNote(e.target.value)} />
        <p className="text-[11px] text-muted">Classificação do mercado registrada automaticamente: <b>{label}</b></p>
        {err && <p className="text-xs text-down">{err}</p>}
        <Btn className="w-full" onClick={save}>Salvar</Btn>
      </div>
    </Sheet>
  );
}
