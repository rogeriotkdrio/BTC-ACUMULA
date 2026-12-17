"use client";

import { X } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export type Tone = "green" | "orange" | "red" | "gray" | "yellow";

export const toneText: Record<Tone, string> = {
  green: "text-up",
  orange: "text-btc",
  red: "text-down",
  gray: "text-muted",
  yellow: "text-gold",
};
export const toneBg: Record<Tone, string> = {
  green: "bg-up/15 text-up border-up/30",
  orange: "bg-btc/15 text-btc border-btc/30",
  red: "bg-down/15 text-down border-down/30",
  gray: "bg-card2 text-muted border-line",
  yellow: "bg-gold/15 text-gold border-gold/30",
};

export const pnlColor = (v: number | null | undefined) => (v == null || v === 0 ? "text-muted" : v > 0 ? "text-up" : "text-down");

export function Card({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <section className={`fade-up rounded-3xl border border-line bg-card p-4 ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </section>
  );
}

export function Title({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-[11px] font-bold uppercase tracking-widest text-muted">{children}</h2>
      {right}
    </div>
  );
}

export function Badge({ tone = "gray", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold leading-none ${toneBg[tone]} ${className}`}>{children}</span>;
}

export function Stat({ label, value, sub, valueClass = "" }: { label: string; value: ReactNode; sub?: ReactNode; valueClass?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-muted">{label}</div>
      <div className={`truncate text-base font-bold ${valueClass}`}>{value}</div>
      {sub && <div className="text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

export function Btn({ variant = "primary", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "soft" }) {
  const v = {
    primary: "bg-gold text-black active:opacity-80",
    ghost: "border border-line text-fg active:bg-card2",
    soft: "bg-card2 text-fg active:opacity-80",
    danger: "bg-down text-white active:opacity-80",
  }[variant];
  return <button {...p} className={`min-h-11 rounded-2xl px-4 text-sm font-bold transition disabled:opacity-40 ${v} ${className}`} />;
}

export function Field({ label, hint, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input {...p} className="h-11 w-full rounded-xl border border-line bg-card2 px-3 text-fg outline-none focus:border-gold" />
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <select {...p} className="h-11 w-full rounded-xl border border-line bg-card2 px-3 text-fg outline-none focus:border-gold">
        {children}
      </select>
    </label>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
      <div className="sheet-up safe-bottom max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold">{title}</h3>
          <button aria-label="Fechar" onClick={onClose} className="rounded-full bg-card2 p-2">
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
        {sub && <span className="block text-[11px] text-muted">{sub}</span>}
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? "bg-up" : "bg-line"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${checked ? "left-[22px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

export function Progress({ pct, tone = "bg-gold" }: { pct: number; tone?: string }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-card2">
      <div className={`h-full rounded-full transition-all duration-700 ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-line p-4 text-center text-sm text-muted">{children}</div>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-xl bg-card2 p-1">
      {options.map((o) => (
        <button key={o.v} onClick={() => onChange(o.v)} className={`min-h-8 flex-1 rounded-lg px-2 text-xs font-bold transition ${value === o.v ? "bg-gold text-black" : "text-muted"}`}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export function ScoreBar({ label, score, tone }: { label: string; score: number; tone: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px]">
        <span className="text-muted">{label}</span>
        <span className="font-bold">{Math.round(score)}</span>
      </div>
      <Progress pct={score} tone={tone} />
    </div>
  );
}
