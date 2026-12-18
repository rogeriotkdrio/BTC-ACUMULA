"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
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
    { name: "RSI (14)", value: fmtNum(rsi, 1), read: rsi >= 70 ? "Sobrecomprado" : rsi <= 30 ? "Sobrevendido" : "Neutro", about: "Mede a força dos movimentos recentes (0–100). Acima de 70 indica euforia, abaixo de 30 indica pessimismo — mas em tendências fortes pode permanecer extremo por muito tempo." },
    { name: "MACD (12,26,9)", value: `${fmtNum(F.macd[i], 1)} / ${fmtNum(F.macdSignal[i], 1)}`, read: F.macdHist[i] > 0 ? "Momentum positivo" : "Momentum negativo", about: "Diferença entre médias exponenciais. Histograma positivo = momentum de alta; cruzamentos com a linha de sinal mostram mudanças de força." },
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
            <button key={k} onClick={() => setShow({ ...show, [k]: !show[k] })} className={`rounded-full border px-3 py-1 text-[11px] font-bold ${show[k] ? "border-gold text-gold" : "border-line text-muted"}`}>
              {k === "ema" ? "EMA 20/50" : k === "vol" ? "Volume" : "RSI"}
            </button>
          ))}
        </div>
        <div className="mt-3">
          {F ? <PriceChart F={F} interval={iv} show={show} /> : <Empty>{loading ? "Carregando candles…" : "Sem candles suficientes para este período."}</Empty>}
        </div>
        {show.ema && <p className="mt-1 text-[10px] text-muted"><span className="text-gold">━ EMA 20</span> · <span style={{ color: "#5b9cff" }}>━ EMA 50</span> · somente candles fechados</p>}
      </Card>

      <Card delay={60}>
        <Title>Regime de mercado</Title>
        {ev ? (
          <>
            <Badge tone={ev.regime.regime === "BULL" ? "green" : ev.regime.regime === "BEAR" ? "red" : "yellow"} className="text-sm">{ev.regime.label}</Badge>
            <p className="mt-3 text-sm">
              {ev.regime.regime === "BULL" && "Tendência de longo prazo positiva. Nesta fase o app evita sinais de venda só porque o RSI está alto ou o preço está esticado."}
              {ev.regime.regime === "TRANSICAO" && "Tendência indefinida: o preço e as médias de longo prazo não concordam. Sinais de compra e de venda seguem seus filtros normais."}
              {ev.regime.regime === "BEAR" && "Tendência de longo prazo negativa — CONTEXTO de risco, não impedimento de compra. Quedas continuam no curto prazo (mediana 180d +4,0% em BEAR vs +38,6% fora dele), mas regime e atratividade são dimensões diferentes: o que decide a acumulação é a PROFUNDIDADE e a estabilização, avaliadas no Motor de oportunidade abaixo. Evidência (EXP-14): dip RASO em bear (queda <40% da máxima) continuou caindo em 10/10 casos históricos (365d −29,5%); já dd PROFUNDO em BEAR é zona FORTE de acumulação (365d +58,8%, 74% positivos). O alerta estrutural não é recomendação de evitar compras: ele só investiga topo perto das máximas e está bloqueado em dd profundo."}
            </p>
            <p className="mt-2 text-sm">
              {ev.strat.opp ? (
                <>
                  <b>Motor de oportunidade: {ev.strat.opp.label}</b> — existe uma oportunidade interessante de acumulação agora?
                  {ev.strat.opp.level === "EXCEPCIONAL" || ev.strat.opp.level === "FORTE" || ev.strat.opp.level === "BOA" ? " Sim, com evidência histórica." : ev.strat.opp.level === "ALERTA_RISCO" ? " Cautela: contexto de risco, sem cancelar o DCA." : " Sem vantagem para reforço; DCA integral."}{" "}
                  Análise completa, analogias históricas e reserva na página Acumulação.
                </>
              ) : (
                "Motor de oportunidade indisponível neste candle — aguardando dados suficientes."
              )}
            </p>
            <ul className="mt-2 space-y-0.5 text-xs text-muted">
              {ev.regime.reasons.map((r) => (
                <li key={r}>• {r}</li>
              ))}
            </ul>
            <p className="mt-2 text-[10px] text-muted">Critério (diário, candle fechado): BULL = preço &gt; EMA200, EMA50 &gt; EMA200 e EMA200 subindo (20 candles). BEAR = o inverso. Demais casos = TRANSIÇÃO.</p>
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
