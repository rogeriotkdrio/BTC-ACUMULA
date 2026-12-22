"use client";

import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Features } from "@/lib/indicators";
import type { Interval } from "@/lib/types";

interface Row {
  label: string;
  o: number;
  h: number;
  l: number;
  c: number;
  range: [number, number];
  ema20: number | null;
  ema50: number | null;
  vol: number;
  rsi: number | null;
  up: boolean;
}

const nn = (v: number) => (Number.isNaN(v) ? null : v);

function CandleShape(props: { x?: number; y?: number; width?: number; height?: number; payload?: Row }) {
  const { x = 0, y = 0, width = 0, height = 0, payload } = props;
  if (!payload) return null;
  const { o, h, l, c, up } = payload;
  const span = h - l || 1;
  const py = (p: number) => y + ((h - p) / span) * height;
  const color = up ? "var(--up)" : "var(--down)";
  const cx = x + width / 2;
  const top = py(Math.max(o, c));
  const bot = py(Math.min(o, c));
  return (
    <g>
      <line x1={cx} x2={cx} y1={y} y2={y + height} stroke={color} strokeWidth={1} />
      <rect x={x + width * 0.15} y={top} width={Math.max(width * 0.7, 1)} height={Math.max(bot - top, 1)} fill={color} />
    </g>
  );
}

export function PriceChart({ F, interval, show }: { F: Features; interval: Interval; show: { ema: boolean; vol: boolean; rsi: boolean } }) {
  const N = 90;
  const start = Math.max(0, F.candles.length - N);
  const fmtLabel = (t: number) => {
    const d = new Date(t);
    return interval === "1h" || interval === "4h"
      ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}h`
      : `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const rows: Row[] = F.candles.slice(start).map((cd, k) => {
    const i = start + k;
    return {
      label: fmtLabel(cd.openTime),
      o: cd.open,
      h: cd.high,
      l: cd.low,
      c: cd.close,
      range: [cd.low, cd.high],
      ema20: nn(F.ema20[i]),
      ema50: nn(F.ema50[i]),
      vol: cd.volume,
      rsi: nn(F.rsi[i]),
      up: cd.close >= cd.open,
    };
  });
  const axis = { tick: { fill: "var(--muted)", fontSize: 10, fontFamily: "var(--ff-mono)" }, axisLine: false, tickLine: false } as const;
  const tip = { contentStyle: { background: "var(--card)", border: "1px solid var(--line-strong)", borderRadius: 6, fontSize: 11, fontFamily: "var(--ff-mono)", letterSpacing: "0.04em" } };
  return (
    <div className="space-y-1">
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis dataKey="label" {...axis} minTickGap={40} />
            <YAxis orientation="right" width={48} domain={["auto", "auto"]} {...axis} tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(0))} />
            <Tooltip
              {...tip}
              formatter={(v, n, p) => {
                if (n === "range") {
                  const r = p.payload as Row;
                  return [`A ${r.o.toFixed(0)} · M ${r.h.toFixed(0)} · m ${r.l.toFixed(0)} · F ${r.c.toFixed(0)}`, "Candle"];
                }
                return [Number(v).toFixed(0), String(n).toUpperCase()];
              }}
            />
            <Bar dataKey="range" shape={<CandleShape />} isAnimationActive={false} />
            {show.ema && <Line type="monotone" dataKey="ema20" stroke="#f7931a" strokeWidth={1.2} dot={false} isAnimationActive={false} connectNulls />}
            {show.ema && <Line type="monotone" dataKey="ema50" stroke="var(--fg)" strokeDasharray="2 3" strokeWidth={1} dot={false} isAnimationActive={false} connectNulls strokeOpacity={0.8} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {show.vol && (
        <div className="h-14">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
              <XAxis dataKey="label" hide />
              <YAxis orientation="right" width={48} hide />
              <Tooltip {...tip} formatter={(v) => [Number(v).toFixed(2), "Volume"]} />
              <Bar dataKey="vol" isAnimationActive={false}>
                {rows.map((r, i) => (
                  <Cell key={i} fill={r.up ? "var(--up)" : "var(--down)"} fillOpacity={0.35} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      {show.rsi && (
        <div className="h-24">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
              <XAxis dataKey="label" hide />
              <YAxis orientation="right" width={48} domain={[0, 100]} ticks={[30, 70]} {...axis} />
              <ReferenceLine y={70} stroke="var(--down)" strokeDasharray="3 3" strokeOpacity={0.7} />
              <ReferenceLine y={30} stroke="var(--up)" strokeDasharray="3 3" strokeOpacity={0.7} />
              <Tooltip {...tip} formatter={(v) => [Number(v).toFixed(1), "RSI 14"]} />
              <Line type="monotone" dataKey="rsi" stroke="var(--fg)" strokeWidth={1.2} dot={false} isAnimationActive={false} connectNulls strokeOpacity={0.9} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
