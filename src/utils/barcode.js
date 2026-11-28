/* ==========================================================
   Shtrix-kod (EAN-13) va SKU yordamchilari.
   Bu fayl frontend ham, backend ham ishlatadi (hech qanday kutubxonasiz).
   ========================================================== */

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
// Birinchi raqamga qarab chap 6 raqamning kodlash tartibi (L yoki G)
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** 12 raqamli asosdan nazorat raqamini hisoblash */
export function ean13CheckDigit(digits12) {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(digits12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

/** 12 raqamga nazorat raqamini qo'shib, 13 raqamli kod qaytaradi */
export const withCheckDigit = (digits12) => `${digits12}${ean13CheckDigit(digits12)}`;

/** To'g'ri EAN-13 mi (13 raqam + nazorat raqami to'g'ri)? */
export const isValidEan13 = (code) =>
  /^\d{13}$/.test(code || '') && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);

/** Yangi, takrorlanmaydigan EAN-13 (478 — O'zbekiston prefiksi) */
export function generateEan13(existing = new Set(), prefix = '478') {
  let code;
  do {
    const body = prefix + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    code = withCheckDigit(body.slice(0, 12));
  } while (existing.has(code));
  return code;
}

/** Nomdan SKU: "Coca-Cola 1.5L" → "CO-001" (band bo'lsa keyingi raqam) */
export function generateSku(name = '', existing = new Set()) {
  const letters = String(name).normalize('NFD').replace(/[^a-zA-Z]/g, '').toUpperCase();
  const prefix = (letters.slice(0, 2) || 'TV').padEnd(2, 'X');
  for (let n = 1; n < 1000; n += 1) {
    const sku = `${prefix}-${String(n).padStart(3, '0')}`;
    if (!existing.has(sku)) return sku;
  }
  return `${prefix}-${Date.now().toString().slice(-4)}`;
}

/** EAN-13 ni 95 modullik "0/1" qatoriga aylantirish (1 = qora chiziq) */
export function ean13Modules(code) {
  if (!/^\d{13}$/.test(code)) return '';
  const digits = code.split('').map(Number);
  const parity = PARITY[digits[0]];
  let bits = '101';
  for (let i = 0; i < 6; i += 1) bits += parity[i] === 'L' ? L[digits[i + 1]] : G[digits[i + 1]];
  bits += '01010';
  for (let i = 7; i < 13; i += 1) bits += R[digits[i]];
  return `${bits}101`;
}
