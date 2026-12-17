/**
 * Persistência local estruturada em IndexedDB (nenhum dado pessoal sai do dispositivo).
 * - O banco NUNCA é apagado em upgrades: `onupgradeneeded` só cria stores ausentes.
 * - Backup/restauração em JSON versionado.
 */
import { validateTransactions } from "./portfolio";
import { DEFAULT_SETTINGS, type Goal, type JournalEntry, type ReserveEntry, type Settings, type Transaction } from "./types";

const DB_NAME = "btc-acumula";
const STORE = "kv";
const VERSION = 1;

export interface AppData {
  transactions: Transaction[];
  reserve: ReserveEntry[];
  journal: JournalEntry[];
  goals: Goal[];
  settings: Settings;
}

export const emptyData = (): AppData => ({
  transactions: [],
  reserve: [],
  journal: [],
  goals: [],
  settings: DEFAULT_SETTINGS,
});

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const kvGet = <T>(key: string) => tx<T | undefined>("readonly", (s) => s.get(key) as IDBRequest<T | undefined>);
export const kvSet = (key: string, value: unknown) => tx("readwrite", (s) => s.put(value, key));
export const kvClear = () => tx("readwrite", (s) => s.clear());

export type DataKey = keyof AppData;

export async function saveKey<K extends DataKey>(key: K, value: AppData[K]): Promise<void> {
  await kvSet(key, value);
}

export async function loadAll(): Promise<AppData> {
  const base = emptyData();
  const [transactions, reserve, journal, goals, settings] = await Promise.all([
    kvGet<Transaction[]>("transactions"),
    kvGet<ReserveEntry[]>("reserve"),
    kvGet<JournalEntry[]>("journal"),
    kvGet<Goal[]>("goals"),
    kvGet<Settings>("settings"),
  ]);
  return {
    transactions: transactions ?? base.transactions,
    reserve: reserve ?? base.reserve,
    journal: journal ?? base.journal,
    goals: goals ?? base.goals,
    settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}), notifications: { ...DEFAULT_SETTINGS.notifications, ...(settings?.notifications ?? {}) }, monitoring: { ...DEFAULT_SETTINGS.monitoring, ...(settings?.monitoring ?? {}) } },
  };
}

export async function saveAll(data: AppData): Promise<void> {
  await Promise.all((Object.keys(data) as DataKey[]).map((k) => kvSet(k, data[k])));
}

export const BACKUP_APP = "btc-acumula";

export function exportBackup(data: AppData): string {
  return JSON.stringify({ app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), data }, null, 2);
}

/** Valida e normaliza um backup. Lança Error com mensagem em português se for inválido. */
export function parseBackup(json: string): AppData {
  let obj: unknown;
  try {
    obj = JSON.parse(json);
  } catch {
    throw new Error("Arquivo inválido: não é um JSON.");
  }
  const o = obj as { app?: string; data?: Partial<AppData> };
  if (!o || o.app !== BACKUP_APP || !o.data) throw new Error("Este arquivo não é um backup do BTC ACUMULA.");
  const d = o.data;
  const arr = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);
  const transactions = arr<Transaction>(d.transactions);
  for (const t of transactions) {
    if (!t || typeof t.qty !== "number" || typeof t.brl !== "number" || !["initial", "buy", "sell"].includes(t.type) || typeof t.date !== "string")
      throw new Error("Backup contém transações inválidas.");
  }
  const err = validateTransactions(transactions);
  if (err) throw new Error(`Backup inconsistente: ${err}`);
  return {
    transactions,
    reserve: arr<ReserveEntry>(d.reserve),
    journal: arr<JournalEntry>(d.journal),
    goals: arr<Goal>(d.goals),
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) } as Settings,
  };
}
