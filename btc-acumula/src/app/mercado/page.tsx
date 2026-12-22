"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { EngineDetails, LayersPanel } from "@/components/engine";
import { PriceChart } from "@/components/PriceChart";
import { Disclaimer } from "@/components/Shell";
import { Badge, Card, Empty, Segmented, Title } from "@/components/ui";
import { useMarket } from "@/context/market";
import { fmtDate, fmtNum, fmtPct } from "@/lib/format";
import { computeFeatures, recent, type Features } from "@/lib/indicators";
import type { Candle, Interval } from "@/lib/types";

const IV: { v: Interval; l: string }[] = [
  { v: "1h", l: "1H" },
  { v: "4h", l: "4H" },
  { v: "1d", l: "1D" },
  { v: "1w", l: "1W" },
];

const OPP_SHORT: Record<string, string> = {
  EXCEPCIONAL: "Melhor zona estatística já mapeada pelo app (queda ≥60% da máxima ± estabilização) — historicamente as janelas de acumulação mais favoráveis do ciclo.",
  FORTE: "Confluência favorável à acumulação (queda ≥50% da máxima), com pacing em tranches.",
  BOA: "Janela favorável moderada (queda ≥40% com estabilização de preço).",
  NORMAL: "Sem vantagem estatística para reforço — manter o aporte programado.",
  AGUARDAR_EXTRA: "Mercado esticado ou eufórico: aporte integral segue, compras extras aguardam.",
  ALERTA_RISCO: "Risco de estresse no curto prazo: DCA-base mantido, sem tranche extra (regra A).",
};

interface Ind {
  name: string;
  value: string;
  read: string;
  about: string;
}

function indicatorList(F: Features, daily: Features | null): Ind[] {
  const i = F.close.length - 1;
  if (i < 0) return [];
  const rsi = F.rsi[i];
  const k = F.stochK[i];
  const b = F.pctB[i];
  const dist = F.distEma50[i];
  const rv = F.relVol[i];
  const dd = daily ? daily.drawdown365[daily.close.length - 1] : NaN;
  const div = recent(F.div.bullRegular, i, 12) ? "Alta regular" : recent(F.div.bullHidden, i, 12) ? "Alta oculta" : recent(F.div.bearRegular, i, 12) ? "Baixa regular" : recent(F.div.bearHidden, i, 12) ? "Baixa oculta" : "Nenhuma recente";
  return [
    { name: "RSI (14)", value: fmtNum(rsi, 1), read: rsi >= 70 ? "Sobrecomprado" : rsi <= 30 ? "Sobrevendido" : "Neutro (30–70)", about: "Mede a força dos movimentos recentes (0–100). Acima de 70 indica euforia, abaixo de 30 indica pessimismo — mas em tendências fortes pode permanecer extremo por muito tempo." },
    { name: "MACD (12,26,9)", value: `${fmtNum(F.macd[i], 1)} / ${fmtNum(F.macdSignal[i], 1)}`, read: F.macdHist[i] > 0 ? "Momentum relativo ↑ (MACD > sinal)" : "Momentum relativo ↓ (MACD < sinal)", about: "Diferença entre médias exponenciais (12 e 26 dias) e sua linha de sinal (EMA9 do MACD). A classificação usa o HISTOGRAMA (MACD − linha de sinal): pode ler positivo mesmo com os dois valores negativos — significa melhora RELATIVA do momentum, não preço em alta. Sozinho NUNCA gera sinal neste app." },
    { name: "Stochastic (14,1,3)", value: `%K ${fmtNum(k, 0)} · %D ${fmtNum(F.stochD[i], 0)}`, read: k >= 80 ? "Zona alta" : k <= 20 ? "Zona baixa" : "Neutro", about: "Posição do preço dentro da faixa recente. Sozinho NUNCA gera sinal de venda neste app." },
    { name: "EMA 50", value: fmtNum(F.ema50[i], 0), read: F.close[i] > F.ema50[i] ? "Preço acima" : "Preço abaixo", about: "Média exponencial de 50 períodos: referência de tendência intermediária." },
    { name: "Bollinger (20,2) %B", value: fmtNum(b, 2), read: b > 1 ? "Acima da banda" : b < 0 ? "Abaixo da banda" : b > 0.8 ? "Perto do topo" : b < 0.2 ? "Perto do fundo" : "Dentro das bandas", about: "%B mostra onde o preço está entre as bandas (0 = banda inferior, 1 = superior)." },
    { name: "ROC (30)", value: fmtPct(F.roc[i]), read: F.roc[i] > 0 ? "Alta em 30 períodos" : "Queda em 30 períodos", about: "Variação percentual em 30 candles; mostra aceleração ou desaceleração do movimento." },
    { name: "Drawdown 365d (diário)", value: fmtPct(dd), read: dd > -10 ? "Perto da máxima" : dd > -30 ? "Correção moderada" : "Queda profunda", about: "Distância do fechamento diário atual até a máxima dos últimos 365 dias." },
    { name: "Distância da EMA 50", value: fmtPct(dist), read: dist > 15 ? "Esticado" : dist < -10 ? "Descontado" : "Normal", about: "Quanto o preço está afastado da média de 50 períodos." },
    { name: "Volume relativo", value: `${fmtNum(rv, 2)}x`, read: rv > 1.5 ? "Volume alto" : rv < 0.7 ? "Volume baixo" : "Normal", about: "Volume do candle ÷ média de 20 candles." },
    { name: "Divergências RSI", value: div, read: "Pivôs confirmados", about: "Divergência entre preço e RSI, considerada somente após a confirmação do pivô (5 candles depois), sem repaint." },
  ];
}

export default function MarketPage() {
  const m = useMarket();
  const [iv, setIv] = useState<Interval>("1d");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState({ ema: true, vol: true, rsi: true });
  const [open, setOpen] = useState<string | null>(null);
  const [hist, setHist] = useState(false);
  const [tech, setTech] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    m.getChartCandles(iv)
      .then((c) => alive && setCandles(c))
      .catch(() => alive && setCandles([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [iv, m.getChartCandles]);

  // somente candles fechados nos indicadores (o último candle em formação é descartado)
  const closed = useMemo(() => candles.filter((c) => c.closeTime <= m.now), [candles, m.now]);
  const F = useMemo(() => (closed.length > 60 ? computeFeatures(closed) : null), [closed]);
  const dailyF = useMemo(() => (m.candles.d.length > 60 ? computeFeatures(m.candles.d.filter((c) => c.closeTime <= m.now)) : null), [m.candles.d, m.now]);
  const a = m.analysis;
  const ev = a.evaluation;

  return (
    <>
      <Card>
        <Title right={<span className="text-[10px] text-muted">BTCUSDT · Binance{m.demo ? " · SIMULADO" : ""}</span>}>Gráfico</Title>
        <Segmented value={iv} onChange={setIv} options={IV} />
        <div className="mt-2 flex gap-1.5">
          {(["ema", "vol", "rsi"] as const).map((k) => (
            <button key={k} onClick={() => setShow({ ...show, [k]: !show[k] })} className={`rounded-sm border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] ${show[k] ? "border-btc text-btc" : "border-line text-muted"}`}>
              {k === "ema" ? "EMA 20/50" : k === "vol" ? "Volume" : "RSI"}
            </button>
          ))}
        </div>
        <div className="mt-3">
          {F ? <PriceChart F={F} interval={iv} show={show} /> : <Empty>{loading ? "Carregando candles…" : "Sem candles suficientes para este período."}</Empty>}
        </div>
        {show.ema && <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted"><span className="text-btc">━ EMA 20</span> · <span className="text-fg">╌ EMA 50</span> · somente candles fechados</p>}
      </Card>

      <Card delay={60}>
        <Title>Regime de mercado</Title>
        {ev ? (
          <>
            {/* DIMENSÃO 1 — REGIME: contexto de tendência (não decide compra) */}
            <div className="rounded-2xl border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={ev.regime.regime === "BULL" ? "green" : ev.regime.regime === "BEAR" ? "red" : "yellow"} className="text-sm">{ev.regime.label}</Badge>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted">1 · Contexto de tendência</span>
              </div>
              <p className="mt-2 text-sm">
                {ev.regime.regime === "BEAR" && "Tendência de longo prazo negativa. Contexto de risco, não impedimento de acumulação — e também não justificativa automática para comprar."}
                {ev.regime.regime === "BULL" && "Tendência de longo prazo positiva. Nesta fase o app evita sinais de venda só porque o RSI está alto ou o preço está esticado."}
                {ev.regime.regime === "TRANSICAO" && "Tendência indefinida: o preço e as médias de longo prazo não concordam. Sinais de compra e de venda seguem seus filtros normais."}
              </p>
              <ul className="mt-2 space-y-0.5 text-xs text-muted">
                {ev.regime.reasons.map((r) => (
                  <li key={r}>• {r}</li>
                ))}
              </ul>
            </div>

            {/* DIMENSÃO 2 — EVIDÊNCIAS HISTÓRICAS: medianas de grupo, não previsão */}
            <div className="mt-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted">Evidências históricas (medianas de grupo — não previsão)</div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-card2 p-2.5 text-center">
                  <div className="text-sm font-black">+4,0%</div>
                  <div className="mt-0.5 text-[10px] leading-tight text-muted">BTC em BEAR · mediana 180d (n=1.541)</div>
                </div>
                <div className="rounded-2xl bg-card2 p-2.5 text-center">
                  <div className="text-sm font-black">+38,6%</div>
                  <div className="mt-0.5 text-[10px] leading-tight text-muted">Fora do BEAR · mediana 180d (n=3.743)</div>
                </div>
                <div className="rounded-2xl bg-card2 p-2.5 text-center">
                  <div className="text-sm font-black text-up">+58,8% · 74%</div>
                  <div className="mt-0.5 text-[10px] leading-tight text-muted">Queda ≥40% em BEAR · 365d e % positivos (n=86)</div>
                </div>
                <div className="rounded-2xl bg-card2 p-2.5 text-center">
                  <div className="text-sm font-black text-down">0% positivos</div>
                  <div className="mt-0.5 text-[10px] leading-tight text-muted">Dip raso em BEAR · 365d (n=6 — amostra pequena)</div>
                </div>
              </div>
              <button onClick={() => setHist(!hist)} className="mt-2 flex items-center gap-1 text-xs font-bold text-gold">
                {hist ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Análise histórica e critérios
              </button>
              {hist && (
                <div className="mt-2 space-y-2 text-xs leading-relaxed text-muted">
                  <p>Fonte: EXP-14 + EXP-16 (research/, dataset 2010-2026, candle diário fechado, sem lookahead). Medianas do GRUPO histórico — não são promessa para o próximo dia.</p>
                  <p>Regime × retorno: a diferença entre BEAR (+4,0%) e fora dele (+38,6%) em 180d diminui fora da amostra (2018+: −2,7% vs +14,9%) — o regime informa risco de continuação, mas não é o principal discriminante de resultado.</p>
                  <p>Dip raso em BEAR (RSI&lt;30 com queda &lt;40% da máxima): 10 dias, todos desde 2025 (um único episódio); 6 com horizonte de 365d completo — 0% positivos, mediana −29,5%. Amostra pequena e recente: evidência de RISCO, não certeza estatística. Por isso o dip clássico exige BULL/TRANSIÇÃO — nada é proibido por regime, e quedas profundas em BEAR seguem elegíveis pelo nível.</p>
                  <p>Queda ≥40% em BEAR (RSI&lt;30): 86 observações espalhadas em 2014-2026 (66 fora da amostra: mediana +64,5%, 84,8% positivos) — zona historicamente favorável à acumulação.</p>
                  <p>O que decide a acumulação (auditoria do código): nas zonas profundas, a PROFUNDIDADE é o gatilho do nível (queda ≥65% sozinha; ≥60% com estabilização; ≥50% = FORTE; 40-50% com estabilização = BOA), com capitulação aguda (RSI≤25 em queda ≥50%) como rota auxiliar; fora delas, extensão/euforia entram na classificação. A estabilização refina o score (+5), não é exigida em queda ≥50%.</p>
                  <p>Alerta estrutural: investiga topo SOMENTE perto das máximas (queda &lt;25%); em queda ≥40% o motor o BLOQUEIA explicitamente (top.blocked, coberto por testes). Ele nunca é recomendação de evitar compras.</p>
                  <p>Critério do regime (diário, candle fechado): BULL = preço &gt; EMA200, EMA50 &gt; EMA200 e EMA200 subindo (20 candles). BEAR = o inverso. Demais casos = TRANSIÇÃO.</p>
                </div>
              )}
            </div>

            {/* DIMENSÕES 2 e 3 — MOTOR DE OPORTUNIDADE: atratividade + decisão operacional */}
            <div className="mt-3 rounded-2xl border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                {ev.strat.opp ? (
                  <Badge tone={ev.strat.opp.level === "EXCEPCIONAL" || ev.strat.opp.level === "FORTE" || ev.strat.opp.level === "BOA" ? "green" : ev.strat.opp.level === "ALERTA_RISCO" ? "red" : "gray"} className="text-sm">{ev.strat.opp.label}</Badge>
                ) : (
                  <span className="text-xs text-muted">Motor indisponível neste candle</span>
                )}
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted">2 · Atratividade · 3 · Decisão</span>
              </div>
              {ev.strat.opp && OPP_SHORT[ev.strat.opp.level] && (
                <>
                  <p className="mt-2 text-sm">{OPP_SHORT[ev.strat.opp.level]}</p>
                  <div className="mt-2 rounded-2xl bg-card2 p-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted">Decisão operacional do motor</div>
                    <div className="mt-0.5 text-xs">{ev.strat.buy.action}</div>
                  </div>
                  <Link href="/acumulacao" className="mt-2 inline-block text-xs font-bold text-gold">Análise completa na aba Acumulação →</Link>
                </>
              )}
              {!ev.strat.opp && <p className="mt-2 text-xs text-muted">Aguardando dados suficientes — nada é inventado; o DCA-base não depende disso.</p>}
            </div>
          </>
        ) : (
          <Empty>ANÁLISE INDISPONÍVEL — AGUARDANDO DADOS{a.reason ? `. ${a.reason}` : ""}</Empty>
        )}
      </Card>

      <Card delay={100}>
        <Title>Camadas 1D · 4H · 1H</Title>
        <LayersPanel a={a} />
      </Card>

      <Card delay={140}>
        <Title>Indicadores ({iv.toUpperCase()})</Title>
        {F ? (
          <ul className="divide-y divide-line">
            {indicatorList(F, dailyF).map((x) => (
              <li key={x.name}>
                <button onClick={() => setOpen(open === x.name ? null : x.name)} className="flex w-full items-center justify-between gap-2 py-2.5 text-left">
                  <span className="text-sm font-medium">{x.name}</span>
                  <span className="text-right">
                    <span className="block text-sm font-bold">{x.value}</span>
                    <span className="block text-[11px] text-muted">{x.read}</span>
                  </span>
                </button>
                {open === x.name && <p className="pb-2 text-xs text-muted">{x.about}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Indicadores indisponíveis — aguardando candles.</Empty>
        )}
      </Card>

      <Card delay={180}>
        <button onClick={() => setTech(!tech)} className="flex w-full items-center justify-between">
          <span className="text-[11px] font-bold uppercase tracking-widest text-muted">Motor BUY / SELL — detalhes</span>
          {tech ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
        {tech && (
          <div className="mt-3 space-y-4">
            <EngineDetails a={a} />
            {a.events.length > 0 && (
              <div>
                <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Sinais recentes (janela analisada)</div>
                <ul className="space-y-1 text-xs">
                  {[...a.events].reverse().slice(0, 8).map((e) => (
                    <li key={`${e.kind}${e.t}`} className="flex justify-between">
                      <span className="font-bold">{e.kind.replace("_", " ")}</span>
                      <span className="text-muted">{fmtDate(new Date(e.time).toISOString())} · score {e.score}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>
      <Disclaimer />
    </>
  );
}
