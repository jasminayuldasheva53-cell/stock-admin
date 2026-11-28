import { generateEan13, generateSku, isValidEan13 } from '../../src/utils/barcode.js';
import { UNITS, bad, conflict, daysBetween, money, normalizeText, notFound, num, round3, str } from '../util.js';
import { createAndConfirmReceipt } from './receipts.js';

/* ==========================================================
   Mahsulotlar: ro'yxat (qoldiq/muddat bilan), yaratish, tahrirlash, arxivlash
   ========================================================== */

export const SHELF_MODES = ['muddat', 'kafolat', 'yoq'];
export const STORAGE = ['xona', 'muzlatgich', 'muzlatilgan'];

/** Kategoriya turiga qarab standart saqlash rejimi */
export const defaultShelfMode = (kind) =>
  ['meva', 'sabzavot', 'oziq-ovqat', 'ichimlik'].includes(kind) ? 'muddat' : kind === 'kiyim' ? 'kafolat' : 'yoq';

const LIST_SQL = `
SELECT p.*, c.name AS category_name, c.kind AS category_kind, c.tone AS category_tone, s.name AS supplier_name,
  COALESCE(b.qty,0) AS stock,
  COALESCE(b.sellable,0) AS sellable,
  COALESCE(b.expired,0) AS expired_qty,
  COALESCE(b.quarantine,0) AS quarantine_qty,
  COALESCE(b.value,0) AS stock_value,
  b.next_expiry AS next_expiry,
  COALESCE(b.batches,0) AS batches_count
FROM products p
JOIN categories c ON c.id = p.category_id
LEFT JOIN suppliers s ON s.id = p.supplier_id
LEFT JOIN (
  SELECT product_id,
    SUM(qty_remaining) AS qty,
    SUM(CASE WHEN status='faol' AND (expiry_date IS NULL OR expiry_date >= @today) THEN qty_remaining ELSE 0 END) AS sellable,
    SUM(CASE WHEN expiry_date IS NOT NULL AND expiry_date < @today THEN qty_remaining ELSE 0 END) AS expired,
    SUM(CASE WHEN status='tekshiruv' THEN qty_remaining ELSE 0 END) AS quarantine,
    SUM(qty_remaining * cost_price) AS value,
    MIN(CASE WHEN expiry_date IS NOT NULL AND expiry_date >= @today THEN expiry_date END) AS next_expiry,
    COUNT(*) AS batches
  FROM batches WHERE qty_remaining > 0 GROUP BY product_id
) b ON b.product_id = p.id
`;

export function enrichProduct(row, today) {
  const stock = round3(row.stock);
  const stock_status = stock <= 0 ? 'tugagan' : stock <= row.min_stock ? 'kam' : 'yetarli';
  const days_left = row.next_expiry ? daysBetween(today, row.next_expiry) : null;
  let expiry_state = 'yoq';
  if (row.shelf_mode === 'muddat') {
    if (row.expired_qty > 0) expiry_state = 'otgan';
    else if (days_left === null) expiry_state = 'belgilanmagan';
    else if (days_left <= row.warn_days) expiry_state = 'yaqin';
    else expiry_state = 'yaxshi';
  }
  return {
    ...row,
    stock,
    sellable: round3(row.sellable),
    expired_qty: round3(row.expired_qty),
    quarantine_qty: round3(row.quarantine_qty),
    stock_value: money(row.stock_value),
    stock_status,
    days_left,
    expiry_state,
  };
}

export function listProducts(db, today, f = {}) {
  let rows = db
    .prepare(`${LIST_SQL} WHERE p.archived = @archived ORDER BY p.name COLLATE NOCASE`)
    .all({ today, archived: f.archived ? 1 : 0 })
    .map((r) => enrichProduct(r, today));

  if (f.q) {
    const q = normalizeText(f.q);
    rows = rows.filter((p) => [p.name, p.sku, p.barcode, p.location].some((v) => normalizeText(v).includes(q)));
  }
  if (f.category_id) rows = rows.filter((p) => p.category_id === Number(f.category_id));
  if (f.supplier_id) rows = rows.filter((p) => p.supplier_id === Number(f.supplier_id));
  if (f.kind) rows = rows.filter((p) => p.category_kind === f.kind);
  if (f.status) rows = rows.filter((p) => p.stock_status === f.status);
  if (f.expiry) rows = rows.filter((p) => p.expiry_state === f.expiry);
  return rows;
}

export function getProduct(db, today, id) {
  const row = db.prepare(`${LIST_SQL} WHERE p.id = @id`).get({ today, id: Number(id) });
  if (!row) throw notFound('Mahsulot topilmadi');
  const product = enrichProduct(row, today);
  product.batches = db
    .prepare(
      `SELECT * FROM batches WHERE product_id=? AND qty_remaining>0
       ORDER BY expiry_date IS NULL, expiry_date, received_at, id`,
    )
    .all(product.id)
    .map((b) => ({
      ...b,
      days_left: b.expiry_date ? daysBetween(today, b.expiry_date) : null,
      expired: Boolean(b.expiry_date && b.expiry_date < today),
    }));
  product.movements = db
    .prepare(`SELECT * FROM stock_movements WHERE product_id=? ORDER BY date DESC, id DESC LIMIT 30`)
    .all(product.id);
  product.promotion =
    db.prepare(`SELECT * FROM promotions WHERE product_id=? AND status IN ('taklif','tasdiqlangan') ORDER BY id DESC LIMIT 1`).get(product.id) || null;
  return product;
}

/** POS uchun: shtrix-kod yoki SKU bo'yicha aniq topish, bo'lmasa nom bo'yicha qidirish */
export function lookupProducts(db, today, code) {
  const c = String(code || '').trim();
  if (!c) return { exact: null, matches: [] };
  const all = listProducts(db, today);
  const exact = all.find((p) => p.barcode === c || p.sku.toLowerCase() === c.toLowerCase()) || null;
  if (exact) return { exact, matches: [exact] };
  const q = normalizeText(c);
  return { exact: null, matches: all.filter((p) => normalizeText(p.name).includes(q)).slice(0, 12) };
}

/** Yangi SKU va EAN-13 taklif qilish (band bo'lmagan) */
export function suggestCodes(db, name) {
  const skus = new Set(db.prepare('SELECT sku FROM products').all().map((r) => r.sku.toUpperCase()));
  const codes = new Set(db.prepare('SELECT barcode FROM products WHERE barcode IS NOT NULL').all().map((r) => r.barcode));
  return { sku: generateSku(name || '', skus), barcode: generateEan13(codes) };
}

/** Forma ma'lumotlarini tekshirish va tozalash */
function clean(db, d, currentId = null) {
  const name = str(d.name, 120);
  if (!name) throw bad('Mahsulot nomini kiriting', 'name');

  const category = db.prepare('SELECT * FROM categories WHERE id=?').get(Number(d.category_id));
  if (!category) throw bad('Kategoriyani tanlang', 'category_id');

  let sku = str(d.sku, 40).toUpperCase();
  if (!sku) {
    const skus = new Set(db.prepare('SELECT sku FROM products').all().map((r) => r.sku.toUpperCase()));
    sku = generateSku(name, skus);
  }
  if (!/^[A-Z0-9][A-Z0-9._\-/]*$/.test(sku)) throw bad('SKU faqat lotin harflari, raqam va - . _ / belgilaridan iborat bo‘lsin', 'sku');
  if (db.prepare('SELECT id FROM products WHERE sku=? COLLATE NOCASE AND id IS NOT ?').get(sku, currentId)) {
    throw conflict(`"${sku}" SKU allaqachon mavjud`, 'sku');
  }

  let barcode = str(d.barcode, 14);
  if (!barcode && d.auto_barcode !== false) {
    const codes = new Set(db.prepare('SELECT barcode FROM products WHERE barcode IS NOT NULL').all().map((r) => r.barcode));
    barcode = generateEan13(codes);
  }
  if (barcode) {
    if (!/^\d{8}$|^\d{12,14}$/.test(barcode)) throw bad('Shtrix-kod 8, 12, 13 yoki 14 ta raqamdan iborat bo‘lsin', 'barcode');
    if (barcode.length === 13 && !isValidEan13(barcode)) throw bad('EAN-13 nazorat raqami noto‘g‘ri', 'barcode');
    if (db.prepare('SELECT id FROM products WHERE barcode=? AND id IS NOT ?').get(barcode, currentId)) {
      throw conflict(`"${barcode}" shtrix-kodi boshqa mahsulotda mavjud`, 'barcode');
    }
  }

  const unit = d.unit || 'dona';
  if (!UNITS.includes(unit)) throw bad('O‘lchov birligi noto‘g‘ri', 'unit');

  let supplier_id = null;
  if (d.supplier_id) {
    if (!db.prepare('SELECT id FROM suppliers WHERE id=?').get(Number(d.supplier_id))) throw bad('Yetkazib beruvchi topilmadi', 'supplier_id');
    supplier_id = Number(d.supplier_id);
  }

  const shelf_mode = d.shelf_mode || defaultShelfMode(category.kind);
  if (!SHELF_MODES.includes(shelf_mode)) throw bad('Muddat rejimi noto‘g‘ri', 'shelf_mode');
  const storage_temp = d.storage_temp || 'xona';
  if (!STORAGE.includes(storage_temp)) throw bad('Saqlash sharoiti noto‘g‘ri', 'storage_temp');

  const image = String(d.image ?? '').trim();
  if (image.length > 1_500_000) throw bad('Rasm juda katta (1 MB dan kichik bo‘lsin)', 'image');

  return {
    name,
    sku,
    barcode: barcode || null,
    category_id: category.id,
    supplier_id,
    cost_price: money(num(d.cost_price ?? 0, { field: 'cost_price', label: 'Kelish narxi', int: false })),
    sell_price: money(num(d.sell_price ?? 0, { field: 'sell_price', label: 'Sotish narxi' })),
    unit,
    min_stock: round3(num(d.min_stock ?? 0, { field: 'min_stock', label: 'Minimal qoldiq' })),
    location: str(d.location, 60),
    image,
    shelf_mode,
    storage_temp,
    warn_days: num(d.warn_days ?? 7, { field: 'warn_days', label: 'Ogohlantirish kuni', max: 365, int: true }),
    warranty_note: str(d.warranty_note, 300),
    storage_note: str(d.storage_note, 300),
  };
}

const COLS = [
  'name', 'sku', 'barcode', 'category_id', 'supplier_id', 'cost_price', 'sell_price', 'unit', 'min_stock',
  'location', 'image', 'shelf_mode', 'storage_temp', 'warn_days', 'warranty_note', 'storage_note',
];

/**
 * Yangi mahsulot. `opening` berilsa (qty > 0), boshlang'ich qoldiq uchun alohida
 * TASDIQLANGAN nakladnoy ("boshlang'ich") yaratiladi — qoldiq faqat kirim hujjati orqali oshadi.
 */
export function createProduct(ctx, d) {
  const { db } = ctx;
  return db.transaction(() => {
    const p = clean(db, d);
    const info = db
      .prepare(`INSERT INTO products(${COLS.join(',')},is_demo,created_at) VALUES(${COLS.map(() => '?').join(',')},?,?)`)
      .run(...COLS.map((c) => p[c]), ctx.demo ? 1 : 0, ctx.nowIso);
    const id = Number(info.lastInsertRowid);

    const opening = d.opening;
    let receipt = null;
    if (opening && Number(opening.quantity) > 0) {
      receipt = createAndConfirmReceipt(
        ctx,
        {
          supplier_id: p.supplier_id,
          kind: 'boshlangich',
          note: 'Boshlang‘ich qoldiq',
          items: [
            {
              product_id: id,
              quantity: opening.quantity,
              cost_price: opening.cost_price ?? p.cost_price,
              batch_no: opening.batch_no,
              produced_at: opening.produced_at,
              expiry_date: opening.expiry_date,
              expiry_source: opening.expiry_source,
            },
          ],
        },
      );
    }
    const warnings = [];
    if (p.sell_price < p.cost_price) warnings.push('Sotish narxi kelish narxidan past');
    return { product: getProduct(db, ctx.today, id), receipt, warnings };
  })();
}

export function updateProduct(ctx, id, d) {
  const { db } = ctx;
  const existing = db.prepare('SELECT * FROM products WHERE id=?').get(Number(id));
  if (!existing) throw notFound('Mahsulot topilmadi');
  const p = clean(db, { ...existing, ...d }, existing.id);
  db.prepare(`UPDATE products SET ${COLS.map((c) => `${c}=?`).join(',')} WHERE id=?`).run(...COLS.map((c) => p[c]), existing.id);
  const warnings = p.sell_price < p.cost_price ? ['Sotish narxi kelish narxidan past'] : [];
  return { product: getProduct(db, ctx.today, existing.id), warnings };
}

/** Tarixi bo'lmasa to'liq o'chiriladi, aks holda arxivlanadi (tarix saqlanadi) */
export function deleteProduct(ctx, id) {
  const { db } = ctx;
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(Number(id));
  if (!p) throw notFound('Mahsulot topilmadi');
  const stock = db.prepare('SELECT COALESCE(SUM(qty_remaining),0) q FROM batches WHERE product_id=?').get(p.id).q;
  if (stock > 0) throw conflict(`Omborda ${round3(stock)} ${p.unit} qoldiq bor. Avval hisobdan chiqaring yoki soting`);
  const used =
    db.prepare('SELECT 1 FROM stock_movements WHERE product_id=? LIMIT 1').get(p.id) ||
    db.prepare('SELECT 1 FROM sale_items WHERE product_id=? LIMIT 1').get(p.id) ||
    db.prepare('SELECT 1 FROM receipt_items WHERE product_id=? LIMIT 1').get(p.id);
  if (!used) {
    db.prepare('DELETE FROM promotions WHERE product_id=?').run(p.id);
    db.prepare('DELETE FROM products WHERE id=?').run(p.id);
    return { id: p.id, archived: false };
  }
  db.prepare('UPDATE products SET archived=1 WHERE id=?').run(p.id);
  return { id: p.id, archived: true };
}

export const restoreProduct = (ctx, id) => {
  ctx.db.prepare('UPDATE products SET archived=0 WHERE id=?').run(Number(id));
  return getProduct(ctx.db, ctx.today, id);
};
