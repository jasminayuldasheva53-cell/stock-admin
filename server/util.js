/* ==========================================================
   Server yordamchilari: xatolar, sana (do'kon vaqt zonasi), tekshiruvlar
   ========================================================== */

export class HttpError extends Error {
  constructor(status, message, field, extra) {
    super(message);
    this.status = status;
    this.field = field;
    this.extra = extra;
  }
}
export const bad = (message, field, extra) => new HttpError(400, message, field, extra);
export const conflict = (message, field, extra) => new HttpError(409, message, field, extra);
export const notFound = (message = 'Topilmadi') => new HttpError(404, message);
export const forbidden = (message = 'Bu amal uchun ruxsat yo‘q') => new HttpError(403, message);

/** Do'kon vaqt zonasi: Toshkent UTC+5 (DST yo'q). SQLite da: date(x, '+5 hours') */
export const TZ_HOURS = 5;
export const TZ_SQL = `'+${TZ_HOURS} hours'`;

export const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
export const money = (n) => Math.round(Number(n) || 0);
export const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Do'kon vaqtidagi bugungi sana: 'YYYY-MM-DD' */
export const localDate = (d = new Date()) =>
  new Date(new Date(d).getTime() + TZ_HOURS * 3600000).toISOString().slice(0, 10);

export function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** b − a (kunlarda) */
export const daysBetween = (a, b) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Do'kon vaqtidagi sana+soat → UTC Date */
export const atLocal = (dateStr, hh = 0, mm = 0) =>
  new Date(Date.parse(`${dateStr}T00:00:00Z`) + (hh - TZ_HOURS) * 3600000 + mm * 60000);

/** Son maydonini tekshirish */
export function num(v, { field, label, min = 0, max = 1e12, int = false, required = true } = {}) {
  if ((v === undefined || v === null || v === '') && !required) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${label || field} noto‘g‘ri`, field);
  if (n < min) throw bad(`${label || field} ${min} dan kichik bo‘lmasligi kerak`, field);
  if (n > max) throw bad(`${label || field} juda katta`, field);
  if (int && !Number.isInteger(n)) throw bad(`${label || field} butun son bo‘lishi kerak`, field);
  return n;
}

/** Matnni qidiruv/solishtirish uchun normallashtirish (o‘zbekcha apostroflar) */
export const normalizeText = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[‘’ʻʼ`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

export const WHOLE_UNITS = ['dona', 'quti', 'paket'];
export const UNITS = ['dona', 'kg', 'litr', 'quti', 'paket'];
