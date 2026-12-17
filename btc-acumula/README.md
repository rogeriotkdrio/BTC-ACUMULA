# BTC ACUMULA

Assistente pessoal de **acumulação de Bitcoin**, mobile-first, com dados **públicos** da Binance, carteira manual
armazenada **localmente** (IndexedDB) e um motor técnico em TypeScript (RSI, MACD, Stochastic, EMAs, Bollinger, ROC,
drawdown, divergências, regime e scores BUY / SELL PARCIAL / SELL TOPO).

> Ferramenta informativa. **Não é recomendação financeira.** O app nunca executa ordens e nunca pede chave/senha da Binance.

## Stack real desta entrega
O prompt pedia React + Vite. O ambiente de execução deste projeto é **Next.js (App Router) + TypeScript + Tailwind**,
então o app foi construído nele como **SPA 100% client-side** (todos os dados e cálculos rodam no dispositivo;
PostgreSQL/Drizzle do template **não são usados** pelo app, apenas pelo `/api/health` da plataforma).
Gráficos: Recharts · Ícones: lucide-react · Testes: Vitest.

## Executar localmente
```bash
npm install
npm run dev          # http://localhost:3000  (abra no celular/DevTools mobile)
npm run build && npm start
```
Testes (36 testes: indicadores, carteira, persistência, motor e cenários):
```bash
npx vitest run
```
Sem internet / API bloqueada na sua região? Ative **Configurações → Modo demonstração** (dados simulados, claramente identificados).

## Gerar o APK (Capacitor)
1. `npm i @capacitor/core @capacitor/cli @capacitor/android` e (opcional) `@capacitor/local-notifications`
2. `bash scripts/build-static.sh` → gera `out/` (exportação estática; move `src/app/api` temporariamente)
3. `npx cap add android && npx cap sync android` (usa `capacitor.config.json`, `webDir: out`)
4. `npx cap open android` → Android Studio → **Build > Build APK(s)**
> O fluxo de exportação estática/Capacitor **não foi executado** neste ambiente (sem Android SDK); está documentado, mas não testado aqui.
> Os dados da Binance são buscados direto do WebView (endpoints públicos com CORS liberado).

## Estrutura
```
src/lib/indicators   Indicadores puros (RSI, EMA, MACD, Stoch, BB, ROC, pivôs, divergências, estrutura)
src/lib/engine       config (pesos), regime, buy, sell (parcial/topo), engine (alinhamento + máquinas de estado), explore (texto)
src/lib/market       cliente Binance público (cache, limite, fallback) e agregação de candles
src/lib/portfolio    custo médio, P&L, evolução patrimonial   | planning: reserva, simulador, metas
src/lib/storage      IndexedDB + backup/restauração           | notifications: planejamento anti-repetição
src/lib/synthetic    candles sintéticos (testes + modo demo)  | diagnostics: checagens de integridade
src/context          AppProvider (dados locais) e MarketProvider (Binance + análise)
src/app              /, /carteira, /mercado, /acumulacao, /configuracoes, /diagnostico, /diario
```
Documentação detalhada do motor: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).
