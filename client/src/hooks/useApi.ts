import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiGet } from '../lib/api';

/** Version des données : incrémentée après chaque import ou suppression pour rafraîchir les vues. */
export const DataVersionContext = createContext<{ version: number; bump: () => void }>({ version: 0, bump: () => {} });
export const useDataVersion = () => useContext(DataVersionContext);

export interface QueryState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

export function useApi<T>(path: string | null): QueryState<T> {
  const { version } = useDataVersion();
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: Boolean(path) });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    apiGet<T>(path, ctrl.signal)
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setState({ data: null, error: e.message, loading: false });
      });
    return () => ctrl.abort();
  }, [path, version, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { ...state, reload };
}
