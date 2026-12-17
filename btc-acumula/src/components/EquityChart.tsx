"use client";

import { Area, AreaChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { EquityPoint } from "@/lib/portfolio";
import { fmtBrl, fmtDate } from "@/lib/format";

export function EquityChart({ points }: { points: EquityPoint[] }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="eq" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f7931a" stopOpacity={0.5} />
              <stop offset="100%" stopColor="#f7931a" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d: string) => d.slice(5).split("-").reverse().join("/")} tick={{ fill: "var(--muted)", fontSize: 10 }} minTickGap={32} axisLine={false} tickLine={false} />
          <YAxis width={44} tick={{ fill: "var(--muted)", fontSize: 10 }} tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(Math.round(v)))} axisLine={false} tickLine={false} domain={["auto", "auto"]} />
          <Tooltip
            contentStyle={{ background: "var(--card2)", border: "1px solid var(--line)", borderRadius: 12, fontSize: 12 }}
            labelFormatter={(d) => fmtDate(String(d))}
            formatter={(v, n) => [fmtBrl(Number(v)), n === "value" ? "Patrimônio" : "Custo (investido)"]}
          />
          <Area type="monotone" dataKey="value" stroke="#f7931a" strokeWidth={2} fill="url(#eq)" dot={false} />
          <Line type="stepAfter" dataKey="invested" stroke="#848e9c" strokeDasharray="4 3" strokeWidth={1.5} dot={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
