"use client";

import { ChevronDown, ChevronUp, Stethoscope } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BackupPanel } from "@/components/BackupPanel";
import { Disclaimer } from "@/components/Shell";
import { Card, Field, Segmented, Title, Toggle } from "@/components/ui";
import { useApp } from "@/context/app";
import { ENGINE_CONFIG } from "@/lib/engine/config";
import { parseNum } from "@/lib/format";
import { requestPermission } from "@/lib/notifications";
import type { Settings } from "@/lib/types";

export default function SettingsPage() {
  const { data, update } = useApp();
  const s = data.settings;
  const [adv, setAdv] = useState(false);
  const [permMsg, setPermMsg] = useState<string | null>(null);
  const set = (p: Partial<Settings>) => update("settings", { ...s, ...p });
  const setN = (p: Partial<Settings["notifications"]>) => set({ notifications: { ...s.notifications, ...p } });
  const num = (v: string, min: number, max: number, fallback: number) => {
    const n = parseNum(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };

  return (
    <>
      <Card>
        <Title>Aparência e moeda</Title>
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-xs text-muted">Moeda principal</div>
            <Segmented value={s.currency} onChange={(v) => set({ currency: v })} options={[{ v: "BRL", l: "Real (BRL)" }, { v: "USD", l: "Dólar (USD)" }]} />
          </div>
          <div>
            <div className="mb-1 text-xs text-muted">Tema</div>
            <Segmented value={s.theme} onChange={(v) => set({ theme: v })} options={[{ v: "dark", l: "Escuro" }, { v: "light", l: "Claro" }]} />
          </div>
        </div>
      </Card>

      <Card delay={50}>
        <Title>Dados de mercado</Title>
        <Field label="Atualização automática (segundos, mín. 15)" inputMode="numeric" value={String(s.refreshSec)} onChange={(e) => set({ refreshSec: num(e.target.value, 15, 600, 30) })} />
        <p className="mt-2 text-[11px] text-muted">Somente endpoints públicos da Binance. Nenhuma chave, senha ou login é solicitado.</p>
        <div className="mt-2 border-t border-line pt-2">
          <Toggle checked={s.demoMode} onChange={(v) => set({ demoMode: v })} label="Modo demonstração" sub="Usa dados SIMULADOS (identificados na tela). Nunca misturados a dados reais." />
        </div>
      </Card>

      <Card delay={100}>
        <Title>Notificações locais</Title>
        <Toggle
          checked={s.notifications.enabled}
          onChange={async (v) => {
            if (v) {
              const ok = await requestPermission();
              setPermMsg(ok ? null : "Permissão de notificação negada pelo navegador/dispositivo.");
              setN({ enabled: ok });
            } else setN({ enabled: false });
          }}
          label="Ativar notificações"
          sub="Sem repetição a cada atualização de preço."
        />
        <Toggle checked={s.dynamicDca} onChange={(v) => set({ dynamicDca: v })} label="Aporte dinâmico (Medo & Ganância)" sub="OPCIONAL — desligado por padrão. Reforça no medo (1,5×) e reduz na ganância (0,5×). Custo ≈0,1%/9 anos. Por que NÃO é lucrativo: ganância extrema antecede +9,6% em 180d e medo profundo antecede −17,7% — a regra transfere dinheiro de dias bons para dias ruins. A versão lucrativa de comprar no medo (capitulação de RSI) já está ativa na janela de acumulação." />
        <Toggle checked={s.notifications.technical} onChange={(v) => setN({ technical: v })} label="Alertas técnicos" sub="Dip de acumulação, SELL PARCIAL e alerta estrutural" />
        <Toggle checked={s.notifications.informative} onChange={(v) => setN({ informative: v })} label="Avisos informativos" sub="Mudança de regime, oportunidade de acumulação" />
        <Field label="Intervalo mínimo entre notificações (min)" inputMode="numeric" value={String(s.notifications.minIntervalMin)} onChange={(e) => setN({ minIntervalMin: num(e.target.value, 5, 1440, 360) })} />
        {permMsg && <p className="mt-2 text-xs text-down">{permMsg}</p>}
      </Card>

      <Card delay={150}>
        <Title>Limites de monitoramento</Title>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Alerta de BUY (score)" inputMode="numeric" value={String(s.monitoring.buyAlertScore)} onChange={(e) => set({ monitoring: { ...s.monitoring, buyAlertScore: num(e.target.value, 0, 100, 60) } })} />
          <Field label="Alerta de SELL (score)" inputMode="numeric" value={String(s.monitoring.sellAlertScore)} onChange={(e) => set({ monitoring: { ...s.monitoring, sellAlertScore: num(e.target.value, 0, 100, 65) } })} />
        </div>
        <p className="mt-2 text-[11px] text-muted">Aporte mensal, reserva e metas são editados na aba Acumulação.</p>
      </Card>

      <Card delay={200}>
        <Title>Backup e dados</Title>
        <BackupPanel />
      </Card>

      <Card delay={250}>
        <button onClick={() => setAdv(!adv)} className="flex w-full items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-widest text-muted">Avançado — motor de inteligência</span>
          {adv ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {adv && (
          <div className="mt-3 space-y-3 text-xs text-muted">
            <p>Pesos e limiares ficam em <code>src/lib/engine/config.ts</code> (documentados). Valores atuais (somente leitura):</p>
            <pre className="max-h-64 overflow-auto rounded-xl bg-card2 p-2 text-[10px] text-fg">{JSON.stringify({ tfWeights: ENGINE_CONFIG.tfWeights, estrategia: "ACUMULA-2 v5.0 (decisão diária)", regras: { sellParcial: "BULL + ciclo > 250d + preço > EMA50 +26% + RSI > 74 → realizar 15% (guard EXP-11: bloqueado em zona de acumulação)", alertaEstrutural: "evidência independente de topo (distribuição + exaustão de momentum) com preço perto das máximas (dd_ATH > −25) — dd profundo/idade/regime NÃO pontuam (EXP-13: eram zona de acumulação, f365 +64,7%)", compra: "níveis ACUMULA-2 (BOA/FORTE/EXCEPCIONAL liberam tranche da escada) + dip clássico RSI<30 com regime intacto; BEAR = contexto de risco" }, evidencia: "research/RELATORIO_FINAL.md (backtest 2018-2026, walk-forward)" }, null, 2)}</pre>
            <p><b>Status:</b> ACUMULA-2 v5.0 — motor de oportunidade (EXP-9/10/11/12): BUY SCORE = atratividade de acumulação; estados derivados dos níveis; BEAR é contexto de risco, não impedimento de compra (ACUMULA-1 v4.0 aposentado após a missão de reestruturação).</p>
          </div>
        )}
      </Card>

      <Link href="/diagnostico" className="flex items-center gap-3 rounded-3xl border border-line bg-card p-4 active:bg-card2">
        <Stethoscope className="text-gold" size={20} />
        <div className="text-sm">
          <div className="font-bold">Diagnóstico técnico</div>
          <div className="text-xs text-muted">Verifique dados, candles e cálculo dos indicadores.</div>
        </div>
      </Link>
      <Disclaimer />
    </>
  );
}
