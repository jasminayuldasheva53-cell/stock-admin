import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { get, post, setToken, getToken } from './api';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [perms, setPerms] = useState([]);
  const [ready, setReady] = useState(false);

  const logout = useCallback(() => { setToken(''); setUser(null); setPerms([]); }, []);
  useEffect(() => {
    window.addEventListener('sklad-logout', logout);
    if (!getToken()) { setReady(true); return () => window.removeEventListener('sklad-logout', logout); }
    get('/auth/me').then((r) => { setUser(r.user); setPerms(r.permissions); }).catch(logout).finally(() => setReady(true));
    return () => window.removeEventListener('sklad-logout', logout);
  }, [logout]);

  const login = async (email, password) => {
    const r = await post('/auth/login', { email, password });
    setToken(r.token); setUser(r.user); setPerms(r.permissions);
  };
  const can = (p) => perms.includes(p);
  return <Ctx.Provider value={{ user, setUser, perms, can, ready, login, logout }}>{children}</Ctx.Provider>;
}

const MetaCtx = createContext(null);
export const useMeta = () => useContext(MetaCtx);
export function MetaProvider({ children }) {
  const [meta, setMeta] = useState(null);
  const reload = useCallback(() => get('/meta').then(setMeta), []);
  useEffect(() => { reload(); }, [reload]);
  if (!meta) return <div className="p-10 text-center text-slate-500">Yuklanmoqda…</div>;
  return <MetaCtx.Provider value={{ ...meta, reload }}>{children}</MetaCtx.Provider>;
}
