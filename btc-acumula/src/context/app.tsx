"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { emptyData, kvClear, loadAll, saveAll, saveKey, type AppData, type DataKey } from "@/lib/storage";

interface AppCtx {
  data: AppData;
  ready: boolean;
  error: string | null;
  update: <K extends DataKey>(key: K, value: AppData[K] | ((prev: AppData[K]) => AppData[K])) => void;
  replaceAll: (d: AppData) => Promise<void>;
  clearAll: () => Promise<void>;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(emptyData());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef(data);

  useEffect(() => {
    let alive = true;
    loadAll()
      .then((d) => {
        if (!alive) return;
        ref.current = d;
        setData(d);
        setReady(true);
        navigator.storage?.persist?.().catch(() => undefined);
      })
      .catch((e) => {
        setError(`Não foi possível acessar o armazenamento local: ${e?.message ?? e}`);
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = data.settings.theme;
  }, [data.settings.theme]);

  const update = useCallback<AppCtx["update"]>((key, value) => {
    const prev = ref.current[key];
    const nextVal = typeof value === "function" ? (value as (p: typeof prev) => typeof prev)(prev) : value;
    const next = { ...ref.current, [key]: nextVal };
    ref.current = next;
    setData(next);
    saveKey(key, nextVal as never).catch((e) => setError(`Falha ao salvar: ${e?.message ?? e}`));
  }, []);

  const replaceAll = useCallback(async (d: AppData) => {
    await saveAll(d);
    ref.current = d;
    setData(d);
  }, []);

  const clearAll = useCallback(async () => {
    await kvClear();
    const d = emptyData();
    ref.current = d;
    setData(d);
  }, []);

  return <Ctx.Provider value={{ data, ready, error, update, replaceAll, clearAll }}>{children}</Ctx.Provider>;
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp fora do AppProvider");
  return c;
}
