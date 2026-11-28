import { bad, isDate as isDay } from './util.js';

/* Kiruvchi ma'lumotlarni tekshirish yordamchilari (o'zbekcha xabarlar bilan). */

export const INT_UNITS = ['dona', 'quti', 'paket', 'juft'];
export const isIntUnit = (unit) => INT_UNITS.includes(unit);

/** Son: num(v, 'Narx', { min: 0, max: 1e9, int: true, optional: true, def: 0 }) */
export function num(v, label, { min = -Infinity, max = Infinity, int = false, optional = false, def = null } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return def;
    throw bad(`${label} kiritilmagan`);
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw bad(`${label} noto‘g‘ri`);
  if (int && !Number.isInteger(n)) throw bad(`${label} butun son bo‘lishi kerak`);
  if (n < min) throw bad(`${label} ${min} dan kichik bo‘lmasligi kerak`);
  if (n > max) throw bad(`${label} ${max} dan oshmasligi kerak`);
  return n;
}

/** Sana (YYYY-MM-DD) yoki null */
export function day(v, label, { required = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw bad(`${label} kiritilmagan`);
    return null;
  }
  if (!isDay(String(v))) throw bad(`${label} noto‘g‘ri (YYYY-MM-DD ko‘rinishida bo‘lsin)`);
  return String(v);
}

export function pick(v, list, label, def) {
  const value = v === undefined || v === null || v === '' ? def : v;
  if (!list.includes(value)) throw bad(`${label} noto‘g‘ri`);
  return value;
}

/** Miqdor: dona/quti/paket/juft — butun; kg/litr/metr — 3 xonagacha */
export function qtyFor(unit, v, label) {
  const n = num(v, label, { min: 0.001, max: 1e7 });
  if (isIntUnit(unit) && !Number.isInteger(n)) throw bad(`${label} (${unit}) butun son bo‘lishi kerak`);
  return Math.round(n * 1000) / 1000;
}
