"use client";

import { X } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export type Tone = "green" | "orange" | "red" | "gray" | "yellow";

export const toneText: Record<Tone, string> = {
  green: "text-up",
  orange: "text-btc",
  red: "text-down",
  gray: "text-muted",
  yellow: "text-amber",
};
export const toneBg: Record<Tone, string> = {
  green: "bg-up/10 text-up border-up/40",
  orange: "bg-btc/10 text-btc border-btc/40",
  red: "bg-down/10 text-down border-down/40",
  gray: "bg-card2 text-muted border-line",
  yellow: "bg-amber/10 text-amber border-amber/40",
};

export const pnlColor = (v: number | null | undefined) => (v == null || v === 0 ? "text-muted" : v > 0 ? "text-up" : "text-down");

export function Card({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <section className={`fade-up rounded-xl border border-line bg-card p-4 ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </section>
  );
}

export function Title({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <h2 className="font-display text-[19px] leading-tight">{children}</h2>
      <span className="h-px min-w-3 flex-1 bg-line" aria-hidden />
      {right}
    </div>
  );
}

export function Badge({ tone = "gray", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-sm border px-2 py-1 font-mono text-[10px] font-medium uppercase leading-none tracking-[0.14em] ${toneBg[tone]} ${className}`}>{children}</span>;
}

export function Stat({ label, value, sub, valueClass = "" }: { label: string; value: ReactNode; sub?: ReactNode; valueClass?: string }) {
  return (
    <div className="min-w-0">
      <div className="kicker">{label}</div>
      <div className={`mt-1 truncate font-mono text-[16px] font-medium leading-tight ${valueClass}`}>{value}</div>
      {sub && <div className="mt-0.5 font-mono text-[10px] leading-tight text-muted">{sub}</div>}
    </div>
  );
}

export function Btn({ variant = "primary", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "soft" }) {
  const v = {
    primary: "bg-btc text-black active:opacity-80",
    ghost: "border border-line text-fg active:bg-card2",
    soft: "bg-card2 text-fg active:opacity-80",
    danger: "bg-down text-white active:opacity-80",
  }[variant];
  return <button {...p} className={`min-h-11 rounded-md px-4 font-mono text-xs font-bold uppercase tracking-[0.12em] transition disabled:opacity-40 ${v} ${className}`} />;
}

export function Field({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="kicker mb-1 block">{label}</span>
      <input {...p} className="h-11 w-full rounded-md border border-line bg-card2 px-3 font-mono text-sm text-fg outline-none transition focus:border-btc" />
      {hint && <span className="mt-1 block font-mono text-[10px] text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className="block">
      <span className="kicker mb-1 block">{label}</span>
      <select {...p} className="h-11 w-full rounded-md border border-line bg-card2 px-3 font-mono text-sm text-fg outline-none transition focus:border-btc">
        {children}
      </select>
    </label>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
      <div className="sheet-up safe-bottom max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-xl border border-line bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-xl">{title}</h3>
          <button aria-label="Fechar" onClick={onClose} className="rounded-sm bg-card2 p-2">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toggle({ checked, onChange, label, sub }: { checked: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-3 py-2 text-left">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {sub && <span className="block font-mono text-[10px] text-muted">{sub}</span>}
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full border transition ${checked ? "border-up/50 bg-up/20" : "border-line bg-card2"}`}>
        <span className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-all ${checked ? "left-[24px] bg-up" : "left-[3px] bg-muted"}`} />
      </span>
    </button>
  );
}

export function Progress({ pct, tone = "bg-btc" }: { pct: number; tone?: string }) {
  return (
    <div className="h-1 w-full bg-card2">
      <div className={`h-full transition-all duration-700 ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-line p-4 text-center font-mono text-xs text-muted">{children}</div>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-md border border-line bg-card2 p-1">
      {options.map((o) => (
        <button
          key={o.v}
          onClick={() => onChange(o.v)}
          className={`min-h-8 flex-1 rounded-sm px-2 font-mono text-[11px] font-bold uppercase tracking-[0.1em] transition ${value === o.v ? "bg-fg text-app" : "text-muted active:text-fg"}`}
        >
          {o.l}
        </button>
      ))}
    </div>
  );
}

/** Barra de score em BLOCOS — 20 segmentos (escassez/acumulação). Preenchido = nível do score. */
export function ScoreBar({ label, score, tone }: { label: string; score: number; tone: string }) {
  const pct = Math.max(0, Math.min(100, score));
  const filled = Math.round(pct / 5);
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="kicker">{label}</span>
        <span className="font-mono text-sm font-bold tabular-nums">{Math.round(score)}</span>
      </div>
      <div className="flex gap-[3px]" aria-hidden>
        {Array.from({ length: 20 }).map((_, i) => (
          <span key={i} className={`h-2.5 flex-1 transition-all duration-500 ${i < filled ? tone : "bg-card2"}`} />
        ))}
      </div>
    </div>
  );
}
