/**
 * DADOS ON-CHAIN — CAMADA EXCLUSIVAMENTE INFORMATIVA (orientação 2026-12-17).
 *
 * Regras desta camada (inalteráveis sem novo comitê + teste EXP-8):
 * 1. Fontes públicas e gratuitas, SEM chave e SEM serviço pago (Glassnode/CryptoQuant/
 *    IntoTheBlock são pagos ⇒ vedados).
 *    - Coin Metrics Community API (MVRV + PriceUSD, CC BY-NC 4.0, atribuição obrigatória);
 *    - BGeometrics bitcoin-data.com (MVRV Z-Score, NUPL, SOPR, Realized Price) — limite
 *      10 req/h e 15/dia ⇒ atualiza NO MÁXIMO 1×/DIA e serve sempre do cache;
 *    - mempool.space (hashrate e dificuldade da rede);
 *    - Kote Charts = APENAS referência de metodologia (fórmulas e limitações), nunca fonte.
 * 2. Os valores são painel de CONTEXTO ao lado do Fear & Greed. Nenhum valor on-chain
 *    dispara venda, altera a recomendação de compra integral ou cancela o aporte-base.
 *    Rótulos fixos: MVRV ≥ 2,5 ou NUPL ≥ 0,7 ⇒ "zona de euforia histórica (contexto,
 *    não venda)"; preço abaixo da realized price ⇒ "mercado em prejuízo agregado —
 *    contexto que reforça o DCA".
 * 3. Qualquer métrica on-chain só vira critério de decisão APÓS passar pelo teste
 *    histórico EXP-8 (antecedência, falsos alarmes, vs Buy & Hold — docs/comite/
 *    RELATORIO_FINAL.md). Primeiro resultado: MVRV ≥ 2,5 REPROVADO (2026-12-18).
 * 4. Falha de rede ⇒ fallback silencioso para o último snapshot em cache (status
 *    "cache"); sem cache ⇒ campos ausentes (nunca inventamos dados).
 */
import { kvGet, kvSet } from "../storage";

const CM_BASE = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur,PriceUSD&frequency=1d";
const BG_BASE = "https://bitcoin-data.com/v1/";
const MEMPOOL_URL = "https://mempool.space/api/v1/mining/hashrate/3d";

/** BGeometrics: 10 req/h e 15/dia ⇒ todas as fontes num único ciclo diário. */
export const TTL_MS = 24 * 60 * 60 * 1000;
/** Rótulos fixos da orientação (contexto — não critério de decisão sem EXP-8). */
export const MVRV_EUFORIA = 2.5;
export const NUPL_EUFORIA = 0.7;
const CACHE_KEY = "cache:onchain";
const TIMEOUT_MS = 12000;

export type OnchainSource = "coinmetrics" | "bgeometrics" | "mempool";
export type MetricKey = "mvrv" | "priceUsd" | "mvrvZ" | "nupl" | "sopr" | "realizedPriceUsd" | "hashrateEhs" | "difficulty";
export type BgSlug = "mvrv-zscore" | "nupl" | "sopr" | "realized-price";

export interface OnchainValue {
  value: number;
  /** data do dado (ISO) — BGeometrics tem ~7 dias de atraso */
  date?: string;
  source: OnchainSource;
  fetchedAt: number;
  /** true = atualização falhou; valor servido do cache local */
  stale: boolean;
}

export interface OnchainSnapshot {
  values: Partial<Record<MetricKey, OnchainValue>>;
  fetchedAt: number;
}

interface RawValue {
  value: number;
  date?: string;
}

// ---------------------------------------------------------------- parsers (puros)

/** Coin Metrics: valores vêm como STRING; usa a última linha válida da janela. */
export function parseCoinMetrics(j: unknown): { mvrv: RawValue; priceUsd: RawValue } | null {
  const data = (j as { data?: { time?: string; CapMVRVCur?: string; PriceUSD?: string }[] })?.data;
  if (!Array.isArray(data) || data.length === 0) return null;
  for (let i = data.length - 1; i >= 0; i--) {
    const r = data[i];
    const mvrv = Number(r?.CapMVRVCur);
    const price = Number(r?.PriceUSD);
    if (Number.isFinite(mvrv) && mvrv > 0 && Number.isFinite(price) && price > 0) {
      return { mvrv: { value: mvrv, date: r.time?.slice(0, 10) }, priceUsd: { value: price, date: r.time?.slice(0, 10) } };
    }
  }
  return null;
}

const BG_BLOCKLIST = new Set(["d", "unixTs", "timestamp", "time", "date", "usd", "price", "btc"]);
const BG_KEYS: Record<BgSlug, string[]> = {
  "mvrv-zscore": ["mvrvZscore", "mvrvZ", "zscore", "mvrv_zscore"],
  nupl: ["nupl"],
  sopr: ["sopr"],
  "realized-price": ["realizedPrice", "realized_price", "realizedPriceUsd", "realized"],
};

/** BGeometrics: array JSON `[{d, unixTs, <métrica>}]` — extrai o ÚLTIMO dia. */
export function parseBgeometrics(j: unknown, slug: BgSlug): RawValue | null {
  if (!Array.isArray(j) || j.length === 0) return null;
  const last = j[j.length - 1] as Record<string, unknown>;
  if (!last) return null;
  const keys = Object.keys(last).filter((k) => !BG_BLOCKLIST.has(k) && Number.isFinite(Number(last[k])));
  const pick = BG_KEYS[slug].find((k) => keys.includes(k)) ?? keys[0];
  if (!pick) return null;
  const v = Number(last[pick]);
  if (!Number.isFinite(v)) return null;
  return { value: v, date: typeof last.d === "string" ? last.d : undefined };
}

/** mempool.space: H/s → EH/s (1e18). Dificuldade em unidades brutas. */
export function parseMempool(j: unknown): { hashrateEhs: RawValue; difficulty: RawValue } | null {
  const o = j as { currentHashrate?: number; currentDifficulty?: number; hashrates?: { timestamp: number }[] };
  const hr = Number(o?.currentHashrate);
  const diff = Number(o?.currentDifficulty);
  if (!Number.isFinite(hr) || hr <= 0 || !Number.isFinite(diff) || diff <= 0) return null;
  const lastTs = o.hashrates?.length ? o.hashrates[o.hashrates.length - 1].timestamp : undefined;
  const date = Number.isFinite(lastTs) ? new Date((lastTs as number) * 1000).toISOString().slice(0, 10) : undefined;
  return {
    hashrateEhs: { value: hr / 1e18, date },
    difficulty: { value: diff, date },
  };
}

// ---------------------------------------------------------------- cache / merge

export function shouldRefresh(snap: OnchainSnapshot | null | undefined, now = Date.now()): boolean {
  return !snap || now - snap.fetchedAt >= TTL_MS;
}

/** Nunca perde dados: novo substitui; falha mantém o anterior com stale=true. */
export function mergeOnchain(
  prev: OnchainSnapshot | null,
  fresh: Partial<Record<MetricKey, RawValue & { source: OnchainSource }>>,
  now = Date.now(),
): OnchainSnapshot {
  const values: OnchainSnapshot["values"] = {};
  for (const k of Object.keys(fresh) as MetricKey[]) {
    const f = fresh[k];
    if (f && Number.isFinite(f.value)) values[k] = { value: f.value, date: f.date, source: f.source, fetchedAt: now, stale: false };
  }
  for (const k of ["mvrv", "priceUsd", "mvrvZ", "nupl", "sopr", "realizedPriceUsd", "hashrateEhs", "difficulty"] as MetricKey[]) {
    if (!values[k] && prev?.values[k]) values[k] = { ...prev.values[k]!, stale: true };
  }
  return { values, fetchedAt: now };
}

// ---------------------------------------------------------------- rótulos de contexto

export interface OnchainContext {
  kind: "euforia" | "prejuizo" | "neutra";
  text: string;
}

/**
 * Rótulos fixos da orientação (2026-12-17) — CONTEXTO, nunca critério:
 * - MVRV ≥ 2,5 ou NUPL ≥ 0,7 ⇒ euforia histórica (não venda);
 * - preço < realized price (≡ MVRV < 1) ⇒ prejuízo agregado (reforça o DCA).
 */
export function onchainContextLabel(s: OnchainSnapshot | null | undefined): OnchainContext | null {
  const v = s?.values ?? {};
  const mvrv = v.mvrv?.value;
  const nupl = v.nupl?.value;
  if ((mvrv !== undefined && mvrv >= MVRV_EUFORIA) || (nupl !== undefined && nupl >= NUPL_EUFORIA)) {
    return { kind: "euforia", text: "Zona de euforia histórica (contexto, não venda)" };
  }
  const price = v.priceUsd?.value;
  const rp = v.realizedPriceUsd?.value;
  const belowRealized = (mvrv !== undefined && mvrv < 1) || (price !== undefined && rp !== undefined && price < rp);
  if (belowRealized) {
    return { kind: "prejuizo", text: "Mercado em prejuízo agregado — contexto que reforça o DCA" };
  }
  if (mvrv !== undefined || nupl !== undefined) {
    return { kind: "neutra", text: "Fora das zonas extremas históricas — zona neutra (contexto)" };
  }
  return null;
}

export const ONCHAIN_ATTRIBUTION =
  "Fontes: Coin Metrics Community API (CC BY-NC 4.0) · BGeometrics bitcoin-data.com · mempool.space · metodologia: Kote Charts (referência, sem uso de dados)";
export const ONCHAIN_DECISION_NOTE =
  "Somente contexto: nenhuma métrica on-chain altera a recomendação do app. Critério de decisão depende do teste histórico EXP-8 (docs/comite/RELATORIO_FINAL.md — MVRV ≥ 2,5 REPROVADO em 2026-12-18).";
export const ONCHAIN_METHODOLOGY: Record<string, string> = {
  mvrv: "MVRV = capitalização de mercado ÷ capitalização realizada (custo médio dos UTXOs). ≥ 2,5 historicamente associado a topos — mas cada ciclo esfria (topo 2025: 2,29).",
  nupl: "NUPL = (cap. mercado − cap. realizada) ÷ cap. mercado; ≥ 0,7 = zona de crença/euforia. Zonas vêm de ciclos passados (Kote Charts).",
  sopr: "SOPR = valor realizado dos gastos ÷ valor na criação; < 1 = moedas gastas no prejuízo (capitulação).",
  realizedPriceUsd: "Realized Price = capitalização realizada ÷ oferta ativa — o custo médio on-chain. Preço abaixo dela = mercado agregado no prejuízo.",
  hashrateEhs: "Hashrate médio da rede (mempool.space, janela de 3 dias) — segurança da rede, não sinal de preço.",
};

// ---------------------------------------------------------------- coleta diária

async function fetchJson(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/**
 * Coleta diária com fallback silencioso. NUNCA lança: qualquer falha devolve o
 * último snapshot do cache (valores marcados stale) ou campos ausentes.
 */
export async function refreshOnchain(force = false): Promise<OnchainSnapshot> {
  let prev: OnchainSnapshot | null = null;
  try {
    prev = (await kvGet<OnchainSnapshot>(CACHE_KEY)) ?? null;
  } catch {
    prev = null;
  }
  if (!force && !shouldRefresh(prev)) return prev!;
  const now = Date.now();
  const from = new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const bg = async (slug: BgSlug) => parseBgeometrics(await fetchJson(`${BG_BASE}${slug}`), slug);
  const results = await Promise.allSettled([
    fetchJson(`${CM_BASE}&page_size=10&start_time=${from}`),
    bg("mvrv-zscore"),
    bg("nupl"),
    bg("sopr"),
    bg("realized-price"),
    fetchJson(MEMPOOL_URL),
  ]);
  const [cmRes, zRes, nuplRes, soprRes, rpRes, mpRes] = results;
  const fresh: Partial<Record<MetricKey, RawValue & { source: OnchainSource }>> = {};
  const cm = cmRes.status === "fulfilled" ? parseCoinMetrics(cmRes.value) : null;
  if (cm) {
    fresh.mvrv = { ...cm.mvrv, source: "coinmetrics" };
    fresh.priceUsd = { ...cm.priceUsd, source: "coinmetrics" };
  }
  const settled = (r: PromiseSettledResult<RawValue | null>): RawValue | null => (r.status === "fulfilled" ? r.value : null);
  const z = settled(zRes);
  if (z) fresh.mvrvZ = { ...z, source: "bgeometrics" };
  const nl = settled(nuplRes);
  if (nl) fresh.nupl = { ...nl, source: "bgeometrics" };
  const sp = settled(soprRes);
  if (sp) fresh.sopr = { ...sp, source: "bgeometrics" };
  const rp = settled(rpRes);
  if (rp) fresh.realizedPriceUsd = { ...rp, source: "bgeometrics" };
  const mp = mpRes.status === "fulfilled" ? parseMempool(mpRes.value) : null;
  if (mp) {
    fresh.hashrateEhs = { ...mp.hashrateEhs, source: "mempool" };
    fresh.difficulty = { ...mp.difficulty, source: "mempool" };
  }
  const snap = mergeOnchain(prev, fresh, now);
  try {
    await kvSet(CACHE_KEY, snap);
  } catch {
    /* cache é opcional */
  }
  return snap;
}
