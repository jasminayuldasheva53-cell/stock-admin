import { WHOLE_UNITS, bad, conflict, daysBetween, isDate, money, notFound, round3, str } from '../util.js';
import { docCode, logMovement } from './common.js';

/* ==========================================================
   Kirim nakladnoylari.
   qoralama → tasdiqlangan | bekor
   Ombor qoldig'i FAQAT tasdiqlash paytida oshadi (har bir qator = bitta partiya).
   Tasdiqlash qayta bosilsa — qoldiq ikki marta oshmaydi (status tekshiriladi).
   ========================================================== */

export const EXPIRY_SOURCES = ['ishlab_chiqaruvchi', 'ai_tasdiqlangan', 'yoq', 'belgilanmagan'];

function cleanItem(db, it, i) {
  const at = `items.${i}`;
  const product = db.prepare('SELECT * FROM products WHERE id=? AND archived=0').get(Number(it.product_id));
  if (!product) throw bad(`${i + 1}-qator: mahsulot topilmadi`, `${at}.product_id`);

  const quantity = round3(Number(it.quantity));
  if (!(quantity > 0)) throw bad(`${i + 1}-qator (${product.name}): miqdorni kiriting`, `${at}.quantity`);
  if (WHOLE_UNITS.includes(product.unit) && !Number.isInteger(quantity)) {
    throw bad(`${i + 1}-qator (${product.name}): "${product.unit}" butun sonda kiritiladi`, `${at}.quantity`);
  }

  const cost = money(it.cost_price ?? product.cost_price);
  if (cost < 0) throw bad(`${i + 1}-qator: xarid narxi noto‘g‘ri`, `${at}.cost_price`);

  const expiry = it.expiry_date ? String(it.expiry_date) : null;
  if (expiry && !isDate(expiry)) throw bad(`${i + 1}-qator: yaroqlilik sanasi noto‘g‘ri`, `${at}.expiry_date`);
  const produced = it.produced_at ? String(it.produced_at) : null;
  if (produced && !isDate(produced)) throw bad(`${i + 1}-qator: ishlab chiqarilgan sana noto‘g‘ri`, `${at}.produced_at`);
  if (produced && expiry && expiry < produced) throw bad(`${i + 1}-qator: yaroqlilik muddati ishlab chiqarilgandan oldin bo‘lishi mumkin emas`, `${at}.expiry_date`);

  // Manba: AI taxmini ishlab chiqaruvchi muddati bilan ARALASHTIRILMAYDI
  let source = it.expiry_source;
  if (!expiry) source = source === 'yoq' ? 'yoq' : 'belgilanmagan';
  else if (!['ishlab_chiqaruvchi', 'ai_tasdiqlangan'].includes(source)) source = 'ishlab_chiqaruvchi';

  return {
    product,
    product_id: product.id,
    quantity,
    cost_price: cost,
    batch_no: str(it.batch_no, 40),
    produced_at: produced,
    expiry_date: expiry,
    expiry_source: source,
    storage_temp: ['xona', 'muzlatgich', 'muzlatilgan'].includes(it.storage_temp) ? it.storage_temp : product.storage_temp,
  };
}

function cleanHeader(db, d) {
  let supplier_id = null;
  if (d.supplier_id) {
    if (!db.prepare('SELECT id FROM suppliers WHERE id=?').get(Number(d.supplier_id))) throw bad('Yetkazib beruvchi topilmadi', 'supplier_id');
    supplier_id = Number(d.supplier_id);
  }
  if (d.doc_date && !isDate(d.doc_date)) throw bad('Hujjat sanasi noto‘g‘ri', 'doc_date');
  return { supplier_id, note: str(d.note, 500) };
}

const insertItems = (db, receiptId, items) => {
  const ins = db.prepare(
    `INSERT INTO receipt_items(receipt_id,product_id,quantity,cost_price,batch_no,produced_at,expiry_date,expiry_source,storage_temp)
     VALUES(?,?,?,?,?,?,?,?,?)`,
  );
  items.forEach((it) => ins.run(receiptId, it.product_id, it.quantity, it.cost_price, it.batch_no, it.produced_at, it.expiry_date, it.expiry_source, it.storage_temp));
};

const totalOf = (items) => items.reduce((s, it) => s + money(it.quantity * it.cost_price), 0);

export function getReceipt(db, id) {
  const r = db
    .prepare(
      `SELECT r.*, s.name AS supplier_name, s.phone AS supplier_phone, u.name AS created_by_name, cu.name AS confirmed_by_name
       FROM receipts r
       LEFT JOIN suppliers s ON s.id=r.supplier_id
       LEFT JOIN users u ON u.id=r.created_by
       LEFT JOIN users cu ON cu.id=r.confirmed_by
       WHERE r.id=?`,
    )
    .get(Number(id));
  if (!r) throw notFound('Nakladnoy topilmadi');
  r.items = db
    .prepare(
      `SELECT ri.*, p.name AS product_name, p.sku, p.barcode, p.unit, p.shelf_mode, ri.quantity*ri.cost_price AS line_total
       FROM receipt_items ri JOIN products p ON p.id=ri.product_id WHERE ri.receipt_id=? ORDER BY ri.id`,
    )
    .all(r.id)
    .map((x) => ({ ...x, line_total: money(x.line_total) }));
  return r;
}

export function listReceipts(db, f = {}) {
  const where = [];
  const args = {};
  if (f.status) { where.push('r.status=@status'); args.status = f.status; }
  if (f.supplier_id) { where.push('r.supplier_id=@supplier_id'); args.supplier_id = Number(f.supplier_id); }
  if (f.from) { where.push('r.doc_date>=@from'); args.from = f.from; }
  if (f.to) { where.push('r.doc_date<=@to'); args.to = f.to; }
  if (f.q) { where.push('(r.code LIKE @q OR s.name LIKE @q)'); args.q = `%${f.q}%`; }
  return db
    .prepare(
      `SELECT r.*, s.name AS supplier_name, u.name AS created_by_name,
         (SELECT COUNT(*) FROM receipt_items WHERE receipt_id=r.id) AS items_count
       FROM receipts r LEFT JOIN suppliers s ON s.id=r.supplier_id LEFT JOIN users u ON u.id=r.created_by
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY r.doc_date DESC, r.id DESC`,
    )
    .all(args);
}

/** Qoralama nakladnoy yaratish */
export function createReceipt(ctx, d) {
  const { db } = ctx;
  return db.transaction(() => {
    const head = cleanHeader(db, d);
    const items = (Array.isArray(d.items) ? d.items : []).map((it, i) => cleanItem(db, it, i));
    if (!items.length) throw bad('Kamida bitta mahsulot qo‘shing', 'items');

    const info = db
      .prepare(`INSERT INTO receipts(supplier_id,doc_date,status,kind,note,total,created_by,created_at,is_demo) VALUES(?,?,?,?,?,?,?,?,?)`)
      .run(head.supplier_id, d.doc_date || ctx.today, 'qoralama', d.kind === 'boshlangich' ? 'boshlangich' : 'xarid', head.note, totalOf(items), ctx.user?.id ?? null, ctx.nowIso, ctx.demo ? 1 : 0);
    const id = Number(info.lastInsertRowid);
    db.prepare('UPDATE receipts SET code=? WHERE id=?').run(docCode('KN', id), id);
    insertItems(db, id, items);
    return getReceipt(db, id);
  })();
}

/** Faqat qoralamani tahrirlash mumkin */
export function updateReceipt(ctx, id, d) {
  const { db } = ctx;
  return db.transaction(() => {
    const r = db.prepare('SELECT * FROM receipts WHERE id=?').get(Number(id));
    if (!r) throw notFound('Nakladnoy topilmadi');
    if (r.status !== 'qoralama') throw conflict('Tasdiqlangan nakladnoyni tahrirlab bo‘lmaydi');

    const head = cleanHeader(db, d);
    const items = (Array.isArray(d.items) ? d.items : []).map((it, i) => cleanItem(db, it, i));
    if (!items.length) throw bad('Kamida bitta mahsulot qo‘shing', 'items');

    db.prepare('UPDATE receipts SET supplier_id=?, doc_date=?, note=?, total=? WHERE id=?').run(head.supplier_id, d.doc_date || r.doc_date, head.note, totalOf(items), r.id);
    db.prepare('DELETE FROM receipt_items WHERE receipt_id=?').run(r.id);
    insertItems(db, r.id, items);
    return getReceipt(db, r.id);
  })();
}

/**
 * Tasdiqlash: har bir qator uchun partiya ochiladi va qoldiq oshadi.
 * Qayta chaqirilsa — xato (qoldiq takror hisoblanmaydi).
 */
export function confirmReceipt(ctx, id) {
  const { db } = ctx;
  return db.transaction(() => {
    const r = db.prepare('SELECT * FROM receipts WHERE id=?').get(Number(id));
    if (!r) throw notFound('Nakladnoy topilmadi');
    if (r.status === 'tasdiqlangan') throw conflict('Nakladnoy allaqachon tasdiqlangan');
    if (r.status === 'bekor') throw conflict('Bekor qilingan nakladnoyni tasdiqlab bo‘lmaydi');

    const items = db.prepare('SELECT * FROM receipt_items WHERE receipt_id=? ORDER BY id').all(r.id);
    if (!items.length) throw bad('Nakladnoyda mahsulot yo‘q');

    items.forEach((it, i) => {
      const product = db.prepare('SELECT * FROM products WHERE id=?').get(it.product_id);
      if (product.archived) throw bad(`${i + 1}-qator: "${product.name}" arxivlangan`);

      if (product.shelf_mode === 'muddat' && !it.expiry_date && it.expiry_source !== 'yoq') {
        throw bad(`${i + 1}-qator (${product.name}): yaroqlilik muddatini kiriting yoki "muddati yo‘q" deb belgilang`, `items.${i}.expiry_date`);
      }
      if (it.expiry_date && it.expiry_date < ctx.today && !ctx.allowPastExpiry) {
        throw bad(`${i + 1}-qator (${product.name}): muddati o‘tgan tovarni qabul qilib bo‘lmaydi (${it.expiry_date})`, `items.${i}.expiry_date`);
      }

      const batchNo = it.batch_no || `${r.code}-${i + 1}`;
      const b = db
        .prepare(
          `INSERT INTO batches(product_id,receipt_item_id,batch_no,received_at,expiry_date,expiry_source,qty_initial,qty_remaining,cost_price,status,is_demo,created_at)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(product.id, it.id, batchNo, r.doc_date, it.expiry_date, it.expiry_date ? it.expiry_source : 'yoq', it.quantity, it.quantity, it.cost_price, 'faol', product.is_demo, ctx.nowIso);

      logMovement(ctx, {
        product_id: product.id,
        batch_id: Number(b.lastInsertRowid),
        type: 'kirim',
        delta: it.quantity,
        unit_cost: it.cost_price,
        reason: r.kind === 'boshlangich' ? 'Boshlang‘ich qoldiq' : 'Yetkazib beruvchidan',
        note: r.code,
        ref_type: 'receipt',
        ref_id: r.id,
      });
      db.prepare('UPDATE products SET cost_price=? WHERE id=?').run(it.cost_price, product.id);
    });

    db.prepare(`UPDATE receipts SET status='tasdiqlangan', confirmed_by=?, confirmed_at=? WHERE id=?`).run(ctx.user?.id ?? null, ctx.nowIso, r.id);
    return getReceipt(db, r.id);
  })();
}

/** Qoralama yoki tasdiqlangan (partiyalari hali ishlatilmagan) nakladnoyni bekor qilish */
export function cancelReceipt(ctx, id) {
  const { db } = ctx;
  return db.transaction(() => {
    const r = db.prepare('SELECT * FROM receipts WHERE id=?').get(Number(id));
    if (!r) throw notFound('Nakladnoy topilmadi');
    if (r.status === 'bekor') throw conflict('Nakladnoy allaqachon bekor qilingan');

    if (r.status === 'tasdiqlangan') {
      const batches = db
        .prepare(`SELECT b.* FROM batches b JOIN receipt_items ri ON ri.id=b.receipt_item_id WHERE ri.receipt_id=?`)
        .all(r.id);
      const used = batches.find((b) => Math.abs(b.qty_remaining - b.qty_initial) > 1e-9);
      if (used) throw conflict(`Bekor qilib bo‘lmaydi: "${used.batch_no}" partiyasidan allaqachon sotilgan yoki chiqarilgan`);
      batches.forEach((b) => {
        db.prepare('UPDATE batches SET qty_remaining=0 WHERE id=?').run(b.id);
        logMovement(ctx, {
          product_id: b.product_id,
          batch_id: b.id,
          type: 'tuzatish',
          delta: -b.qty_initial,
          unit_cost: b.cost_price,
          reason: 'Nakladnoy bekor qilindi',
          note: r.code,
          ref_type: 'receipt',
          ref_id: r.id,
        });
      });
    }
    db.prepare(`UPDATE receipts SET status='bekor' WHERE id=?`).run(r.id);
    return getReceipt(db, r.id);
  })();
}

export function deleteReceipt(ctx, id) {
  const r = ctx.db.prepare('SELECT * FROM receipts WHERE id=?').get(Number(id));
  if (!r) throw notFound('Nakladnoy topilmadi');
  if (r.status !== 'qoralama') throw conflict('Faqat qoralamani o‘chirish mumkin. Tasdiqlanganini bekor qiling');
  ctx.db.prepare('DELETE FROM receipts WHERE id=?').run(r.id);
  return { id: r.id };
}

/** Bir qadamda yaratib tasdiqlash (tezkor kirim, boshlang'ich qoldiq) */
export function createAndConfirmReceipt(ctx, d) {
  const { db } = ctx;
  return db.transaction(() => {
    const r = createReceipt(ctx, d);
    return confirmReceipt(ctx, r.id);
  })();
}

/** Yaroqlilikka qarab ogohlantirish matni (nakladnoy formasida ko'rsatish uchun) */
export const expiryLabel = (today, date) => (date ? `${date} (${daysBetween(today, date)} kun)` : '—');
