import { getSetting, setSetting } from '../db.js';
import { bad, conflict, forbidden, str } from '../util.js';

/* ==========================================================
   Sozlamalar va DEMO ma'lumotlarni boshqarish
   ========================================================== */

export const CURRENCIES = ['UZS', 'USD', 'EUR', 'RUB'];

export const SETTING_DEFAULTS = {
  store_name: 'Mening do‘konim',
  store_address: '',
  store_phone: '',
  store_inn: '',
  receipt_footer: 'Xaridingiz uchun rahmat!',
  currency: 'UZS',
};

export function getSettings(db) {
  const out = {};
  Object.entries(SETTING_DEFAULTS).forEach(([k, v]) => { out[k] = getSetting(db, k, v); });
  return out;
}

export function saveSettings(db, d) {
  const limits = { store_name: 80, store_address: 200, store_phone: 40, store_inn: 30, receipt_footer: 200 };
  if ('store_name' in d && !str(d.store_name, 80)) throw bad('Do‘kon nomini kiriting', 'store_name');
  if ('currency' in d && !CURRENCIES.includes(d.currency)) throw bad('Valyuta noto‘g‘ri', 'currency');
  Object.keys(SETTING_DEFAULTS).forEach((k) => {
    if (!(k in d)) return;
    setSetting(db, k, k === 'currency' ? d.currency : str(d[k], limits[k]));
  });
  return getSettings(db);
}

/* ---------- Demo ---------- */

/**
 * Hujjat (nakladnoy, sotuv, chegirma) demo yoki haqiqiyligi — MAHSULOTLARIDAN aniqlanadi.
 * Demo va haqiqiy mahsulotni bitta hujjatda aralashtirib bo'lmaydi (aks holda demo o'chirilganda
 * haqiqiy hujjat buziladi).
 */
export function demoFlag(db, productIds) {
  const ids = [...new Set((productIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0))];
  if (!ids.length) return 0;
  const rows = db.prepare(`SELECT DISTINCT is_demo FROM products WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
  if (rows.length > 1) {
    throw bad('Demo va haqiqiy mahsulotlarni bitta hujjatda aralashtirib bo‘lmaydi. Faqat bir turini tanlang yoki avval demo ma’lumotlarni o‘chiring');
  }
  return rows[0]?.is_demo ? 1 : 0;
}

const DEMO_TABLES = [
  ['users', 'Foydalanuvchilar'],
  ['suppliers', 'Yetkazib beruvchilar'],
  ['products', 'Mahsulotlar'],
  ['receipts', 'Kirim nakladnoylari'],
  ['sales', 'Sotuvlar'],
  ['returns', 'Qaytarishlar'],
  ['stock_movements', 'Ombor harakatlari'],
  ['batches', 'Partiyalar'],
  ['promotions', 'Chegirmalar'],
];

export function demoStatus(db) {
  const counts = {};
  let total = 0;
  DEMO_TABLES.forEach(([t]) => {
    counts[t] = db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE is_demo=1`).get().n;
    total += counts[t];
  });
  const real = {
    products: db.prepare('SELECT COUNT(*) n FROM products WHERE is_demo=0').get().n,
    sales: db.prepare('SELECT COUNT(*) n FROM sales WHERE is_demo=0').get().n,
    admins: db.prepare(`SELECT COUNT(*) n FROM users WHERE is_demo=0 AND role='admin' AND status='faol'`).get().n,
  };
  return { has_demo: total > 0, counts, labels: Object.fromEntries(DEMO_TABLES), real };
}

/**
 * Barcha demo ma'lumotlarni o'chirish. Xavfsizlik:
 * - bajaruvchi DEMO foydalanuvchi bo'lmasligi kerak;
 * - kamida bitta haqiqiy faol administrator bo'lishi shart (demo loginlar ham o'chadi).
 */
export function purgeDemo(ctx) {
  const { db } = ctx;
  if (ctx.user?.is_demo) {
    throw forbidden('Demo ma’lumotlarni demo akkaunt bilan o‘chirib bo‘lmaydi. Avval o‘zingizning administrator akkauntingizni yarating va shu akkaunt bilan kiring');
  }
  const admins = db.prepare(`SELECT COUNT(*) n FROM users WHERE is_demo=0 AND role='admin' AND status='faol'`).get().n;
  if (!admins) throw conflict('Avval haqiqiy administrator akkauntini yarating');

  return db.transaction(() => {
    const before = demoStatus(db).counts;
    db.prepare('DELETE FROM promotions WHERE is_demo=1').run();
    db.prepare('DELETE FROM sales WHERE is_demo=1').run(); // sale_items, allocations, payments, returns — CASCADE
    db.prepare('DELETE FROM stock_movements WHERE is_demo=1').run();
    db.prepare('DELETE FROM batches WHERE is_demo=1').run();
    db.prepare('DELETE FROM receipts WHERE is_demo=1').run(); // receipt_items — CASCADE
    db.prepare('DELETE FROM products WHERE is_demo=1').run();

    // Haqiqiy yozuvlardagi demo yetkazib beruvchi/foydalanuvchi havolalarini uzamiz
    db.prepare('UPDATE products SET supplier_id=NULL WHERE supplier_id IN (SELECT id FROM suppliers WHERE is_demo=1)').run();
    db.prepare('UPDATE receipts SET supplier_id=NULL WHERE supplier_id IN (SELECT id FROM suppliers WHERE is_demo=1)').run();
    db.prepare('DELETE FROM suppliers WHERE is_demo=1').run();
    const demoUsers = '(SELECT id FROM users WHERE is_demo=1)';
    db.prepare(`UPDATE receipts SET created_by=NULL WHERE created_by IN ${demoUsers}`).run();
    db.prepare(`UPDATE receipts SET confirmed_by=NULL WHERE confirmed_by IN ${demoUsers}`).run();
    db.prepare(`UPDATE sales SET seller_id=NULL WHERE seller_id IN ${demoUsers}`).run();
    db.prepare(`UPDATE stock_movements SET user_id=NULL WHERE user_id IN ${demoUsers}`).run();
    db.prepare(`UPDATE returns SET user_id=NULL WHERE user_id IN ${demoUsers}`).run();
    db.prepare(`UPDATE promotions SET created_by=NULL WHERE created_by IN ${demoUsers}`).run();
    db.prepare(`UPDATE promotions SET decided_by=NULL WHERE decided_by IN ${demoUsers}`).run();
    db.prepare('DELETE FROM users WHERE is_demo=1').run();
    db.prepare('DELETE FROM idempotency').run();
    setSetting(db, 'demo_seeded', '0');
    return { deleted: before };
  })();
}
