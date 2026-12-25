"use client";

import { Bell, BellOff, RotateCcw, Target } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Disclaimer } from "@/components/Shell";
import { Badge, Btn, Card, Empty, Progress, Segmented, Stat, Title, Toggle, pnlColor } from "@/components/ui";
import { useMarket } from "@/context/market";
import {
  CFG,
  REASON_LABEL,
  SHADOW_KEY,
  assess,
  breakerPrice,
  buildLadder,
  computeView,
  cyclePnl,
  distToBreakerPct,
  filledCount,
  newShadowState,
  planAlerts,
  sanitizeShadow,
  stepShadow,
  weightedAvg,
  type ShadowState,
  type Side,
} from "@/lib/colheita";
import { fmtPct, fmtTime, fmtUsd } from "@/lib/format";
import { deliver, requestPermission } from "@/lib/notifications";
import { kvGet, kvSet } from "@/lib/storage";

const NOTIF_KEY = "colheita:notif:v1";
const SOUND_KEY = "colheita:som";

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

  // carga do estado persistido (simulador-sombra + alertas)
  useEffect(() => {
    (async () => {
      const s = await kvGet<unknown>(SHADOW_KEY).catch(() => undefined);
      const loaded = sanitizeShadow(s);
      stRef.current = loaded;
      setSt(loaded);
      const n = await kvGet<Record<string, number>>(NOTIF_KEY).catch(() => undefined);
      if (n) sentRef.current = n;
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
    setFlash("Simulador-sombra reiniciado.");
  }, [confirmReset]);

  const A = st && view ? assess(view, st) : null;
  const cyc = st?.cycle ?? null;
  const previewRows = useMemo(() => (view ? buildLadder(view.price, sideSel) : []), [view, sideSel]);
  const previewAvg = previewRows.length ? weightedAvg(previewRows) : NaN;
  const previewBrk = view ? breakerPrice(view.price, sideSel) : NaN;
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
          Simulador-sombra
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
            Aguardando um extremo real de 1h (RSI ≤{CFG.rsiLong} com fechamento fora da banda 2,6σ — ou o espelho ≥{CFG.rsiShort}). Quando disparar, o ciclo é simulado aqui camada por camada com dados reais.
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

      {/* 3) PLANO DO PRÓXIMO CICLO — escada projetada do preço atual */}
      <Card delay={120}>
        <Title right={<Badge tone="gray">{fmtUsd(CFG.cycleMargin, 0)} · {CFG.lev}x</Badge>}>Plano do próximo ciclo</Title>
        <Segmented
          value={sideSel}
          onChange={setSideSel}
          options={[
            { v: "LONG" as Side, l: "LONG (capitulação)" },
            { v: "SHORT" as Side, l: "SHORT (euforia)" },
          ]}
        />
        {view ? (
          <>
            <div className="mt-3 space-y-1.5 font-mono text-[11px]">
              <div className="grid grid-cols-[2.2rem_1fr_3.6rem_4.2rem] gap-1 border-b border-line pb-1 font-bold uppercase tracking-[0.1em] text-muted">
                <span>#</span>
                <span>Preço</span>
                <span className="text-right">Peso</span>
                <span className="text-right">Margem</span>
              </div>
              {previewRows.map((r) => (
                <div key={r.idx} className="grid grid-cols-[2.2rem_1fr_3.6rem_4.2rem] gap-1 tabular-nums">
                  <span className={r.idx === 1 ? "text-btc" : "text-muted"}>{r.idx === 1 ? "C1" : `C${r.idx}`}</span>
                  <span>
                    {fmtUsd(r.price, 1)} <span className="text-muted">{sideSel === "LONG" ? "−" : "+"}{r.offsetPct.toFixed(1)}%</span>
                  </span>
                  <span className="text-right text-muted">{r.weightPct.toFixed(1)}%</span>
                  <span className="text-right">{r.margin.toFixed(0)} USDT</span>
                </div>
              ))}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 border-t border-line pt-2">
              <Stat label="Médio se encher" value={fmtUsd(previewAvg, 1)} sub={fmtPct((previewAvg / view.price - 1) * 100, 2)} />
              <Stat label="Disjuntor" value={fmtUsd(previewBrk, 1)} sub={`${fmtPct(-CFG.stopPct * 100 * (sideSel === "LONG" ? 1 : -1), 1, false)}`} valueClass="text-down" />
              <Stat label="Nocional máx." value={fmtUsd(CFG.cycleMargin * CFG.lev, 0)} sub="5x isolada" />
            </div>
            <p className="mt-2 font-mono text-[10px] leading-snug text-muted">
              Camada 1 entra a mercado no fechamento do gatilho; C2–C4 são ordens limite maker que ficam na corretora. Realização: toque na EMA20(1h) com ganho mínimo ou trailing +{ (CFG.trailOn * 100).toFixed(1) }% / −{ (CFG.trailCb * 100).toFixed(1) }%.
            </p>
          </>
        ) : (
          <Empty>Sem preço para projetar a escada.</Empty>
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

      {/* 6) INTEGRAÇÃO COM O BOT REAL */}
      <Card delay={300}>
        <Title>Bot real (seu PC) × esta aba</Title>
        <ul className="space-y-1.5 font-mono text-[10px] leading-snug text-muted">
          <li>
            • O <b className="text-fg">executor</b> é o <code className="text-btc">bot/colheitadeira.py</code> (ccxt + testnet Binance), rodando local no seu PC com as suas chaves. Esta aba <b className="text-fg">não executa ordens</b> — é guia + simulador-sombra.
          </li>
          <li>• Os dois usam a MESMA spec canônica v3 ({`RSI ${CFG.rsiLong}/${CFG.rsiShort} · BB 20/${CFG.bbMult}σ · escada 10/17,5/27,5/45% @ 0/1,5/3,5/6% · EMA20 + trailing · disjuntor 8,5% · time stop 72h · cooldown 6h · rearm 40/60 · cascata 12%`}).</li>
          <li>• Diferenças aceitáveis: RSI/BB do app usam convenção TradingView (stdev populacional); fills simulados sem partial-fill, funding ou slippage; resolução da sombra = atualização do app (≥15s) vs 15s do bot.</li>
          <li>• Use a razão Colheitas:Disjuntores da sombra como termômetro da tese (precisa &gt; 4:1 no longo prazo).</li>
          <li>
            • Detalhes completos e arbitragens: <Link href="/configuracoes" className="text-btc underline">configurações</Link> · docs/COLHEITADEIRA.md no repositório.
          </li>
        </ul>
        {perm !== "granted" && (
          <Btn variant="primary" className="mt-3 w-full" onClick={() => void askPermission()}>
            <span className="inline-flex items-center gap-2">
              <Bell size={14} /> Ativar notificações de gatilho
            </span>
          </Btn>
        )}
        {perm === "granted" && (
          <p className="mt-3 flex items-center gap-2 font-mono text-[10px] text-up">
            <BellOff size={12} className="hidden" />
            <Bell size={12} /> Notificações ativas — você será avisado de gatilhos, colheitas e disjuntores enquanto a aba estiver aberta.
          </p>
        )}
      </Card>

      <Disclaimer />
    </>
  );
}
