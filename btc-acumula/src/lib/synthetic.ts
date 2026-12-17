/**
 * Gerador DETERMINÍSTICO de candles sintéticos.
 * Usado SOMENTE para (1) testes automatizados de cenários e (2) "Modo demonstração",
 * que é sempre identificado visualmente na interface. Nunca é misturado com dados reais.
 */
import type { Candle } from "./types";

const HOUR = 3_600_000;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Phase {
  days: number;
  /** drift diário em % (ex.: 0.3 = +0,3%/dia) */
  driftPct: number;
  /** volatilidade horária em % */
  volPct?: number;
}

function gauss(r: () => number) {
  const u = Math.max(r(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

export function generateHourly(phases: Phase[], opts: { start: number; startPrice?: number; seed?: number } = { start: Date.UTC(2020, 0, 1) }): Candle[] {
  const r = mulberry32(opts.seed ?? 42);
  const out: Candle[] = [];
  let price = opts.startPrice ?? 10000;
  let t = opts.start;
  for (const ph of phases) {
    const hours = Math.round(ph.days * 24);
    const vol = (ph.volPct ?? 0.5) / 100;
    const drift = ph.driftPct / 100 / 24;
    for (let h = 0; h < hours; h++) {
      const open = price;
      const close = open * Math.exp(drift + vol * gauss(r));
      const hi = Math.max(open, close) * (1 + Math.abs(gauss(r)) * vol * 0.5);
      const lo = Math.min(open, close) * (1 - Math.abs(gauss(r)) * vol * 0.5);
      const move = Math.abs(close - open) / open;
      out.push({
        openTime: t,
        open,
        high: hi,
        low: lo,
        close,
        volume: (50 + r() * 50) * (1 + move * 100),
        closeTime: t + HOUR - 1,
      });
      price = close;
      t += HOUR;
    }
  }
  return out;
}

/** Cenários históricos usados nos testes. Todos incluem ~420 dias de aquecimento. */
export const SCENARIOS: Record<string, Phase[]> = {
  bullStrong: [
    { days: 420, driftPct: 0.12 },
    { days: 300, driftPct: 0.35 },
  ],
  /** Bull estrutural com correções de ~16% (problema #1 do usuário): NENHUMA é topo de ciclo. */
  bullWithCorrections: [
    { days: 420, driftPct: 0.3, volPct: 0.15 },
    { days: 70, driftPct: 0.3, volPct: 0.15 },
    { days: 8, driftPct: -2.2, volPct: 0.3 },
    { days: 70, driftPct: 0.3, volPct: 0.15 },
    { days: 8, driftPct: -2.2, volPct: 0.3 },
    { days: 70, driftPct: 0.3, volPct: 0.15 },
  ],
  /** Capitulação: bull longo + crash persistente (dd365 < −50%, RSI < 25) — gatilho de capitulação dispara mesmo em BEAR. */
  capitulationCrash: [
    { days: 420, driftPct: 0.3, volPct: 0.15 },
    { days: 100, driftPct: -1.1, volPct: 0.25 },
  ],
  /** Bull com dips de ~10% que NÃO rompem a EMA200: zero alertas estruturais. */
  bullWithMildDips: [
    { days: 420, driftPct: 0.3, volPct: 0.15 },
    { days: 70, driftPct: 0.4, volPct: 0.15 },
    { days: 6, driftPct: -1.5, volPct: 0.3 },
    { days: 70, driftPct: 0.4, volPct: 0.15 },
    { days: 6, driftPct: -1.5, volPct: 0.3 },
    { days: 70, driftPct: 0.4, volPct: 0.15 },
  ],
  sideways: [
    { days: 420, driftPct: 0.1 },
    { days: 300, driftPct: 0 },
  ],
  transition: [
    { days: 420, driftPct: 0.15 },
    { days: 120, driftPct: 0.3 },
    { days: 90, driftPct: -0.35 },
    { days: 90, driftPct: 0.1 },
  ],
  /** Topo de ciclo com topo duplo (segundo topo com menos momentum → divergência) seguido de colapso. */
  cycleTop: [
    { days: 420, driftPct: 0.15 },
    { days: 110, driftPct: 0.5 },
    { days: 20, driftPct: -0.9 },
    { days: 45, driftPct: 0.45 },
    { days: 20, driftPct: -0.7, volPct: 0.8 },
    { days: 70, driftPct: -1.1, volPct: 0.8 },
  ],
  bear: [
    { days: 420, driftPct: 0.15 },
    { days: 60, driftPct: -0.6 },
    { days: 300, driftPct: -0.25 },
  ],
};

/** Gera uma série de demonstração terminando agora (último candle 1H fechado). */
export function demoCandles1h(now = Date.now()): Candle[] {
  const DAY = 24 * HOUR;
  const end = Math.floor(now / HOUR) * HOUR;
  const days = 440 + 40;
  const start = Math.floor(end / DAY) * DAY - days * DAY;
  const phases: Phase[] = [
    { days: 420, driftPct: 0.12 },
    { days: 45, driftPct: 0.2 },
    { days: 15, driftPct: -0.8 },
  ];
  const tail = (end - Math.floor(end / DAY) * DAY) / DAY;
  if (tail > 0) phases.push({ days: tail, driftPct: 0.1 });
  const all = generateHourly(phases, { start, startPrice: 20000, seed: 7 });
  return all.filter((c) => c.closeTime <= now);
}
