"use client";

import { ChevronDown, ChevronUp, NotebookPen, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Disclaimer } from "@/components/Shell";
import { Badge, Btn, Card, Empty, Field, Progress, Select, Sheet, Stat, Title, toneBg, type Tone } from "@/components/ui";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import { accumulationAdvice, marketIntelligence } from "@/lib/engine/explore";
import { DEPTH_TIERS, dynamicDcaSuggestion } from "@/lib/engine/strategy";
import { adaptiveMonthly, LEVEL_EVIDENCE } from "@/lib/engine/opportunity";
import { daysSinceAthFromCandles, findAnalogues } from "@/lib/engine/analogos";
import { fmtBrl, fmtBtc, fmtDate, fmtNum, fmtPct, fmtUsd, parseNum, todayIso, uid } from "@/lib/format";
import { ONCHAIN_ATTRIBUTION, ONCHAIN_DECISION_NOTE, onchainContextLabel, refreshOnchain, type OnchainSnapshot, type OnchainValue } from "@/lib/market/onchain";
import { computePosition, valuate } from "@/lib/portfolio";
import { computeFeatures } from "@/lib/indicators";
import { goalProgress, lumpPlan, reserveLadder, simulate, splitMonthly, summarizeReserve, validateReserve } from "@/lib/planning";
import type { Goal, JournalEntry, ReserveEntry } from "@/lib/types";

export default function AccumulationPage() {
  return (
    <>
      <Advice />
      <Opportunity />
      <OnchainPanel />
      <LumpSumCard />
      <Planning />
      <Reserve />
      <Simulator />
      <Goals />
      <Link href="/diario" className="flex items-center gap-3 rounded-3xl border border-line bg-card p-4 active:bg-card2">
        <NotebookPen className="text-gold" size={20} />
        <div className="text-sm">
          <div className="font-bold">Diário de investimentos</div>
          <div className="text-xs text-muted">Histórico das suas decisões e do mercado em cada momento.</div>
        </div>
      </Link>
      <Disclaimer />
    </>
  );
}

function Advice() {
  const m = useMarket();
  const [open, setOpen] = useState(false);
  const adv = accumulationAdvice(m.analysis);
  return (
    <Card>
      <Title>Estratégia de compras</Title>
      <div className={`rounded-2xl border p-3 ${toneBg[adv.tone as Tone]}`}>
        <div className="text-base font-black">{adv.label}</div>
      </div>
      <p className="mt-3 text-sm">{adv.summary}</p>
      <button onClick={() => setOpen(!open)} className="mt-3 flex items-center gap-1 text-xs font-bold text-gold">
        {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Justificativa
      </button>
      {open && (
        <ul className="mt-2 space-y-1 text-xs text-muted">
          {adv.reasons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted">O app nunca compra automaticamente. Priorize disciplina e acumulação gradual.</p>
    </Card>
  );
}

function nextDate(day: number) {
  const n = new Date();
  let d = new Date(n.getFullYear(), n.getMonth(), Math.min(day, 28));
  if (d < new Date(n.getFullYear(), n.getMonth(), n.getDate())) d = new Date(n.getFullYear(), n.getMonth() + 1, Math.min(day, 28));
  return d.toLocaleDateString("pt-BR");
}

function Opportunity() {
  const { data } = useApp();
  const m = useMarket();
  const s = data.settings;
  const ev = m.analysis.evaluation;
  if (!ev) return null;
  const st = ev.strat;
  const opp = st.opp;
  // estabilização de preço (RSI↑ e fechamento↑) no último candle diário FECHADO — a confirmação com evidência (§11/§12)
  const stabil = opp ? opp.factors.some((x) => x.key === "stabil") : false;
  const h = m.fngHistory;
  const delta = (d: number) => (h.length > d ? h[h.length - 1] - h[h.length - 1 - d] : null);
  const highlight = (min: number, max: number) => (st.ddAth > min && st.ddAth <= max ? "border border-gold" : "");
  const resBalance = summarizeReserve(data.reserve, 0).balance;
  const ym = new Date().toISOString().slice(0, 7);
  const usedThisMonth = data.reserve.filter((x) => x.kind === "withdraw" && x.date.startsWith(ym)).reduce((a, x) => a + x.brl, 0);
  const ladder = reserveLadder(resBalance, st.ddAth, stabil, usedThisMonth, s.monthlyAmount);
  const adapt = opp ? adaptiveMonthly(opp.level, s.monthlyAmount, resBalance) : null;
  // analogias históricas (EXP-9) — mesmas features e pesos do estudo
  const analog = useMemo(() => {
    const closed = m.candles.d.filter((c) => c.closeTime <= m.now);
    if (closed.length < 260 || !opp) return null;
    const F = computeFeatures(closed);
    const i = F.close.length - 1;
    const d200 = F.ema200[i] > 0 ? ((F.close[i] - F.ema200[i]) / F.ema200[i]) * 100 : NaN;
    let sum = 0;
    let sum2 = 0;
    let n = 0;
    for (let j = i - 29; j <= i; j++) {
      const r = F.close[j - 1] > 0 ? F.close[j] / F.close[j - 1] - 1 : NaN;
      if (!Number.isNaN(r)) {
        sum += r;
        sum2 += r * r;
        n++;
      }
    }
    const vol = n >= 20 ? Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2)) * Math.sqrt(365) * 100 : NaN;
    return findAnalogues(
      {
        dd: st.ddAth,
        dur: daysSinceAthFromCandles(F.close, i),
        fng: m.analysis.fng,
        rsi: F.rsi[i],
        d200,
        roc: F.roc[i],
        vol,
      },
      40,
    );
  }, [m.candles.d, m.now, m.analysis.fng, st.ddAth, opp]);
  if (!opp) return null;
  const levelTone: Tone = opp.level === "EXCEPCIONAL" || opp.level === "FORTE" ? "green" : opp.level === "BOA" ? "yellow" : opp.level === "ALERTA_RISCO" ? "red" : "gray";
  return (
    <Card delay={30}>
      <Title right={<Badge tone={levelTone}>{opp.label}</Badge>}>Motor de oportunidade de acumulação</Title>
      <p className="text-xs text-muted">
        Pergunta central: &ldquo;diante dos dados atuais, do histórico do Bitcoin, do horizonte de acumulação e do capital disponível,
        existe uma oportunidade interessante para aumentar minha posição em BTC?&rdquo; — pesando o risco de comprar e cair mais
        <b> e também</b> o custo de esperar demais (ACUMULA-2 · estudos EXP-9/EXP-10).
      </p>
      <div className="mt-2 rounded-2xl bg-card2 p-3">
        <p className="text-sm font-bold leading-relaxed">{opp.verdict}</p>
        <p className="mt-1.5 text-[11px] text-muted">Evidência do nível: {LEVEL_EVIDENCE[opp.level]}</p>
      </div>
      {adapt && opp.mult !== 1 && (
        <div className="mt-2 rounded-2xl border border-line p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted">Aporte adaptativo (modo opcional P5)</span>
            <Badge tone={opp.mult > 1 ? "green" : "orange"}>{opp.mult.toFixed(2)}×</Badge>
          </div>
          <p className="mt-1.5 text-sm font-bold">Aporte do mês sugerido: {fmtBrl(adapt.buy)}{adapt.fromReserve > 0 ? ` (inclui ${fmtBrl(adapt.fromReserve)} da reserva)` : ""}{adapt.toReserve > 0 ? ` · ${fmtBrl(adapt.toReserve)} vão para a reserva (anti-FOMO)` : ""}</p>
          <p className="mt-1 text-[10px] text-muted">
            Backtest EXP-10: mais BTC que o ACUMULA-1 em TODAS as janelas (FULL 22,2 vs 20,0 · OOS 2,84 vs 2,79 · 2012+ 6.520 vs 6.019 — único modo a vencer o DCA puro na janela longa), com drawdown 2,2 p.p. mais profundo — por isso é opcional, default continua DCA integral.
          </p>
        </div>
      )}
      <div className="mt-2 rounded-2xl bg-card2 p-3">
        <p className="text-sm font-bold">{ladder.tranche > 0 ? `Tranche da reserva: ${fmtBrl(ladder.tranche)}` : "Reserva em espera"}</p>
        <p className="mt-0.5 text-[11px] text-muted">{ladder.reason}</p>
        <p className="mt-1 text-[10px] text-muted">Reserva disponível: {fmtBrl(resBalance)} · teto mensal de tranche: {fmtBrl(s.monthlyAmount)} · usado no mês: {fmtBrl(usedThisMonth)}</p>
      </div>
      <div className="mt-3 grid gap-1.5">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Fatores a favor</p>
        {opp.factors.length === 0 && <p className="text-xs text-muted">Nenhum fator de oportunidade ativo — momento de disciplina.</p>}
        {opp.factors.map((x) => (
          <p key={x.key} className="text-xs">✓ <b>{x.label}</b>{x.evidence && <span className="text-muted"> — {x.evidence}</span>}</p>
        ))}
        <p className="mt-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">Fatores contrários / cautela</p>
        {opp.contra.length === 0 && <p className="text-xs text-muted">Nenhum fator contrário relevante.</p>}
        {opp.contra.map((x) => (
          <p key={x.key} className="text-xs">✗ {x.label}{x.evidence && <span className="text-muted"> — {x.evidence}</span>}</p>
        ))}
      </div>
      {analog && (
        <div className="mt-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">Evidência COMPLEMENTAR — situações mais parecidas com hoje (EXP-9, K=40 · estado completo, 7 dimensões)</p>
          <p className="mt-1 text-xs">
            Depois de estados como o atual: mediana <b>7d {analog.agg.f7.mediana}%</b> · 30d <b>{analog.agg.f30.mediana}%</b> · 90d <b>{analog.agg.f90.mediana}%</b> ·
            180d <b>{analog.agg.f180.mediana}%</b> · 365d <b>{analog.agg.f365.mediana}%</b> — {analog.agg.f365.pos_pct}% terminaram positivos em 365d.
            Máx. queda adicional típica (mdd180): <b>{analog.agg.mdd180.mediana}%</b>.
          </p>
          <p className="mt-1 text-[11px] text-muted">
            Composição do grupo: <b>{analog.top.filter((r) => r.dd <= -50).length}/40</b> com queda ≥50% · distância média{" "}
            {(analog.top.reduce((acc, r) => acc + (r.dist ?? 0), 0) / Math.max(analog.top.length, 1)).toFixed(2)}σ. As analogias exigem
            similaridade TAMBÉM em duração, F&G, RSI, momentum e volatilidade — por isso são mais CONSERVADORAS que a estatística por
            profundidade (principal). Leituras ao vivo bem abaixo da mediana (ex.: −6,5%) caem na cauda inferior da distribuição — a faixa
            completa, o % positivos e os piores casos estão sempre à vista; nada é escondido.
          </p>
          <div className="mt-2 overflow-hidden rounded-2xl border border-line">
            <table className="w-full text-[11px]">
              <thead className="bg-card2 text-muted">
                <tr>
                  <th className="p-1.5 text-left">Data</th>
                  <th className="p-1.5 text-right">dd</th>
                  <th className="p-1.5 text-right">F&amp;G</th>
                  <th className="p-1.5 text-right">RSI</th>
                  <th className="p-1.5 text-right">180d</th>
                  <th className="p-1.5 text-right">365d</th>
                </tr>
              </thead>
              <tbody>
                {analog.top.slice(0, 8).map((x) => (
                  <tr key={x.date}>
                    <td className="p-1.5">{fmtDate(x.date)}</td>
                    <td className="p-1.5 text-right">{x.dd}%</td>
                    <td className="p-1.5 text-right">{x.fng ?? "—"}</td>
                    <td className="p-1.5 text-right">{Math.round(x.rsi)}</td>
                    <td className="p-1.5 text-right">{x.f180 ?? "—"}%</td>
                    <td className="p-1.5 text-right">{x.f365 ?? "—"}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1.5 text-[11px] text-muted">
            Leitura honesta — inclui os que deram errado: piores análogos {analog.worst.map((x) => `${fmtDate(x.date)} (${x.f180 ?? "?"}%/180d)`).join(" · ")}. 2014 está entre os mais parecidos
            com hoje e seguiu caindo ~6 meses antes do fundo real. O app NÃO promete fundo: promete zona estatisticamente favorável com pacing de tranches.
            Referência offline (EXP-17, 2026-12-16): as 40 analogias do snapshot eram TODAS em queda ≥50% — mediana +45,1% (p10 −7,4 · p90 +80,4 ·
            80% positivos), mais conservadora que a principal (+115,7%) — exatamente o papel de contrapeso.
          </p>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">{opp.costOfWaiting}</p>
      <p className="mt-1.5 text-xs text-muted">{opp.risks}</p>
      <p className="mt-1.5 text-xs text-muted">{opp.whatWouldChange}</p>
      {h.length > 7 && (
        <p className="mt-1.5 text-xs text-muted">
          Evolução do F&amp;G real: 7d {delta(7)!>=0?"+":""}{delta(7)} · 14d {delta(14)!>=0?"+":""}{delta(14)} · 30d {delta(30)!>=0?"+":""}{delta(30)} — CONTEXTO apenas: estudo §12 mostra que F&amp;G (nível ou tendência) não é confirmação suficiente para tranche.
        </p>
      )}
      <div className="mt-3 overflow-hidden rounded-2xl border border-line">
        <table className="w-full text-[11px]">
          <thead className="bg-card2 text-muted">
            <tr>
              <th className="p-1.5 text-left">Profundidade</th>
              <th className="p-1.5 text-right">180d</th>
              <th className="p-1.5 text-right">365d</th>
              <th className="p-1.5 text-left">Nota</th>
            </tr>
          </thead>
          <tbody>
            {[...DEPTH_TIERS].reverse().map((z) => (
              <tr key={z.label} className={highlight(z.min, z.max)}>
                <td className="p-1.5">{z.min}% a {z.max}% — {z.label}</td>
                <td className="p-1.5 text-right">+{z.f180}%</td>
                <td className="p-1.5 text-right">+{z.f365}%</td>
                <td className="p-1.5 text-muted">{z.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[10px] text-muted">
        <b>Estatística PRINCIPAL</b> = grupo do nível atual (regra do motor replicada no histórico, EXP-17): EXCEPCIONAL 1.499 dias =
        133 episódios independentes (dur. média 11,3d) · mediana +115,7% · 94% positivos · fora da amostra +74,2%; FORTE 1.003 dias =
        178 episódios · +128,5% · OOS +109,8%. <b>Complementares</b>: a tabela abaixo cobre TODOS os dias de cada faixa (−70..−60:
        869 dias com futuro completo = 71 episódios · +101,4% · IC95 [+47,+148]); o subgrupo com estabilização (875 dias = 462
        episódios · +123,0% · IC95 [+73,+154]) é outra evidência complementar. Contagens por dia incluem dias consecutivos do mesmo
        episódio — as por episódio são as honestas. Medianas de GRUPO ≠ previsão. Fontes: research/exp17_episodios.py ·
        drawdown_study.py · analogs_study.py · EXP-10. Análise informativa — NUNCA ordem de compra ou venda. Idade do ciclo e
        profundidade nunca são motivos de venda; reforços sempre em tranches (MAE90 mediano −21%).
      </p>
    </Card>
  );
}

function fmtDay(iso?: string) {
  if (!iso) return "";
  const p = iso.split("-");
  return p.length === 3 ? `${p[2]}/${p[1]}` : iso;
}

/** Painel on-chain — CAMADA EXCLUSIVAMENTE INFORMATIVA (orientação 2026-12-17). */
function OnchainPanel() {
  const [snap, setSnap] = useState<OnchainSnapshot | null>(null);
  useEffect(() => {
    let alive = true;
    const run = () => refreshOnchain().then((s) => alive && setSnap(s));
    run();
    const t = setInterval(run, 6 * 60 * 60 * 1000); // re-checa a cada 6h — o gate diário (TTL 24h) decide se busca
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  const v = snap?.values ?? {};
  const n = Object.keys(v).length;
  const ctx = onchainContextLabel(snap);
  const row = (label: string, x?: OnchainValue, fmt?: (x: number) => string, note?: string) => (
    <li className="flex items-baseline justify-between gap-2 py-1.5">
      <span className="text-[12px]">
        {label}
        {x && <span className="ml-1 text-[10px] text-muted">{fmtDay(x.date)}{x.stale ? " · cache" : ""}</span>}
      </span>
      <span className="text-right">
        <span className="block text-[12px] font-bold">{x ? fmt?.(x.value) ?? String(x.value) : "—"}</span>
        {note && <span className="block text-[10px] font-normal text-muted">{note}</span>}
      </span>
    </li>
  );
  const tone = ctx?.kind === "euforia" ? "red" : ctx?.kind === "prejuizo" ? "green" : "gray";
  return (
    <Card delay={35}>
      <Title right={<Badge tone="gray">contexto</Badge>}>On-chain (informativo)</Title>
      <p className="text-xs text-muted">
        Capitalização realizada (custo médio dos UTXOs) e rede — leitura de ciclo histórico ao lado do F&amp;G. Nada aqui dispara
        venda, altera a recomendação de compra integral ou cancela o aporte-base.
      </p>
      {n === 0 ? (
        <Empty>On-chain indisponível agora — as fontes não responderam e nada é inventado. Nova tentativa automática no próximo ciclo (fallback silencioso).</Empty>
      ) : (
        <>
          {ctx && (
            <div className="mt-2 rounded-2xl bg-card2 p-3">
              <Badge tone={tone}>{ctx.kind === "euforia" ? "atenção" : ctx.kind === "prejuizo" ? "acumulador" : "neutro"}</Badge>
              <p className="mt-1.5 text-sm font-bold">{ctx.text}</p>
            </div>
          )}
          <ul className="mt-2 divide-y divide-line">
            {row("MVRV (preço ÷ custo médio)", v.mvrv, (x) => fmtNum(x, 2), "≥ 2,5 = euforia histórica — topo 2025: 2,29")}
            {row("MVRV Z-Score", v.mvrvZ, (x) => fmtNum(x, 2))}
            {row("NUPL (lucro não realizado)", v.nupl, (x) => fmtNum(x, 2), "≥ 0,7 = euforia histórica")}
            {row("SOPR (gasto com lucro?)", v.sopr, (x) => fmtNum(x, 2), "< 1 = gastos no prejuízo")}
            {row("Realized Price (custo médio on-chain)", v.realizedPriceUsd, (x) => fmtUsd(x, 0), "preço < RP = mercado no prejuízo agregado")}
            {row("Hashrate da rede", v.hashrateEhs, (x) => `${fmtNum(x, 0)} EH/s`, "segurança da rede — não é sinal de preço")}
            {row("Dificuldade de mineração", v.difficulty, (x) => `${fmtNum(x / 1e12, 2)} T`)}
          </ul>
        </>
      )}
      <p className="mt-2 text-[10px] text-muted">{ONCHAIN_DECISION_NOTE}</p>
      <p className="mt-1 text-[10px] text-muted">{ONCHAIN_ATTRIBUTION}</p>
      <p className="mt-1 text-[10px] text-muted">
        BGeometrics tem ~7 dias de atraso e limite de 15 req/dia: atualiza no máximo 1×/dia, sempre via cache local; falha = último
        valor salvo (marcado &ldquo;cache&rdquo;).
      </p>
    </Card>
  );
}

function Planning() {
  const { data, update } = useApp();
  const s = data.settings;
  const m = useMarket();
  const reserve = summarizeReserve(data.reserve, 0).balance;
  const opp = m.analysis.evaluation?.strat.opp ?? null;
  const adapt = s.dynamicDca && opp ? adaptiveMonthly(opp.level, s.monthlyAmount, reserve) : null;
  const dd = dynamicDcaSuggestion(s.dynamicDca && !adapt ? (m.analysis.fng ?? null) : null, s.monthlyAmount, reserve);
  const effAmount = adapt ? adapt.buy : s.dynamicDca ? dd.suggestedTotal : s.monthlyAmount;
  const sp = splitMonthly(effAmount, s.immediatePct);
  const set = (p: Partial<typeof s>) => update("settings", { ...s, ...p });
  const numField = (label: string, v: number, on: (n: number) => void, hint?: string) => (
    <Field label={label} hint={hint} inputMode="decimal" value={String(v)} onChange={(e) => { const n = parseNum(e.target.value); on(Number.isFinite(n) && n >= 0 ? n : 0); }} />
  );
  return (
    <Card delay={60}>
      <Title>Planejamento mensal</Title>
      <div className="grid grid-cols-2 gap-3">
        {numField("Aporte mensal (R$)", s.monthlyAmount, (n) => set({ monthlyAmount: n }))}
        {numField("Dia do aporte", s.contributionDay, (n) => set({ contributionDay: Math.min(28, Math.max(1, Math.round(n || 1))) }), "1 a 28")}
      </div>
      <div className="mt-3">
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>Compra imediata: {s.immediatePct}%</span>
          <span>Reserva: {100 - s.immediatePct}%</span>
        </div>
        <input type="range" min={0} max={100} step={5} value={s.immediatePct} onChange={(e) => set({ immediatePct: Number(e.target.value) })} className="w-full accent-[#fcd535]" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Stat label="Compra programada" value={fmtBrl(sp.immediate)} />
        <Stat label="Reserva de oportunidade" value={fmtBrl(sp.reserve)} />
      </div>
      {s.dynamicDca && adapt && opp ? (
        <div className="mt-3 rounded-2xl border border-line bg-card2 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted">Aporte adaptativo · nível de oportunidade</span>
            <Badge tone={opp.mult > 1 ? "green" : opp.mult < 1 ? "orange" : "gray"}>{opp.mult.toFixed(2)}× {opp.label}</Badge>
          </div>
          <p className="mt-1.5 text-sm font-bold">{adapt.buy > 0 ? `Sugerido: ${fmtBrl(adapt.buy)}` : "Sem valor sugerido"}{adapt.fromReserve > 0 ? ` (inclui ${fmtBrl(adapt.fromReserve)} da reserva)` : ""}{adapt.toReserve > 0 ? ` · ${fmtBrl(adapt.toReserve)} para a reserva` : ""}</p>
          <p className="mt-1 text-[10px] text-muted">
            Modo P5 (EXP-10): multiplicador por nível de oportunidade — 2,0× em EXCEPCIONAL, 1,5× FORTE, 1,25× BOA, 1,0× NORMAL,
            0,6-0,8× em AGUARDAR/ALERTA (autofinanciado pela reserva). Mais BTC que ACUMULA-1 em todas as janelas do backtest;
            drawdown 2,2 p.p. mais profundo. O aporte-base NUNCA é cancelado (regra A).
          </p>
        </div>
      ) : s.dynamicDca && (
        <div className="mt-3 rounded-2xl border border-line bg-card2 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted">Aporte dinâmico · F&amp;G</span>
            <Badge tone={dd.mult > 1 ? "green" : dd.mult < 1 ? "orange" : "gray"}>{dd.mult.toFixed(2)}× {dd.label}</Badge>
          </div>
          <p className="mt-1.5 text-sm font-bold">{dd.suggestedTotal > 0 ? `Sugerido: ${fmtBrl(dd.suggestedTotal)}` : "Sem valor sugerido"}</p>
          <p className="mt-0.5 text-[11px] text-muted">{dd.note}</p>
          <p className="mt-1 text-[10px] text-muted">
            Escala: 1,5× no medo extremo → 0,5× na ganância extrema. Backtest 2018-2026: NENHUMA escala dinâmica superou o DCA fixo
            (ganância antecede +9,6% em 180d; medo profundo, −17,7% — a regra troca dias bons por dias ruins). Função: disciplina anti-FOMO.
            Comprar no medo de forma LUCRATIVA exige capitulação de RSI — o app avisa quando ela ocorre (janela de acumulação).
          </p>
        </div>
      )}
      <p className="mt-2 text-[11px] text-muted">Próximo aporte previsto: {nextDate(s.contributionDay)}</p>
      <p className="mt-1 text-[11px] text-muted">
        <b>Regra A da auditoria:</b> o aporte-base NUNCA é cancelado por sinais de mercado — nem por venda, nem por queda.
        Aporte recorrente ≠ aporte extra: extras saem da RESERVA, em tranches da escada (nunca de uma vez).
      </p>
    </Card>
  );
}

function LumpSumCard() {
  const { data } = useApp();
  const m = useMarket();
  const ev = m.analysis.evaluation;
  const [amount, setAmount] = useState("");
  const n = parseNum(amount);
  const regime = ev ? (ev.regime.regime === "BULL" ? "BULL" : ev.regime.regime === "BEAR" ? "BEAR" : "TRANS") : "TRANS";
  const plan = lumpPlan(Number.isFinite(n) ? n : 0, regime, ev ? ev.strat.ddAth : null);
  return (
    <Card delay={40}>
      <Title right={<Badge tone="gray">estudo §12 · 167 janelas</Badge>}>Capital extra disponível hoje?</Title>
      <p className="text-xs text-muted">
        Para dinheiro que sobrou (fora da renda mensal), o estudo comparou investir de uma vez vs parcelar (2011-2024, horizonte 24 meses).
      </p>
      <div className="mt-2">
        <Field label="Valor disponível (R$)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      {plan.amount > 0 ? (
        <div className="mt-2 rounded-2xl bg-card2 p-3">
          <p className="text-sm font-bold">{plan.mode === "lump" ? "Sugestão: investir de uma vez" : `Sugestão: dividir em ${plan.parcels} parcelas mensais de ${fmtBrl(plan.amount / plan.parcels)}`}</p>
          <p className="mt-1 text-xs text-muted">{plan.reason}</p>
          <p className="mt-1 text-[10px] text-muted">Alternativa conservadora: 50% agora + 50% em 30 dias. Nunca use crédito nem dinheiro de emergência.</p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">Informe um valor para receber a sugestão baseada no regime atual.</p>
      )}
    </Card>
  );
}

function Reserve() {
  const { data, update } = useApp();
  const m = useMarket();
  const [kind, setKind] = useState<"deposit" | "withdraw" | null>(null);
  const pos = useMemo(() => computePosition(data.transactions), [data.transactions]);
  const sum = summarizeReserve(data.reserve, pos.costBasis);
  const sorted = [...data.reserve].sort((a, b) => (a.date < b.date ? 1 : -1));
  return (
    <Card delay={100}>
      <Title>Reserva de oportunidade</Title>
      <div className="text-3xl font-black">{fmtBrl(sum.balance)}</div>
      <p className="text-[11px] text-muted">Dinheiro separado para comprar em oportunidades. Não é patrimônio já investido em Bitcoin.</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="% do capital" value={fmtPct(sum.pctOfStrategyCapital, 1, false)} />
        <Stat label="Já utilizado" value={fmtBrl(sum.used, 0)} />
        <Stat label="Aportado" value={fmtBrl(sum.deposited, 0)} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Btn onClick={() => setKind("deposit")}>Aportar na reserva</Btn>
        <Btn variant="soft" onClick={() => setKind("withdraw")}>Usar em compra</Btn>
      </div>
      <div className="mt-3">
        {sorted.length === 0 ? (
          <Empty>Sem movimentações na reserva.</Empty>
        ) : (
          <ul className="divide-y divide-line text-sm">
            {sorted.slice(0, 8).map((e) => (
              <li key={e.id} className="flex items-center justify-between py-2">
                <span>
                  <Badge tone={e.kind === "deposit" ? "green" : "orange"}>{e.kind === "deposit" ? "APORTE" : "USO"}</Badge>
                  <span className="ml-2 text-xs text-muted">{fmtDate(e.date)}{e.note ? ` · ${e.note}` : ""}</span>
                </span>
                <span className="flex items-center gap-2 font-bold">
                  {e.kind === "deposit" ? "+" : "−"}{fmtBrl(e.brl)}
                  <button aria-label="Remover" onClick={() => { const next = data.reserve.filter((x) => x.id !== e.id); if (!validateReserve(next)) update("reserve", next); }} className="text-muted"><Trash2 size={13} /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {kind && <ReserveSheet kind={kind} balance={sum.balance} onClose={() => setKind(null)} label={marketIntelligence(m.analysis).label} />}
    </Card>
  );
}

function ReserveSheet({ kind, balance, onClose, label }: { kind: "deposit" | "withdraw"; balance: number; onClose: () => void; label: string }) {
  const { data, update } = useApp();
  const [date, setDate] = useState(todayIso());
  const [v, setV] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const save = () => {
    const brl = parseNum(v);
    if (!(brl > 0)) return setErr("Informe um valor positivo.");
    const entry: ReserveEntry = { id: uid(), kind, date, brl, note: note || undefined };
    const next = [...data.reserve, entry];
    const e = validateReserve(next);
    if (e) return setErr(e);
    update("reserve", next);
    const j: JournalEntry = { id: uid(), kind: kind === "deposit" ? "deposit" : "reserve_use", date, reason: note || (kind === "deposit" ? "Aporte na reserva de oportunidade" : "Uso da reserva em compra de BTC"), note: fmtBrl(brl), marketLabel: label };
    update("journal", (x) => [j, ...x]);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title={kind === "deposit" ? "Aportar na reserva" : "Usar reserva em compra"}>
      <div className="space-y-3">
        <Field label="Data" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Field label="Valor (R$)" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} hint={kind === "withdraw" ? `Saldo disponível: ${fmtBrl(balance)}. Registre a compra na Carteira.` : undefined} />
        <Field label="Motivo / observação" value={note} onChange={(e) => setNote(e.target.value)} />
        {err && <p className="text-xs text-down">{err}</p>}
        <Btn className="w-full" onClick={save}>Salvar</Btn>
      </div>
    </Sheet>
  );
}

function Simulator() {
  const { data } = useApp();
  const m = useMarket();
  const pos = useMemo(() => computePosition(data.transactions), [data.transactions]);
  const val = m.ticker?.brl != null ? valuate(pos, m.ticker.brl).value : 0;
  const [f, setF] = useState({ btc: "", wallet: "", custo: "", monthly: String(data.settings.monthlyAmount), avg: "", future: "180000", months: "24", fx: "" });
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (filled || !m.ticker) return;
    setF((p) => ({ ...p, btc: String(pos.qty || 0), wallet: String(Math.round(val)), custo: String(Math.round(pos.costBasis || 0)), avg: String(Math.round(m.ticker!.usdt)), fx: m.usdBrl ? m.usdBrl.toFixed(2) : "" }));
    setFilled(true);
  }, [m.ticker, m.usdBrl, pos.qty, val, filled]);
  const n = (k: keyof typeof f) => parseNum(f[k]);
  const base = { btcNow: n("btc") || 0, walletValueBrl: n("wallet") || 0, monthlyBrl: n("monthly"), futurePriceUsd: n("future"), months: n("months"), usdBrl: n("fx") };
  const mults = [0.7, 1, 1.3];
  const res = mults.map((x) => ({ x, r: simulate({ ...base, avgBuyPriceUsd: n("avg") * x }) }));
  const main = res[1].r;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card delay={140}>
      <Title right={<Badge tone="orange">SIMULAÇÃO</Badge>}>Simulador de aportes</Title>
      <div className="grid grid-cols-2 gap-3">
        <Field label="BTC atual" inputMode="decimal" value={f.btc} onChange={set("btc")} />
        <Field label="Carteira atual (R$)" inputMode="decimal" value={f.wallet} onChange={set("wallet")} />
        <Field label="Custo da carteira atual (R$)" inputMode="decimal" value={f.custo} onChange={set("custo")} />
        <Field label="Aporte mensal (R$)" inputMode="decimal" value={f.monthly} onChange={set("monthly")} />
        <Field label="Prazo (meses)" inputMode="numeric" value={f.months} onChange={set("months")} />
        <Field label="Preço médio dos aportes (US$)" inputMode="decimal" value={f.avg} onChange={set("avg")} />
        <Field label="Preço futuro hipotético (US$)" inputMode="decimal" value={f.future} onChange={set("future")} />
      </div>
      <div className="mt-3">
        <Field label="Câmbio USD/BRL" inputMode="decimal" value={f.fx} onChange={set("fx")} hint={m.usdBrl ? "Preenchido com a taxa implícita BTCBRL/BTCUSDT da Binance." : "Sem cotação disponível — informe o câmbio manualmente."} />
      </div>
      {main ? (
        <>
          {(() => {
            const resAtual = base.walletValueBrl - n("custo");
            const resConsolidado = resAtual + main.profitBrl;
            return (
              <>
                <div className="mt-4 text-[11px] font-bold uppercase tracking-wider text-muted">1 · Carteira atual (hoje)</div>
                <div className="mt-1 grid grid-cols-2 gap-3">
                  <Stat label="Valor atual da carteira" value={fmtBrl(base.walletValueBrl, 0)} />
                  <Stat label="Custo da posição" value={fmtBrl(n("custo"), 0)} />
                  <Stat label="Resultado atual (não realizado)" value={fmtBrl(resAtual, 0)} valueClass={resAtual >= 0 ? "text-up" : "text-down"} />
                </div>
                <div className="mt-3 text-[11px] font-bold uppercase tracking-wider text-muted">2 · Capital novo — aportes futuros ({base.months} meses)</div>
                <div className="mt-1 grid grid-cols-2 gap-3">
                  <Stat label="Total investido (aportes)" value={fmtBrl(main.investedContributions, 0)} />
                  <Stat label="BTC comprado com aportes" value={fmtBtc(main.btcFromContributions)} />
                  <Stat label="Resultado dos aportes" value={fmtBrl(main.profitBrl, 0)} valueClass={main.profitBrl >= 0 ? "text-up" : "text-down"} sub={fmtPct(main.returnPct)} />
                </div>
                <div className="mt-3 text-[11px] font-bold uppercase tracking-wider text-muted">3 · Consolidado (projeção)</div>
                <div className="mt-1 grid grid-cols-2 gap-3">
                  <Stat label="BTC total projetado" value={fmtBtc(main.btcTotal)} sub={`atual ${fmtBtc(base.btcNow)} + ${fmtBtc(main.btcFromContributions)} dos aportes`} />
                  <Stat label="Valor futuro estimado" value={fmtBrl(main.futureWalletValueBrl, 0)} sub={fmtUsd(main.futureWalletValueBrl / base.usdBrl, 0)} />
                  <Stat label="Resultado consolidado" value={fmtBrl(resConsolidado, 0)} valueClass={resConsolidado >= 0 ? "text-up" : "text-down"} sub="carteira atual + aportes futuros" />
                </div>
              </>
            );
          })()}
          <div className="mt-4 text-[11px] font-bold uppercase tracking-wider text-muted">Cenários de preço médio de compra</div>
          <table className="mt-1 w-full text-xs">
            <thead className="text-muted"><tr><th className="py-1 text-left">Preço médio</th><th className="text-right">BTC dos aportes</th><th className="text-right">Rentab.</th></tr></thead>
            <tbody>
              {res.map(({ x, r }) => r && (
                <tr key={x} className="border-t border-line">
                  <td className="py-1.5">{fmtUsd(n("avg") * x, 0)} <span className="text-muted">({x === 1 ? "base" : x < 1 ? "−30%" : "+30%"})</span></td>
                  <td className="text-right">{fmtNum(r.btcFromContributions, 6)}</td>
                  <td className={`text-right font-bold ${r.returnPct >= 0 ? "text-up" : "text-down"}`}>{fmtPct(r.returnPct, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className="mt-3 text-xs text-muted">Preencha preço médio, câmbio e prazo para simular.</p>
      )}
      <p className="mt-3 text-[11px] text-muted">
          Premissas: preço futuro hipotético US$ {fmtNum(base.futurePriceUsd, 0)} · câmbio R$ {fmtNum(base.usdBrl, 2)} · aportes mensais de {fmtBrl(base.monthlyBrl, 0)} por {base.months} meses a partir do próximo mês ·
          a projeção NÃO inclui taxas · cenários ±30% no preço médio de compra abaixo. Simulação com dados informados por você — não é previsão nem promessa de resultado; o resultado consolidado soma a posição ATUAL com os aportes FUTUROS, separados acima.
        </p>
    </Card>
  );
}

function Goals() {
  const { data, update } = useApp();
  const m = useMarket();
  const [open, setOpen] = useState(false);
  const pos = useMemo(() => computePosition(data.transactions), [data.transactions]);
  const val = m.ticker?.brl != null ? valuate(pos, m.ticker.brl).value : 0;
  return (
    <Card delay={180}>
      <Title right={<button onClick={() => setOpen(true)} className="flex items-center gap-1 text-xs font-bold text-gold"><Plus size={14} />Nova meta</button>}>Metas patrimoniais</Title>
      {data.goals.length === 0 ? (
        <Empty>Crie metas como R$ 10.000, R$ 100.000 ou 0,1 BTC.</Empty>
      ) : (
        <div className="space-y-4">
          {data.goals.map((g) => {
            const p = goalProgress(g, pos.qty, val, m.usdBrl);
            return (
              <div key={g.id}>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-sm font-bold">{g.title}</span>
                  <button aria-label="Remover meta" onClick={() => update("goals", data.goals.filter((x) => x.id !== g.id))} className="text-muted"><Trash2 size={14} /></button>
                </div>
                <Progress pct={p.pct} />
                <div className="mt-1 flex justify-between text-[11px] text-muted">
                  <span>{p.pct.toFixed(1)}% — {p.unit === "BRL" ? fmtBrl(p.current, 0) : fmtBtc(p.current)}</span>
                  <span>Faltam {p.unit === "BRL" ? fmtBrl(p.remaining, 0) : fmtBtc(p.remaining)}</span>
                </div>
                {p.btcNeeded != null && g.hypotheticalPriceUsd && (
                  <p className="mt-1 text-[11px] text-muted">
                    A {fmtUsd(g.hypotheticalPriceUsd, 0)} por BTC (hipotético): {p.unit === "BRL" ? `meta exige ${fmtBtc(p.btcNeeded)}; ` : ""}sua carteira valeria {fmtBrl(p.projectedValueBrl, 0)} — {p.reachedAtHypothetical ? "meta atingida nesse cenário" : "meta ainda não atingida nesse cenário"}.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {open && <GoalSheet onClose={() => setOpen(false)} />}
    </Card>
  );
}

function GoalSheet({ onClose }: { onClose: () => void }) {
  const { data, update } = useApp();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"brl" | "btc">("brl");
  const [target, setTarget] = useState("");
  const [hyp, setHyp] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const save = () => {
    const t = parseNum(target);
    if (!(t > 0)) return setErr("Informe uma meta positiva.");
    const h = hyp ? parseNum(hyp) : undefined;
    const g: Goal = { id: uid(), title: title.trim() || (kind === "brl" ? fmtBrl(t, 0) : fmtBtc(t)), kind, target: t, hypotheticalPriceUsd: h && h > 0 ? h : undefined };
    update("goals", [...data.goals, g]);
    onClose();
  };
  return (
    <Sheet open onClose={onClose} title="Nova meta">
      <div className="space-y-3">
        <Field label="Nome (opcional)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Select label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as "brl" | "btc")}>
          <option value="brl">Valor em reais (R$)</option>
          <option value="btc">Quantidade de BTC</option>
        </Select>
        <Field label={kind === "brl" ? "Meta (R$)" : "Meta (BTC)"} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        <Field label="Preço futuro hipotético do BTC (US$) — opcional" inputMode="decimal" value={hyp} onChange={(e) => setHyp(e.target.value)} />
        {err && <p className="text-xs text-down">{err}</p>}
        <Btn className="w-full" onClick={save}>Criar meta</Btn>
      </div>
    </Sheet>
  );
}

