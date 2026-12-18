/**
 * MEDO E GANÂNCIA REAL (alternative.me) — índice diário oficial do mercado, 0-100.
 * API pública e gratuita, SEM credenciais. Falha ⇒ fallback para o último valor em cache;
 * sem cache ⇒ null (o motor usa o índice local derivado da Binance como proxy).
 * Uso na estratégia: SOMENTE contexto/modulador de compra (nunca gatilho de venda).
 */
import { kvGet, kvSet } from "../storage";

const URL_FNG = "https://api.alternative.me/fng/?limit=35&format=json";
const TTL_MS = 60 * 60 * 1000; // o índice atualiza 1×/dia; 1h de cache é suficiente

export interface FngReading {
  value: number;
  /** classificação oficial (ex.: "Extreme Fear") */
  label: string;
  fetchedAt: number;
  /** valores diários do índice (mais antigo → mais recente, máx 35) — evolução 7/14/30d (auditoria C) */
  history?: number[];
}

export async function cachedFng(force = false): Promise<FngReading | null> {
  const key = "cache:fng";
  const stored = await kvGet<{ data: FngReading; fetchedAt: number }>(key).catch(() => undefined);
  if (!force && stored && Date.now() - stored.fetchedAt < TTL_MS) return stored.data;
  try {
    const res = await fetch(URL_FNG, { cache: "no-store" });
    if (!res.ok) throw new Error(`F&G HTTP ${res.status}`);
    const j = (await res.json()) as { data?: { value?: string; value_classification?: string }[] };
    const arr = j.data ?? [];
    const v = arr[0]?.value;
    const value = v !== undefined ? Number.parseInt(v, 10) : NaN;
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error("F&G inválido");
    // a API devolve do mais recente para o mais antigo; reordena (antigo → recente)
    const history = arr
      .map((x) => Number.parseInt(x.value ?? "", 10))
      .filter((x) => Number.isFinite(x) && x >= 0 && x <= 100)
      .reverse();
    const data: FngReading = { value, label: arr[0]?.value_classification ?? "", fetchedAt: Date.now(), history: history.length > 1 ? history : undefined };
    kvSet(key, { data, fetchedAt: data.fetchedAt }).catch(() => undefined);
    return data;
  } catch {
    return stored?.data ?? null;
  }
}
