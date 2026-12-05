const KEY = 'sklad-token';
const API_URL = import.meta.env.VITE_API_URL || '';

export const getToken = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setToken = (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* */ } };
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export class ApiError extends Error {
  constructor(status, message, field) { super(message); this.status = status; this.field = field; }
}

/** Barcha so'rovlar shu yerdan: token, xatolar, Idempotency-Key */
export async function api(method, path, body, { key, raw } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {  // <--- BU QATOR O'ZGARTIRILDI
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Serverga ulanib bo‘lmadi. Internet yoki server holatini tekshiring');
  }
  if (raw && res.ok) return res;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('sklad-logout'));
    throw new ApiError(res.status, data?.error || `Xatolik (${res.status})`, data?.field);
  }
  return data;
}
export const get = (p) => api('GET', p);
export const post = (p, b = {}, o) => api('POST', p, b, o);
export const put = (p, b = {}) => api('PUT', p, b);
export const del = (p) => api('DELETE', p);
export const qs = (o) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null && v !== false)).toString();
  return s ? `?${s}` : '';
};