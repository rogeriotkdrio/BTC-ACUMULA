"use client";

import { AlertTriangle, BarChart3, Home, PiggyBank, RefreshCw, Settings, Target, Wallet, WifiOff, FlaskConical } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useApp } from "@/context/app";
import { useMarket } from "@/context/market";
import { fmtTime, timeAgo } from "@/lib/format";

const NAV = [
  { href: "/", label: "Início", icon: Home },
  { href: "/carteira", label: "Carteira", icon: Wallet },
  { href: "/mercado", label: "Mercado", icon: BarChart3 },
  { href: "/colheita", label: "Colheita", icon: Target },
  { href: "/acumulacao", label: "Acumulação", icon: PiggyBank },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { error: storageError, ready } = useApp();
  const m = useMarket();
  const dot = m.status === "live" ? "bg-up" : m.status === "demo" ? "bg-btc" : m.status === "stale" ? "bg-amber" : m.status === "error" ? "bg-down" : "bg-muted";
  const label = { live: "AO VIVO", demo: "DEMO", stale: "DESATUALIZADO", error: "SEM CONEXÃO", loading: "CARREGANDO" }[m.status];

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      {/* Masthead — wordmark editorial + status de conexão */}
      <header className="sticky top-0 z-30 border-b border-line bg-app/95 px-4 pb-2 pt-3 backdrop-blur">
        <div className="flex items-center justify-between gap-2">
          <Link href="/" className="flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold text-btc">₿</span>
            <span className="font-display text-[21px] leading-none">
              BTC <span className="italic text-btc">Acumula</span>
            </span>
          </Link>
          <div className="flex items-center gap-1.5">
            <span className="flex items-center gap-1.5 border border-line px-2 py-1 font-mono text-[9px] font-bold uppercase tracking-[0.16em]">
              <span className={`h-1.5 w-1.5 rounded-full ${dot} ${m.status === "live" ? "animate-pulse" : ""}`} />
              {label}
            </span>
            <button aria-label="Atualizar dados" onClick={() => m.refresh(true)} className="grid h-9 w-9 place-items-center border border-line active:bg-card2">
              <RefreshCw size={15} className={m.refreshing ? "spin" : ""} />
            </button>
            <Link aria-label="Configurações" href="/configuracoes" className="grid h-9 w-9 place-items-center border border-line active:bg-card2">
              <Settings size={15} />
            </Link>
          </div>
        </div>
        <div className="tick-rule mt-2" aria-hidden />
      </header>

      {m.demo && (
        <div className="flex items-center gap-2 bg-btc px-4 py-2 font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-black">
          <FlaskConical size={14} /> Modo demonstração — dados simulados. Desative em Configurações.
        </div>
      )}
      {!m.demo && m.stale && m.ticker && (
        <div className="flex items-start gap-2 bg-amber/10 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-amber">
          <WifiOff size={14} className="mt-0.5 shrink-0" />
          <span>
            <b>Dados desatualizados.</b> Última cotação válida há {timeAgo(m.ticker.fetchedAt, m.now)} ({fmtTime(m.ticker.fetchedAt)}). Não é preço em tempo real.
          </span>
        </div>
      )}
      {!m.demo && !m.ticker && m.error && (
        <div className="flex items-start gap-2 bg-down/10 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-down">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>Sem conexão com a Binance: {m.error}</span>
        </div>
      )}
      {storageError && <div className="bg-down/10 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-down">{storageError}</div>}

      <main className="flex-1 space-y-3 px-4 pb-28 pt-3">{ready ? children : <div className="py-20 text-center font-mono text-xs text-muted">Carregando seus dados locais…</div>}</main>

      <nav className="safe-bottom fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-line bg-app/95 backdrop-blur">
        <ul className="grid grid-cols-5">
          {NAV.map(({ href, label, icon: Icon }) => {
            const on = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <li key={href}>
                <Link href={href} className={`flex flex-col items-center gap-1 pb-2.5 pt-2 font-mono text-[9px] font-bold uppercase tracking-[0.16em] transition ${on ? "text-btc" : "text-muted"}`}>
                  <span className={`h-[2px] w-6 transition ${on ? "bg-btc" : "bg-transparent"}`} aria-hidden />
                  <Icon size={19} strokeWidth={on ? 2.4 : 1.8} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

export function Disclaimer() {
  return (
    <p className="px-2 pb-2 text-center font-mono text-[10px] leading-snug text-muted">
      As análises deste aplicativo são ferramentas informativas e <b>não constituem recomendação financeira personalizada</b>. Não há garantia de resultados. O app apenas consulta dados públicos de mercado e nunca executa ordens.
    </p>
  );
}
