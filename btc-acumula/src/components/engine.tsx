"use client";

import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { useState } from "react";
import type { AnalysisResult } from "@/lib/engine/engine";
import { layerStates, marketIntelligence, strategyInterpretation } from "@/lib/engine/explore";
import { useMarket } from "@/context/market";
import type { Check as Chk, Layer } from "@/lib/engine/util";
import { Badge, Card, ScoreBar, Title, toneBg, toneText, type Tone } from "./ui";

export function IntelligenceCard({ a }: { a: AnalysisResult }) {
  const [open, setOpen] = useState(false);
  const i = marketIntelligence(a);
  return (
    <Card delay={120}>
      <Title>Inteligência de mercado</Title>
      <div className={`rounded-2xl border p-3 ${toneBg[i.tone as Tone]}`}>
        <div className="text-base font-black leading-tight">{i.label}</div>
        <div className="mt-0.5 text-xs opacity-90">{i.short}</div>
      </div>
      {i.stats && i.stats.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {i.stats.map((s) => (
            <div key={s.label} className="rounded-2xl bg-card2 p-2.5 text-center">
              <div className="text-sm font-black text-up">{s.value}</div>
              <div className="mt-0.5 text-[10px] leading-tight text-muted">{s.label}</div>
            </div>
          ))}
        </div>
      )}
      <p className="mt-3 text-sm leading-relaxed">{i.explanation}</p>
      {(i.detail || i.factors.length > 0) && (
        <>
          <button onClick={() => setOpen(!open)} className="mt-3 flex items-center gap-1 text-xs font-bold text-gold">
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Entenda o cenário
          </button>
          {open && (
            <div className="mt-2 space-y-2">
              {i.detail && <p className="whitespace-pre-line text-xs leading-relaxed text-muted">{i.detail}</p>}
              {i.factors.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Fatores que contribuíram</p>
                  <ul className="mt-1 space-y-1 text-xs text-muted">
                    {i.factors.map((f) => (
                      <li key={f}>• {f}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export function LayersPanel({ a }: { a: AnalysisResult }) {
  const { layers, resBadge, resCaption } = layerStates(a);
  const resTone: Tone = a.buyStatus.startsWith("OPORTUNIDADE") ? "green" : a.buyStatus === "CAUTELA — SEM COMPRA EXTRA" || a.partialStatus === "SELL PARCIAL SUGERIDO" || a.topStatus === "ALERTA ESTRUTURAL ATIVO" ? "red" : a.buyStatus === "AGUARDAR COMPRAS EXTRAS" ? "orange" : "gray";
  return (
    <div className="space-y-2">
      {layers.map((l) => (
        <div key={l.tf} className="flex items-center justify-between gap-2 rounded-2xl bg-card2 px-3 py-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted">
              {l.tf} · {l.role}
            </div>
            <div className={`text-xs font-bold ${toneText[l.tone as Tone]}`}>{l.text}</div>
          </div>
        </div>
      ))}
      <div className="rounded-2xl border border-line p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted">Decisão do motor</span>
          <Badge tone={resTone}>{resBadge}</Badge>
        </div>
        <p className="mt-1.5 text-xs text-muted">{resCaption}</p>
        <p className="mt-2 text-[10px] leading-snug text-muted">
          A decisão usa o DIÁRIO (candle fechado). 4H e 1H são contexto de leitura e não alteram o motor.
        </p>
      </div>
    </div>
  );
}

const statusTone = (s: string): Tone => (s.startsWith("OPORTUNIDADE") || s.startsWith("DIP") || s.startsWith("JANELA") || s.includes("MODO ACUMULAÇÃO") || s === "DCA NORMAL" ? "green" : s.includes("SUGERIDO") || s.includes("ALERTA ESTRUTURAL ATIVO") || s.includes("CONFIRMADO") ? "red" : s.includes("CAUTELA") || s.includes("AGUARDAR COMPRAS EXTRAS") || s.includes("PENDENTE") || s.includes("FORMAÇÃO") || s.includes("DETERIORAÇÃO") ? "orange" : "gray");

export function StrategySummary({ a }: { a: AnalysisResult }) {
  if (!a.ready || !a.evaluation) {
    return (
      <Card delay={180}>
        <Title>Resumo da estratégia</Title>
        <div className="rounded-2xl bg-card2 p-3 text-sm font-bold text-muted">ANÁLISE INDISPONÍVEL — AGUARDANDO DADOS</div>
        {a.reason && <p className="mt-2 text-xs text-muted">{a.reason}</p>}
      </Card>
    );
  }
  const ev = a.evaluation;
  const topBlocked = ev.top.blocked;
  const mkt = useMarket();
  const stabil = ev.buy.layer.factors.some((f) => f.key === "estabil" && f.points > 0);
  return (
    <Card delay={180}>
      <Title right={<Badge tone={ev.regime.regime === "BULL" ? "green" : ev.regime.regime === "BEAR" ? "orange" : "yellow"}>{ev.regime.label} · contexto de risco, não impedimento</Badge>}>Resumo da estratégia</Title>
      <div className="space-y-3">
        <ScoreBar label="BUY SCORE · atratividade de acumulação (ACUMULA-2)" score={ev.buy.score} tone="bg-up" />
        <ScoreBar label="SELL PARCIAL" score={ev.partial.score} tone="bg-btc" />
        <ScoreBar label={topBlocked ? "SELL TOPO (BLOQUEADO — sem investigação de topo fora da zona de máximas)" : "SELL TOPO"} score={ev.top.score} tone="bg-down" />
        <p className="text-[11px] text-muted">Atratividade histórica — não é garantia de fundo. Estatísticas auditadas por episódios (EXP-17).</p>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Badge tone={statusTone(a.buyStatus)}>BUY: {a.buyStatus}</Badge>
        <Badge tone={statusTone(a.partialStatus)}>PARCIAL: {a.partialStatus}</Badge>
        <Badge tone={statusTone(a.topStatus)}>TOPO: {a.topStatus}</Badge>
        <Badge tone={stabil ? "green" : "orange"}>ESTABILIZAÇÃO: {stabil ? "Ativa" : "Pendente"}</Badge>
      </div>
      <p className="mt-3 text-sm">
        <span className="font-bold">Interpretação: </span>
        {strategyInterpretation(a)}
      </p>
      <p className="mt-2 text-[11px] text-muted">
        Estratégia ACUMULA-2 (motor de oportunidade — EXP-9/10/11/12): decisão diária, somente candles fechados. O BUY SCORE mede a
        atratividade da ACUMULAÇÃO (profundidade + estabilização + capitulação), não critérios de tendência: BEAR é contexto de risco,
        não impedimento de compra. Scores são contexto, não ordens. Sem estabilização, a escada da reserva NÃO libera tranche (aguarda
        RSI↑ e fechamento↑) — o DCA-base segue integral.
      </p>
      <p className="mt-1 text-[10px] text-muted">
        Fonte: Binance spot (BTCUSDT){mkt.lastUpdate ? ` · atualizado ${new Date(mkt.lastUpdate).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : ""}{mkt.stale ? " · dados atrasados" : ""}.
      </p>
    </Card>
  );
}

function Checks({ checks }: { checks: Chk[] }) {
  return (
    <ul className="space-y-1">
      {checks.map((c, i) => (
        <li key={i} className="flex items-start gap-1.5 text-xs">
          {c.ok ? <Check size={13} className="mt-0.5 shrink-0 text-up" /> : <X size={13} className="mt-0.5 shrink-0 text-down" />}
          <span className={c.ok ? "" : "text-muted"}>{c.label}</span>
        </li>
      ))}
    </ul>
  );
}

function LayerFactors({ title, layer, weight }: { title: string; layer: Layer; weight: string }) {
  return (
    <div className="rounded-2xl bg-card2 p-3">
      <div className="mb-1.5 flex justify-between text-xs font-bold">
        <span>
          {title} <span className="font-normal text-muted">({weight})</span>
        </span>
        <span>{layer.score.toFixed(0)}/100</span>
      </div>
      <ul className="space-y-0.5 text-[11px]">
        {layer.factors.map((f) => (
          <li key={f.key} className={`flex justify-between gap-2 ${f.points > 0 ? "" : "text-muted"}`}>
            <span>{f.label}</span>
            <span className="shrink-0 font-mono">
              {f.points}/{f.max}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Painel técnico detalhado (sob demanda) — decisão diária ACUMULA-1. */
export function EngineDetails({ a }: { a: AnalysisResult }) {
  const [tab, setTab] = useState<"buy" | "partial" | "top">("buy");
  if (!a.ready || !a.evaluation) return <p className="text-sm text-muted">Análise indisponível — aguardando dados.</p>;
  const ev = a.evaluation;
  const s = ev.strat;
  const cur = tab === "buy" ? ev.buy : tab === "partial" ? ev.partial : ev.top;
  return (
    <div className="space-y-3">
      <div className="flex gap-1 rounded-xl bg-card2 p-1">
        {(["buy", "partial", "top"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`min-h-8 flex-1 rounded-lg text-xs font-bold ${tab === t ? "bg-gold text-black" : "text-muted"}`}>
            {t === "buy" ? "BUY" : t === "partial" ? "SELL PARCIAL" : "SELL TOPO"}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold">Score oficial: {cur.score.toFixed(0)}/100</span>
        <Badge tone={statusTone(tab === "buy" ? a.buyStatus : tab === "partial" ? a.partialStatus : a.topStatus)}>{tab === "buy" ? a.buyStatus : tab === "partial" ? a.partialStatus : a.topStatus}</Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-2xl bg-card2 p-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted">Ciclo</div>
          <div className="font-bold">{s.cycleAge !== null ? `${s.cycleAge} dias pós-halving` : "—"}</div>
        </div>
        <div className="rounded-2xl bg-card2 p-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted">Drawdown 365d</div>
          <div className="font-bold">{s.dd365.toFixed(1)}%</div>
        </div>
        <div className="rounded-2xl bg-card2 p-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted">Drawdown vs MÁXIMA</div>
          <div className="font-bold">{s.ddAth.toFixed(1)}%</div>
        </div>
        <div className="rounded-2xl bg-card2 p-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted">Dist. EMA50</div>
          <div className="font-bold">{s.distE50 >= 0 ? "+" : ""}{s.distE50.toFixed(1)}%</div>
        </div>
        <div className="rounded-2xl bg-card2 p-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted">RSI diário</div>
          <div className="font-bold">{s.rsi.toFixed(1)}</div>
        </div>
      </div>
      <LayerFactors title="Decomposição do score (a soma é o score oficial)" layer={cur.layer} weight="100%" />
      {tab === "buy" ? (
        <>
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Fatores favoráveis à acumulação</div>
            {cur.checks.some((c) => c.ok) ? <Checks checks={cur.checks.filter((c) => c.ok)} /> : <p className="text-xs text-muted">Nenhum fator favorável ativo — momento de disciplina.</p>}
          </div>
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Fatores de cautela</div>
            {cur.checks.some((c) => !c.ok) ? <Checks checks={cur.checks.filter((c) => !c.ok)} /> : <p className="text-xs text-muted">Nenhum alerta relevante.</p>}
          </div>
        </>
      ) : (
        <>
          <div>
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Condições do setup (obrigatórias)</div>
            {cur.checks.filter((c) => !c.label.includes("CONTEXTO") && !c.label.includes("não obrigatório")).some((c) => c.ok) || tab === "partial" ? (
              <Checks checks={cur.checks.filter((c) => !c.label.includes("CONTEXTO") && !c.label.includes("não obrigatório"))} />
            ) : (
              <p className="text-xs text-muted">Nenhuma condição atendida.</p>
            )}
          </div>
          {cur.checks.some((c) => c.label.includes("CONTEXTO") || c.label.includes("não obrigatório")) && (
            <div>
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Contexto (não pontua)</div>
              <Checks checks={cur.checks.filter((c) => c.label.includes("CONTEXTO") || c.label.includes("não obrigatório"))} />
            </div>
          )}
        </>
      )}
      <p className="text-[11px] leading-relaxed text-muted">
        <span className="font-bold">Ação sugerida: </span>
        {cur.action}. Regras e evidência: research/RELATORIO_FINAL.md (backtest 2018-2026, sem lookahead, taxas inclusas).
      </p>
    </div>
  );
}
