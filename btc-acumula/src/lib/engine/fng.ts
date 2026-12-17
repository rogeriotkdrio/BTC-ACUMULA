/**
 * ÍNDICE LOCAL DE MEDO E GANÂNCIA (0-100) — derivado APENAS de dados BTCUSDT
 * da Binance (mesmos insumos do indicador): drawdown da máxima de 365 dias,
 * RSI(14), ROC(30), distância da EMA50 e volatilidade do ROC.
 * A Binance não publica o índice oficial; este é o proxy autorizado pela
 * regra "todos os dados da Binance". Uso: ampliar atenção de VENDA em
 * ganância extrema (>=75) e de COMPRA em medo extremo (<=25) — nunca gatilho isolado.
 */
import type { Features } from "../indicators";

const cl = (x: number) => Math.max(0, Math.min(100, x));
const sc = (x: number, a: number, b: number) => (b !== a ? cl(((x - a) / (b - a)) * 100) : 50);

export function fearGreed(d: Features, i: number): number | null {
  if (i < 40) return null;
  const rsi = d.rsi[i];
  const dd = d.drawdown365[i]; // <= 0
  const roc = d.roc[i];
  const dist = d.distEma50[i];
  if (Number.isNaN(rsi) || Number.isNaN(dd) || Number.isNaN(roc) || Number.isNaN(dist)) return null;
  // ganância: perto da máxima, RSI alto, momentum positivo, longe da EMA50 para cima
  let sum = 0;
  let w = 0;
  const add = (v: number, weight: number) => {
    sum += v * weight;
    w += weight;
  };
  add(sc(-dd, 40, 0), 30); // dd perto de 0 => ganância
  add(sc(rsi, 30, 75), 25);
  add(sc(roc, -15, 30), 20);
  add(sc(dist, -10, 20), 15);
  // volatilidade do ROC (30 barras): movimento extremo em qualquer direção arrefece o juízo
  let minR = Infinity;
  let maxR = -Infinity;
  for (let j = Math.max(0, i - 29); j <= i; j++) {
    const v = d.roc[j];
    if (Number.isNaN(v)) continue;
    if (v < minR) minR = v;
    if (v > maxR) maxR = v;
  }
  const range = maxR - minR;
  if (Number.isFinite(range)) add(50 - cl((range - 40) * 1.5), 10); // range muito alto => perto do neutro
  return w > 0 ? Math.round(cl(sum / w)) : null;
}

export function fearGreedLabel(v: number | null): string {
  if (v === null) return "—";
  if (v <= 25) return "MEDO EXTREMO";
  if (v <= 45) return "MEDO";
  if (v < 55) return "NEUTRO";
  if (v < 75) return "GANÂNCIA";
  return "GANÂNCIA EXTREMA";
}
