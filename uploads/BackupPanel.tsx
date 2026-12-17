"use client";

import { Download, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useApp } from "@/context/app";
import { exportBackup, parseBackup } from "@/lib/storage";
import { Btn, Sheet } from "./ui";

export function BackupPanel() {
  const { data, replaceAll, clearAll } = useApp();
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState<ReturnType<typeof parseBackup> | null>(null);

  const doExport = () => {
    const blob = new Blob([exportBackup(data)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `btc-acumula-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMsg({ ok: true, text: "Backup exportado. Guarde o arquivo em local seguro." });
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      setPending(parseBackup(await f.text()));
      setMsg(null);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Backup inválido." });
    }
    if (file.current) file.current.value = "";
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Btn variant="soft" onClick={doExport} className="flex items-center justify-center gap-2">
          <Download size={16} /> Exportar
        </Btn>
        <Btn variant="soft" onClick={() => file.current?.click()} className="flex items-center justify-center gap-2">
          <Upload size={16} /> Importar
        </Btn>
      </div>
      <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <Btn variant="ghost" onClick={() => setConfirm(true)} className="flex w-full items-center justify-center gap-2 text-down">
        <Trash2 size={16} /> Limpar todos os dados
      </Btn>
      {msg && <p className={`text-xs ${msg.ok ? "text-up" : "text-down"}`}>{msg.text}</p>}

      <Sheet open={!!pending} onClose={() => setPending(null)} title="Restaurar backup?">
        <p className="mb-3 text-sm text-muted">
          O backup contém {pending?.transactions.length} transações, {pending?.journal.length} registros no diário e {pending?.goals.length} metas. Os dados atuais serão <b>substituídos</b>.
        </p>
        <Btn
          className="w-full"
          onClick={async () => {
            if (pending) await replaceAll(pending);
            setPending(null);
            setMsg({ ok: true, text: "Backup restaurado com sucesso." });
          }}
        >
          Restaurar
        </Btn>
      </Sheet>
      <Sheet open={confirm} onClose={() => setConfirm(false)} title="Apagar tudo?">
        <p className="mb-3 text-sm text-muted">Isso apaga carteira, reserva, diário, metas e configurações deste dispositivo. Exporte um backup antes. Esta ação não pode ser desfeita.</p>
        <Btn
          variant="danger"
          className="w-full"
          onClick={async () => {
            await clearAll();
            setConfirm(false);
            setMsg({ ok: true, text: "Dados apagados." });
          }}
        >
          Sim, apagar definitivamente
        </Btn>
      </Sheet>
    </div>
  );
}
