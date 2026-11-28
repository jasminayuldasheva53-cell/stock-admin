import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

/** Ma'lumot yuklash: { data, loading, error, reload } */
export function useApi(fn, deps = []) {
  const [state, set] = useState({ data: null, loading: true, error: '' });
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = ++seq.current;
    set((s) => ({ ...s, loading: true, error: '' }));
    Promise.resolve(fn())
      .then((data) => n === seq.current && set({ data, loading: false, error: '' }))
      .catch((e) => n === seq.current && set({ data: null, loading: false, error: e.message }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

/** Saqlash tugmasi uchun: ikki marta bosishdan himoya + xato toast */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (fn, okMsg) => {
    if (busy) return undefined;
    setBusy(true);
    try {
      const r = await fn();
      if (okMsg) toast.success(okMsg);
      return r;
    } catch (e) {
      toast.error(e.message);
      throw e;
    } finally {
      setBusy(false);
    }
  }, [busy]);
  return [run, busy];
}
export const useDebounced = (v, ms = 250) => {
  const [x, setX] = useState(v);
  useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return x;
};
