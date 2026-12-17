const nf = (min: number, max: number, locale = "pt-BR") => new Intl.NumberFormat(locale, { minimumFractionDigits: min, maximumFractionDigits: max });

export const fmtBrl = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? "—" : `${v < 0 ? "-" : ""}R$ ${nf(digits, digits).format(Math.abs(v))}`;
export const fmtUsd = (v: number | null | undefined, digits = 2) =>
  v == null || !Number.isFinite(v) ? "—" : `${v < 0 ? "-" : ""}US$ ${nf(digits, digits, "en-US").format(Math.abs(v))}`;
export const fmtBtc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${nf(2, 8).format(v)} BTC`);
export const fmtPct = (v: number | null | undefined, digits = 2, sign = true) =>
  v == null || !Number.isFinite(v) ? "—" : `${sign && v > 0 ? "+" : ""}${nf(digits, digits).format(v)}%`;
export const fmtNum = (v: number | null | undefined, digits = 2) => (v == null || !Number.isFinite(v) ? "—" : nf(digits, digits).format(v));

export const todayIso = () => new Date().toISOString().slice(0, 10);
export const fmtDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};
export const fmtTime = (ms: number) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function timeAgo(ms: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Converte texto digitado (aceita vírgula decimal) em número. */
export function parseNum(s: string): number {
  if (!s) return NaN;
  const t = s.trim().replace(/\s/g, "");
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return Number(norm);
}
