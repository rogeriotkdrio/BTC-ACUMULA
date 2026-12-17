"use client";

import { AlertTriangle, BarChart3, Home, PiggyBank, RefreshCw, Settings, Wallet, WifiOff, FlaskConical } from "lucide-react";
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
  { href: "/acumulacao", label: "Acumulação", icon: PiggyBank },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { error: storageError, ready } = useApp();
  const m = useMarket();
  const dot = m.status === "live" ? "bg-up" : m.status === "demo" ? "bg-btc" : m.status === "stale" ? "bg-gold" : m.status === "error" ? "bg-down" : "bg-muted";
  const label = { live: "AO VIVO", demo: "DEMO", stale: "DESATUALIZADO", error: "SEM CONEXÃO", loading: "CARREGANDO" }[m.status];

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-line bg-app/95 px-4 py-3 backdrop-blur">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-btc text-lg font-black text-black">₿</span>
          <span className="text-sm font-black tracking-wide">
            BTC <span className="text-gold">ACUMULA</span>
          </span>
        </Link>
        <div className="flex items-center gap-1.5">
          <span className="flex items-center gap-1.5 rounded-full bg-card px-2.5 py-1 text-[10px] font-bold">
            <span className={`h-2 w-2 rounded-full ${dot} ${m.status === "live" ? "animate-pulse" : ""}`} />
            {label}
          </span>
          <button aria-label="Atualizar dados" onClick={() => m.refresh(true)} className="grid h-9 w-9 place-items-center rounded-full bg-card active:bg-card2">
            <RefreshCw size={16} className={m.refreshing ? "spin" : ""} />
          </button>
          <Link aria-label="Configurações" href="/configuracoes" className="grid h-9 w-9 place-items-center rounded-full bg-card active:bg-card2">
            <Settings size={16} />
          </Link>
        </div>
      </header>

      {m.demo && (
        <div className="flex items-center gap-2 bg-btc px-4 py-2 text-xs font-bold text-black">
          <FlaskConical size={14} /> MODO DEMONSTRAÇÃO — dados SIMULADOS, não são cotações reais. Desative em Configurações.
        </div>
      )}
      {!m.demo && m.stale && m.ticker && (
        <div className="flex items-start gap-2 bg-gold/15 px-4 py-2 text-xs text-gold">
          <WifiOff size={14} className="mt-0.5 shrink-0" />
          <span>
            <b>DADOS DESATUALIZADOS.</b> Última cotação válida há {timeAgo(m.ticker.fetchedAt, m.now)} ({fmtTime(m.ticker.fetchedAt)}). Não é preço em tempo real.
          </span>
        </div>
      )}
      {!m.demo && !m.ticker && m.error && (
        <div className="flex items-start gap-2 bg-down/15 px-4 py-2 text-xs text-down">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>Sem conexão com a Binance: {m.error}</span>
        </div>
      )}
      {storageError && <div className="bg-down/15 px-4 py-2 text-xs text-down">{storageError}</div>}

      <main className="flex-1 space-y-3 px-4 pb-28 pt-3">{ready ? children : <div className="py-20 text-center text-sm text-muted">Carregando seus dados locais…</div>}</main>

      <nav className="safe-bottom fixed bottom-0 left-1/2 z-40 w-full max-w-md -translate-x-1/2 border-t border-line bg-card/95 backdrop-blur">
        <ul className="grid grid-cols-4">
          {NAV.map(({ href, label, icon: Icon }) => {
            const on = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <li key={href}>
                <Link href={href} className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold transition ${on ? "text-gold" : "text-muted"}`}>
                  <Icon size={21} strokeWidth={on ? 2.6 : 2} />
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
    <p className="px-2 pb-2 text-center text-[10px] leading-snug text-muted">
      As análises deste aplicativo são ferramentas informativas e <b>não constituem recomendação financeira personalizada</b>. Não há garantia de resultados. O app apenas consulta dados públicos de mercado e nunca executa ordens.
    </p>
  );
}
