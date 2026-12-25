"use client";

import { Bell, BellOff, Check, ClipboardCheck, Copy, Pencil, RotateCcw, Target } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Disclaimer } from "@/components/Shell";
import { Badge, Btn, Card, Empty, Field, Progress, Segmented, Sheet, Stat, Title, Toggle, pnlColor } from "@/components/ui";
import { useMarket } from "@/context/market";
import {
  CFG,
  REASON_LABEL,
  SHADOW_KEY,
  assess,
  buildManualPlan,
  computeView,
  cyclePnl,
  distToBreakerPct,
  filledCount,
  fmtPx,
  fmtQty,
  newShadowState,
  nextDirective,
  auditState,
  editLayerPrice,
  placeDossier,
  planAlerts,
  planToText,
  sanitizeShadow,
  stepShadow,
  type ManualPlan,
  type ShadowState,
  type Side,
} from "@/lib/colheita";
import { fmtPct, fmtTime, fmtUsd } from "@/lib/format";
import { deliver, requestPermission } from "@/lib/notifications";
import { kvGet, kvSet } from "@/lib/storage";

const NOTIF_KEY = "colheita:notif:v1";
const SOUND_KEY = "colheita:som";
const CHECKLIST_KEY = "colheita:checklist:v1";

function beep() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.frequency.value = 880;
    g.gain.value = 0.05;
    o.connect(g);
    g.connect(ac.destination);
    o.start();
    o.stop(ac.currentTime + 0.14);
    setTimeout(() => void ac.close(), 400);
  } catch {
    /* som é acessório */
  }
}

const evTone = (kind: string) =>
  kind === "TRIGGER" ? "text-btc" : kind === "HARVEST" ? "text-up" : kind === "BREAKER" || kind === "TIME_STOP" ? "text-down" : "text-muted";

function RsiGauge({ rsi }: { rsi: number | null }) {
  if (rsi == null) return <div className="h-3 bg-card2" />;
  return (
    <div aria-label={`RSI 14 em ${rsi.toFixed(1)}`}>
      <div className="relative mt-3 h-3 w-full">
        <div className="flex h-full gap-[2px]">
          {Array.from({ length: 20 }).map((_, i) => (
            <span key={i} className={`h-full flex-1 ${i <= 2 ? "bg-up" : i >= 17 ? "bg-btc" : "bg-card2"}`} />
          ))}
        </div>
        <span className="absolute top-[-4px] h-5 w-[2px] bg-fg" style={{ left: `calc(${Math.min(100, Math.max(0, rsi))}% - 1px)` }} aria-hidden />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9px] text-muted">
        <span>≤{CFG.rsiLong} LONG</span>
        <span>RSI 14 · 1h fechado</span>
        <span>≥{CFG.rsiShort} SHORT</span>
      </div>
    </div>
  );
}

function PlanSteps({
  plan,
  checklist,
  done,
  onToggle,
}: {
  plan: ManualPlan;
  checklist: boolean;
  done: Record<number, boolean>;
  onToggle: (i: number) => void;
}) {
  const baseTone = plan.side === "LONG" ? "text-up" : "text-btc";
  return (
    <div className="mt-2 space-y-1.5 font-mono text-[11px]">
      {plan.steps.map((s) => {
        const tone = s.kind === "DISJUNTOR" ? "text-down" : s.kind === "ALVO" ? "text-up" : baseTone;
        const checked = checklist && (s.idx === 1 || !!done[s.idx]);
        const off = s.offsetPct ? `${plan.side === "LONG" ? "−" : "+"}${s.offsetPct.toFixed(1)}%` : null;
        return (
          <div key={s.idx} className={`flex items-start gap-2 border-b border-line pb-1.5 ${checked ? "opacity-50" : ""}`}>
            {checklist ? (
              <button aria-label={`Marcar passo ${s.idx}`} onClick={() => onToggle(s.idx)} className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center border ${done[s.idx] ? "border-up bg-up/20" : "border-line"}`}>
                {checked && <Check size={11} className="text-up" />}
              </button>
            ) : (
              <span className={`w-5 shrink-0 font-bold ${tone}`}>{s.idx}</span>
            )}
            <div className="min-w-0 flex-1">
              <span className={`font-bold ${tone}`}>{s.kind}</span>{" "}
              {s.qtyBtc != null ? (
                <span className="tabular-nums">
                  <b>{s.action}</b> {fmtQty(s.qtyBtc)} BTC @ <b>{fmtPx(s.price ?? 0)}</b>
                  {off && <span className="text-muted"> ({off})</span>}
                  <span className="text-muted"> · margem {s.margin?.toFixed(0)}</span>
                </span>
              ) : (
                <span className="tabular-nums">
                  <b>{plan.side === "LONG" ? "VENDER TUDO" : "COMPRAR TUDO"}</b>
                  {s.price != null && (
                    <>
                      {" @ "}
                      <b>{fmtPx(s.price)}</b>
                    </>
                  )}
                  <span className="text-muted"> · {s.kind === "DISJUNTOR" ? "proteção" : "realização"}</span>
                </span>
              )}
              <span className="block text-[9px] leading-snug text-muted">{s.note}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function ColheitaPage() {
  const m = useMarket();
  const [st, setSt] = useState<ShadowState | null>(null);
  const stRef = useRef<ShadowState | null>(null);
  const sentRef = useRef<Record<string, number>>({});
  const [perm, setPerm] = useState<string>("default");
  const [sound, setSound] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [sideSel, setSideSel] = useState<Side>("LONG");
  const [confirmReset, setConfirmReset] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [check, setCheck] = useState<{ openedAt: number; done: Record<number, boolean> }>({ openedAt: 0, done: {} });
  const [copied, setCopied] = useState(false);
  const [sheetOrder, setSheetOrder] = useState<{ idx: number; price: number } | null>(null);
  const [orderPrice, setOrderPrice] = useState("");

  // carga do estado persistido (simulador-sombra + alertas)
  useEffect(() => {
    (async () => {
      const s = await kvGet<unknown>(SHADOW_KEY).catch(() => undefined);
      const loaded = sanitizeShadow(s);
      stRef.current = loaded;
      setSt(loaded);
      const n = await kvGet<Record<string, number>>(NOTIF_KEY).catch(() => undefined);
      if (n) sentRef.current = n;
      const c = await kvGet<{ openedAt: number; done: Record<number, boolean> }>(CHECKLIST_KEY).catch(() => undefined);
      if (c) setCheck(c);
      setSound(localStorage.getItem(SOUND_KEY) === "1");
      if (typeof Notification !== "undefined") setPerm(Notification.permission);
    })();
  }, []);

  const view = useMemo(() => computeView(m.candles.h1, m.ticker?.usdt ?? null), [m.candles.h1, m.ticker?.usdt]);

  // passo da simulação a cada atualização de mercado (sem loop: estado via ref)
  useEffect(() => {
    const cur = stRef.current;
    if (!cur || !view) return;
    const inp = {
      now: Date.now(),
      closed: view.closed,
      forming: view.forming,
      livePrice: view.price,
      rsiClosed: view.rsiClosed,
      bbuClosed: view.bbuClosed,
      bblClosed: view.bblClosed,
      ema20: view.ema20,
      ret24h: view.ret24h,
    };
    const { state, events } = stepShadow(cur, inp);
    if (state !== cur) {
      stRef.current = state;
      setSt(state);
      void kvSet(SHADOW_KEY, state).catch(() => undefined);
    }
    if (events.length) {
      const { alerts, sent } = planAlerts(events, sentRef.current, Date.now());
      sentRef.current = sent;
      void kvSet(NOTIF_KEY, sent).catch(() => undefined);
      if (sound) beep();
      for (const a of alerts) deliver({ ...a, kind: "technical" });
      const last = alerts[0]?.title ?? events[events.length - 1].msg;
      setFlash(last);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(null), 9000);
    }
  }, [view, sound]);

  const askPermission = useCallback(async () => {
    const ok = await requestPermission();
    setPerm(typeof Notification !== "undefined" ? Notification.permission : "default");
    if (!ok) setFlash("Permissão de notificações negada pelo navegador.");
  }, []);

  const reset = useCallback(() => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 3000);
      return;
    }
    const fresh = newShadowState();
    stRef.current = fresh;
    setSt(fresh);
    sentRef.current = {};
    void kvSet(SHADOW_KEY, fresh).catch(() => undefined);
    void kvSet(NOTIF_KEY, {}).catch(() => undefined);
    setConfirmReset(false);
    setFlash("Auditoria reiniciada.");
  }, [confirmReset]);

  const A = st && view ? assess(view, st) : null;
  const cyc = st?.cycle ?? null;
  const livePlan = cyc && view ? buildManualPlan(cyc.side, cyc.base, view.ema20) : null;
  const armPlan = !cyc && view ? buildManualPlan(sideSel, view.price, view.ema20) : null;
  const plan = livePlan ?? armPlan;
  const directive = cyc && view ? nextDirective(cyc, view.ema20, view.price, cyc.placed === true) : null;
  const residual = st && !st.cycle && st.history[0] && m.now - st.history[0].closedAt < 7_200_000 ? st.history[0] : null;

  const confirmPlaced = useCallback(() => {
    const cur = stRef.current;
    if (!cur?.cycle) return;
    const { state, event } = placeDossier(cur);
    stRef.current = state;
    setSt(state);
    void kvSet(SHADOW_KEY, state).catch(() => undefined);
    if (event) {
      setFlash("Auditoria ativada — o app acompanha cada execução das suas ordens.");
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(null), 9000);
    }
  }, []);

  const saveOrderPrice = useCallback(() => {
    const cur = stRef.current;
    const idx = sheetOrder?.idx;
    const v = parseFloat(orderPrice.replace(",", "."));
    if (!cur?.cycle || !idx || !Number.isFinite(v) || v <= 0) {
      setSheetOrder(null);
      return;
    }
    const { state, event } = editLayerPrice(cur, idx, v);
    stRef.current = state;
    setSt(state);
    void kvSet(SHADOW_KEY, state).catch(() => undefined);
    if (event) setFlash(event.msg);
    setSheetOrder(null);
    setOrderPrice("");
  }, [sheetOrder, orderPrice]);

  // checklist derivado do ciclo vigente (sem effect): novo ciclo → mapa vazio; passo 1 é automático
  const liveOa = cyc?.openedAt ?? 0;
  const doneMap = check.openedAt === liveOa ? check.done : {};
  const toggleStep = useCallback(
    (idx: number) => {
      const baseDone = check.openedAt === liveOa ? check.done : {};
      const next: { openedAt: number; done: Record<number, boolean> } = { openedAt: liveOa, done: { ...baseDone, [idx]: !baseDone[idx] } };
      setCheck(next);
      void kvSet(CHECKLIST_KEY, next).catch(() => undefined);
    },
    [check, liveOa],
  );

  const copy = useCallback(async (p: ManualPlan) => {
    const txt = planToText(p);
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      } catch {
        /* clipboard indisponível */
      }
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }, []);
  const livePnl = cyc && view ? cyclePnl(cyc, view.price) : null;
  const totals = st ? { pnl: st.bank - CFG.bankStart, ratio: st.breakers > 0 ? (st.harvests / st.breakers).toFixed(1) : st.harvests > 0 ? "∞" : "—" } : null;

  return (
    <>
      {flash && (
        <div className="fade-up mb-3 flex items-start gap-2 bg-btc/10 px-3 py-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-btc">
          <Target size={14} className="mt-0.5 shrink-0" />
          <span>{flash}</span>
        </div>
      )}

      {/* 1) STATUS — o que o bot faria agora */}
      <Card>
        <Title right={<Badge tone={m.status === "live" ? "green" : "yellow"}>{m.status === "live" ? "TEMPO REAL" : "DEMO/CACHE"}</Badge>}>Colheitadeira 1h · 5x</Title>
        {A ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <Badge tone={A.tone}>{A.headline}</Badge>
              {A.cascade && <Badge tone="yellow">CASCATA 24h</Badge>}
            </div>
            <p className="mt-2 font-mono text-[11px] leading-snug text-muted">{A.detail}</p>
            <RsiGauge rsi={view?.rsiClosed ?? null} />
            <div className="mt-3 grid grid-cols-3 gap-2">
              <Stat label="RSI fechado" value={view?.rsiClosed?.toFixed(1) ?? "—"} sub={`gatilho ≤${CFG.rsiLong} / ≥${CFG.rsiShort}`} />
              <Stat
                label="Feched. × banda"
                value={
                  view?.bblClosed && view.closed ? fmtPct((view.closed.close / view.bblClosed - 1) * 100, 2) : view?.bbuClosed && view.closed ? fmtPct((view.closed.close / view.bbuClosed - 1) * 100, 2) : "—"
                }
                sub="fora da banda = condição 2"
              />
              <Stat label="24h" value={fmtPct(view?.ret24h ?? null, 1)} sub={A.cascade ? "cascata: pausa" : "guarda ≤ 12%"} valueClass={pnlColor(view?.ret24h ?? null)} />
            </div>
          </>
        ) : (
          <Empty>Aquecendo indicadores (mín. 60 candles de 1h)…</Empty>
        )}
      </Card>

      {/* 2) CICLO SOMBRA — o que o simulador está fazendo */}
      <Card delay={60}>
        <Title
          right={
            <Badge tone={cyc ? (cyc.side === "LONG" ? "green" : "orange") : "gray"}>{cyc ? `${cyc.side} ${filledCount(cyc)}/4` : "SEM CICLO"}</Badge>
          }
        >
          Resultados (banca simulada)
        </Title>
        {st && cyc && view ? (
          <div className="space-y-2">
            <div className="flex gap-[3px]" aria-hidden>
              {cyc.layers.map((L) => (
                <span key={L.idx} className={`h-2.5 flex-1 ${L.filled ? (cyc.side === "LONG" ? "bg-up" : "bg-btc") : L.canceled ? "bg-down/40" : "bg-card2"}`} />
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Médio" value={fmtUsd(cyc.avgPrice, 1)} sub={`base ${fmtUsd(cyc.base, 1)}`} />
              <Stat label="PnL do ciclo" value={fmtUsd(livePnl, 2)} valueClass={pnlColor(livePnl)} sub={cyc.trailOn ? "TRAILING ATIVO" : `alvo EMA20 ${fmtUsd(view.ema20, 1)}`} />
              <Stat label="Disjuntor" value={fmtPct(distToBreakerPct(cyc, view.price), 1)} sub={fmtUsd(cyc.breaker, 1)} valueClass="text-down" />
            </div>
            <Progress pct={(filledCount(cyc) / 4) * 100} tone={cyc.side === "LONG" ? "bg-up" : "bg-btc"} />
          </div>
        ) : (
          <p className="font-mono text-[11px] leading-snug text-muted">
            Aguardando um extremo real de 1h (RSI ≤{CFG.rsiLong} com fechamento fora da banda 2,6σ — ou o espelho ≥{CFG.rsiShort}). Quando disparar, o pacote é auditado aqui camada por camada com dados reais.
          </p>
        )}
        {st && (
          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3">
            <Stat label="Banca simulada" value={fmtUsd(st.bank, 2)} sub={`${totals?.pnl != null ? (totals.pnl >= 0 ? "+" : "") + totals.pnl.toFixed(2) : "—"} USDT desde o início`} valueClass={pnlColor(totals?.pnl ?? null)} />
            <Stat label="Colheitas" value={st.harvests} sub={`disjuntores: ${st.breakers}`} />
            <Stat label="Razão C:D" value={totals?.ratio ?? "—"} sub="breakeven ≈ 4:1" valueClass={st.harvests / Math.max(1, st.breakers) >= 4 ? "text-up" : "text-down"} />
          </div>
        )}
        <div className="mt-3 space-y-1 border-t border-line pt-2">
          <Toggle
            checked={perm === "granted"}
            onChange={() => void askPermission()}
            label="Notificações do navegador"
            sub={perm === "granted" ? "Ativas enquanto esta aba estiver aberta" : "Pedir permissão ao navegador"}
          />
          <Toggle
            checked={sound}
            onChange={(v) => {
              setSound(v);
              localStorage.setItem(SOUND_KEY, v ? "1" : "0");
            }}
            label="Bipe sonoro em eventos"
          />
          <Btn variant={confirmReset ? "danger" : "ghost"} className="mt-1 w-full" onClick={reset}>
            {confirmReset ? "Tocar de novo para CONFIRMAR" : "Reiniciar simulador-sombra"}
          </Btn>
        </div>
      </Card>

      {/* 3) FAÇA ISSO — ordens programadas: onde deixar cada ordem + auditoria ao vivo */}
      <Card delay={120}>
        <Title right={<Badge tone={cyc ? (cyc.placed ? "orange" : "yellow") : "gray"}>{cyc ? (cyc.placed ? "AUDITORIA ON" : "POSIIONAR") : `${fmtUsd(CFG.cycleMargin, 0)} · ${CFG.lev}x`}</Badge>}>
          FAÇA ISSO — ordens programadas
        </Title>
        {view && plan ? (
          <>
            {directive && (
              <div className="mb-3 rounded-md border border-btc/40 bg-btc/10 px-3 py-2">
                <p className="font-mono text-[12px] font-bold uppercase tracking-[0.08em] text-btc">▶ {directive.headline}</p>
                <p className="mt-1 font-mono text-[11px] leading-snug text-fg">{directive.detail}</p>
              </div>
            )}
            {!cyc && (
              <Segmented
                value={sideSel}
                onChange={setSideSel}
                options={[
                  { v: "LONG" as Side, l: "LONG (capitulação)" },
                  { v: "SHORT" as Side, l: "SHORT (euforia)" },
                ]}
              />
            )}
            {cyc && cyc.placed ? (
              <>
                <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                  Ordens posicionadas às {fmtTime(cyc.placedAt ?? cyc.openedAt)} · auditoria com preço real · sente e aguarde:
                </p>
                <div className="mt-2 space-y-1.5 font-mono text-[11px]">
                  {cyc.layers.map((L) => {
                    const a = auditState(L);
                    const tone = a === "EXECUTADA" ? "green" : a === "CANCELADA" ? "red" : "gray";
                    return (
                      <div key={L.idx} className="flex items-center gap-2 border-b border-line pb-1.5">
                        <Badge tone={tone} className="shrink-0">{a}</Badge>
                        <span className="w-7 shrink-0 font-bold">C{L.idx}</span>
                        <span className="min-w-0 flex-1 tabular-nums">
                          {L.idx === 1 ? "LIMITE" : "LIMITE"} {plan.side === "LONG" ? "COMPRAR" : "VENDER"} {fmtQty(L.qty)} BTC @ <b>{fmtPx(L.price)}</b>
                          {L.edited && <span className="text-amber"> *</span>}
                          {L.filled && L.filledAt && <span className="text-muted"> · {fmtTime(L.filledAt)}</span>}
                        </span>
                        {!L.filled && !L.canceled && L.idx > 1 && (
                          <button
                            aria-label={`Ajustar preço real da C${L.idx}`}
                            onClick={() => {
                              setSheetOrder({ idx: L.idx, price: L.price });
                              setOrderPrice(L.price.toFixed(1));
                            }}
                            className="grid h-7 w-7 shrink-0 place-items-center border border-line active:bg-card2"
                          >
                            <Pencil size={12} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <div className="flex items-center gap-2 border-b border-line pb-1.5">
                    <Badge tone="gray" className="shrink-0">AUTO</Badge>
                    <span className="w-7 shrink-0 font-bold text-down">ST</span>
                    <span className="min-w-0 flex-1 tabular-nums text-down">
                      STOP-MARKET {plan.side === "LONG" ? "VENDER TUDO" : "COMPRAR TUDO"} @ <b>{fmtPx(cyc.breaker)}</b> · dispara sozinho ({fmtPct(distToBreakerPct(cyc, view.price), 1)} daqui)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 border-b border-line pb-1.5">
                    <Badge tone="gray" className="shrink-0">ALVO</Badge>
                    <span className="w-7 shrink-0 font-bold text-up">TP</span>
                    <span className="min-w-0 flex-1 tabular-nums text-up">
                      {cyc.trailOn && cyc.peak != null ? (
                        <>Trailing: fechar TUDO @ <b>{fmtPx(cyc.side === "LONG" ? cyc.peak * (1 - CFG.trailCb) : cyc.peak * (1 + CFG.trailCb))}</b> (recuo 0,8% do pico {fmtPx(cyc.peak)})</>
                      ) : (
                        <>Fechar TUDO no toque da EMA20 @ <b>{view.ema20 != null ? fmtPx(view.ema20) : "—"}</b> (agora {fmtPx(view.price)})</>
                      )}
                    </span>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 border-t border-line pt-2">
                  <Stat label="Médio atual" value={fmtUsd(cyc.avgPrice, 1)} sub={`${filledCount(cyc)}/4 camadas`} />
                  <Stat label="PnL flutuante" value={fmtUsd(livePnl, 2)} valueClass={pnlColor(livePnl)} sub={`${fmtQty(cyc.filledQty)} BTC`} />
                  <Stat label="Disjuntor" value={fmtPct(distToBreakerPct(cyc, view.price), 1)} sub="proteção server-side" valueClass="text-down" />
                </div>
                <p className="mt-2 font-mono text-[9px] leading-snug text-muted">
                  * preços que você ajustou. C1 é LIMITE na base — se o preço não voltar, o pacote não inicia (filtro a seu favor). O app avisa cada execução e diz quando fechar TUDO.
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.08em] text-muted">
                  {cyc
                    ? `Pacote armado @ ${fmtPx(plan.base)} — posicione estas ordens UMA VEZ na Binance Futures e confirme abaixo:`
                    : `Operação a posicionar QUANDO o alerta GATILHO ${sideSel} disparar (base estimada pelo preço atual):`}
                </p>
                <PlanSteps plan={plan} checklist={!!cyc} done={doneMap} onToggle={toggleStep} />
                {cyc && (
                  <div className="mt-3 rounded-md border border-line bg-card2 px-3 py-2 font-mono text-[10px] leading-snug text-muted">
                    Modo ordens programadas: posicione também a C1 como <b className="text-fg">LIMITE @ {fmtPx(cyc.base)}</b> (em vez de mercado) — assim tudo descansa na corretora e você não precisa estar presente. Se o preço não voltar à base, o pacote não inicia: é um filtro a seu favor.
                  </div>
                )}
                <div className="mt-2 grid grid-cols-3 gap-2 border-t border-line pt-2">
                  <Stat label="Médio se encher" value={fmtUsd(plan.avgIfFilled, 1)} sub={fmtPct((plan.avgIfFilled / plan.base - 1) * 100, 2)} />
                  <Stat label="Disjuntor" value={fmtUsd(plan.breaker, 1)} sub="STOP-MARKET automático" valueClass="text-down" />
                  <Stat label="Nocional máx." value={fmtUsd(plan.maxNotional, 0)} sub={`${plan.totalMargin.toFixed(0)} USDT de margem`} />
                </div>
                <Btn variant="soft" className="mt-3 w-full" onClick={() => void copy(plan)}>
                  <span className="inline-flex items-center gap-2">
                    {copied ? <ClipboardCheck size={14} /> : <Copy size={14} />}
                    {copied ? "Plano copiado" : "Copiar plano"}
                  </span>
                </Btn>
                {cyc && (
                  <Btn variant="primary" className="mt-2 w-full" onClick={confirmPlaced}>
                    <span className="inline-flex items-center gap-2">
                      <Check size={14} /> Ordens posicionadas ✓ — ativar auditoria
                    </span>
                  </Btn>
                )}
                <p className="mt-2 font-mono text-[9px] leading-snug text-muted">
                  Calculado com preço {fmtPx(view.price)} às {fmtTime(m.lastUpdate ?? m.now)} · reavalie se o preço andar &gt;0,5%.
                </p>
              </>
            )}
          </>
        ) : (
          <Empty>Sem preço para montar a operação.</Empty>
        )}
        {residual && (
          <div className="mt-3 rounded-md border border-amber/40 bg-amber/10 px-3 py-2 font-mono text-[10px] leading-snug text-amber">
            Ciclo encerrado ({REASON_LABEL[residual.reason] ?? residual.reason.toLowerCase()}) — se ainda há posição residual nas suas ordens, feche TUDO a mercado (reduceOnly) agora e confira o histórico acima.
          </div>
        )}
      </Card>

      {/* 4) HISTÓRICO */}
      <Card delay={180}>
        <Title>Histórico de ciclos sombra</Title>
        {st && st.history.length > 0 ? (
          <div className="space-y-1.5 font-mono text-[11px]">
            {st.history.slice(0, 15).map((h, i) => (
              <div key={`${h.closedAt}-${i}`} className="flex items-baseline justify-between gap-2 border-b border-line pb-1.5">
                <span className="text-muted">{fmtTime(h.closedAt)}</span>
                <span className={h.side === "LONG" ? "text-up" : "text-btc"}>{h.side}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{REASON_LABEL[h.reason] ?? h.reason.toLowerCase()} · {h.layersFilled}/4</span>
                <span className={pnlColor(h.pnl)}>{(h.pnl >= 0 ? "+" : "") + h.pnl.toFixed(2)}</span>
              </div>
            ))}
          </div>
        ) : (
          <Empty>Nenhum ciclo encerrado ainda. Extremos de 1h são raros por definição — paciência é parte do desenho.</Empty>
        )}
      </Card>

      {/* 5) FEED DE EVENTOS */}
      <Card delay={240}>
        <Title>Feed de eventos</Title>
        {st && st.log.length > 0 ? (
          <div className="max-h-64 space-y-1 overflow-y-auto font-mono text-[10px] leading-snug">
            {st.log
              .slice(-40)
              .reverse()
              .map((e, i) => (
                <div key={`${e.t}-${i}`} className="flex gap-2">
                  <span className="shrink-0 text-muted">{fmtTime(e.t)}</span>
                  <span className={`shrink-0 font-bold ${evTone(e.kind)}`}>{e.kind}</span>
                  <span className="min-w-0 flex-1 text-muted">{e.msg}</span>
                </div>
              ))}
          </div>
        ) : (
          <Empty>Sem eventos ainda.</Empty>
        )}
      </Card>

      {/* 6) COMO FUNCIONA — modelo auditor */}
      <Card delay={300}>
        <Title>Como funciona (modelo auditor)</Title>
        <ol className="space-y-1.5 font-mono text-[10px] leading-snug text-muted">
          <li><b className="text-fg">1.</b> O app arma o pacote no gatilho (RSI {CFG.rsiLong}/{CFG.rsiShort} + fechamento fora da banda {CFG.bbMult}σ no 1h fechado).</li>
          <li><b className="text-fg">2.</b> Você posiciona as ordens <b className="text-fg">UMA VEZ</b> na Binance Futures: C1–C4 limites + STOP-MARKET (o cartão FAÇA ISSO traz preço e quantidade exatos).</li>
          <li><b className="text-fg">3.</b> Toque em &quot;Ordens posicionadas ✓&quot; — a auditoria passa a usar preço real (ajustável por ordem).</li>
          <li><b className="text-fg">4.</b> O app avisa cada execução, mantém o médio e o PnL ao vivo e monitora o disjuntor ({CFG.stopPct * 100}%) e o time stop ({CFG.timeStopH}h).</li>
          <li><b className="text-fg">5.</b> Quando chegar a hora, você recebe &quot;FECHAR TUDO&quot;: alvo EMA20(1h) com ganho ≥ custos ou trailing de 0,8% se o preço passar da média.</li>
        </ol>
        <ul className="mt-2 space-y-1 border-t border-line pt-2 font-mono text-[10px] leading-snug text-muted">
          <li>• Diferenças aceitáveis: RSI/BB do app usam convenção TradingView (stdev populacional); auditoria sem funding/slippage e limitada à resolução do refresh do app (≥15s).</li>
          <li>• Termômetro da tese: razão <b className="text-fg">Colheitas:Disjuntores &gt; 4:1</b> (mostrada acima).</li>
          <li>• Automação opcional (um dia): <code className="text-btc">bot/colheitadeira.py</code> executa a mesma spec sozinho na testnet.</li>
          <li>• Especificação completa e arbitragens: docs/COLHEITADEIRA.md no repositório.</li>
        </ul>
        {perm !== "granted" && (
          <Btn variant="primary" className="mt-3 w-full" onClick={() => void askPermission()}>
            <span className="inline-flex items-center gap-2">
              <Bell size={14} /> Ativar notificações de execução
            </span>
          </Btn>
        )}
        {perm === "granted" && (
          <p className="mt-3 flex items-center gap-2 font-mono text-[10px] text-up">
            <Bell size={12} /> Notificações ativas — você será avisado de cada execução, colheita e disjuntor enquanto a aba estiver aberta.
          </p>
        )}
      </Card>

      <Sheet open={!!sheetOrder} onClose={() => setSheetOrder(null)} title={`Ajustar preço real (C${sheetOrder?.idx ?? ""})`}>
        <Field
          label="Preço da ordem limite (USDT)"
          hint="Sua margem é mantida; a quantidade é recalculada no stepSize 0,001 da Binance."
          inputMode="decimal"
          value={orderPrice}
          onChange={(e) => setOrderPrice(e.target.value)}
        />
        <Btn variant="primary" className="mt-3 w-full" onClick={saveOrderPrice}>
          Salvar — auditoria passa a usar este preço
        </Btn>
      </Sheet>

      <Disclaimer />
    </>
  );
}
