import { TZ_SQL, WHOLE_UNITS, bad, conflict, daysBetween, money, notFound, round3, str } from '../util.js';
import { logMovement, productStock } from './common.js';

/* ==========================================================
   Ombor: hisobdan chiqarish (zarar), inventarizatsiya, partiya holati, harakatlar tarixi
   ========================================================== */

export const WRITE_OFF_REASONS = ['Muddati o‘tgan', 'Buzilgan', 'Singan / shikastlangan', 'Yo‘qolgan', 'Boshqa'];

/** Harakatlar tarixi (filtrlar bilan) */
export function listMovements(db, f = {}) {
  const where = [];
  const args = {};
  if (f.product_id) { where.push('m.product_id=@pid'); args.pid = Number(f.product_id); }
  if (f.type) { where.push('m.type=@type'); args.type = f.type; }
  if (f.from) { where.push(`date(m.date,${TZ_SQL})>=@from`); args.from = f.from; }
  if (f.to) { where.push(`date(m.date,${TZ_SQL})<=@to`); args.to = f.to; }
  return db
    .prepare(
      `SELECT m.*, p.name AS product_name, p.sku, p.unit, b.batch_no, u.name AS user_name
       FROM stock_movements m
       JOIN products p ON p.id=m.product_id
       LEFT JOIN batches b ON b.id=m.batch_id
       LEFT JOIN users u ON u.id=m.user_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY m.date DESC, m.id DESC LIMIT ${Math.min(Number(f.limit) || 300, 2000)}`,
    )
    .all(args);
}

/** Partiyalar ro'yxati (ombor qoldig'i sahifasi uchun) */
export function listBatches(db, today, f = {}) {
  const where = ['b.qty_remaining>0'];
  const args = { today };
  if (f.product_id) { where.push('b.product_id=@pid'); args.pid = Number(f.product_id); }
  if (f.status) { where.push('b.status=@status'); args.status = f.status; }
  if (f.expired === '1') where.push('b.expiry_date IS NOT NULL AND b.expiry_date < @today');
  return db
    .prepare(
      `SELECT b.*, p.name AS product_name, p.sku, p.unit, p.warn_days, p.sell_price, p.image, c.name AS category_name,
         b.qty_remaining*b.cost_price AS value
       FROM batches b JOIN products p ON p.id=b.product_id JOIN categories c ON c.id=p.category_id
       WHERE ${where.join(' AND ')}
       ORDER BY b.expiry_date IS NULL, b.expiry_date, b.id`,
    )
    .all(args)
    .map((b) => ({
      ...b,
      value: money(b.value),
      days_left: b.expiry_date ? daysBetween(today, b.expiry_date) : null,
      expired: Boolean(b.expiry_date && b.expiry_date < today),
    }));
}

/**
 * Hisobdan chiqarish: buzilgan, muddati o'tgan, yo'qolgan... → ZARAR (kelish narxida).
 * payload: { batch_id } yoki { product_id } (FEFO tartibida, muddati o'tganlardan boshlab),
 *          quantity, reason, note
 */
export function writeOff(ctx, p) {
  const { db } = ctx;
  return db.transaction(() => {
    const reason = WRITE_OFF_REASONS.includes(p.reason) ? p.reason : null;
    if (!reason) throw bad('Chiqarish sababini tanlang', 'reason');
    const quantity = round3(Number(p.quantity));
    if (!(quantity > 0)) throw bad('Miqdorni kiriting', 'quantity');

    let batches;
    let product;
    if (p.batch_id) {
      const b = db.prepare('SELECT * FROM batches WHERE id=? AND qty_remaining>0').get(Number(p.batch_id));
      if (!b) throw notFound('Partiya topilmadi yoki bo‘sh');
      batches = [b];
      product = db.prepare('SELECT * FROM products WHERE id=?').get(b.product_id);
    } else {
      product = db.prepare('SELECT * FROM products WHERE id=?').get(Number(p.product_id));
      if (!product) throw bad('Mahsulotni tanlang', 'product_id');
      batches = db
        .prepare('SELECT * FROM batches WHERE product_id=? AND qty_remaining>0 ORDER BY expiry_date IS NULL, expiry_date, id')
        .all(product.id);
    }
    if (WHOLE_UNITS.includes(product.unit) && !Number.isInteger(quantity)) throw bad(`"${product.unit}" butun sonda kiritiladi`, 'quantity');

    const available = round3(batches.reduce((a, b) => a + b.qty_remaining, 0));
    if (quantity > available + 1e-9) throw bad(`Omborda yetarli tovar yo‘q (mavjud: ${available} ${product.unit})`, 'quantity');

    let need = quantity;
    let loss = 0;
    for (const b of batches) {
      if (need <= 1e-9) break;
      const take = round3(Math.min(b.qty_remaining, need));
      need = round3(need - take);
      db.prepare('UPDATE batches SET qty_remaining=? WHERE id=?').run(round3(b.qty_remaining - take), b.id);
      const value = money(take * b.cost_price);
      loss += value;
      logMovement(ctx, {
        product_id: product.id, batch_id: b.id, type: 'hisobdan_chiqarish', delta: -take,
        unit_cost: b.cost_price, loss_value: value, reason, note: str(p.note, 300),
      });
    }
    return { product_id: product.id, quantity, loss, stock: productStock(db, product.id) };
  })();
}

/**
 * Inventarizatsiya: items = [{ product_id, counted }]
 * Kamomad — partiyalardan (FEFO) chiqariladi va zarar bo'ladi; ortiqcha — yangi "INV" partiya (muddati noma'lum).
 */
export function inventory(ctx, p) {
  const { db } = ctx;
  return db.transaction(() => {
    const items = Array.isArray(p.items) ? p.items : [];
    if (!items.length) throw bad('Sanalgan mahsulotlar yo‘q', 'items');

    const result = { checked: 0, changed: 0, shortage_loss: 0, rows: [] };
    items.forEach((it, i) => {
      const product = db.prepare('SELECT * FROM products WHERE id=?').get(Number(it.product_id));
      if (!product) throw bad(`${i + 1}-qator: mahsulot topilmadi`, 'items');
      const counted = round3(Number(it.counted));
      if (!Number.isFinite(counted) || counted < 0) throw bad(`"${product.name}": sanalgan miqdor noto‘g‘ri`, 'items');
      if (WHOLE_UNITS.includes(product.unit) && !Number.isInteger(counted)) throw bad(`"${product.name}" butun sonda sanaladi`, 'items');

      result.checked += 1;
      const current = productStock(db, product.id);
      const diff = round3(counted - current);
      if (diff === 0) return;
      result.changed += 1;

      if (diff < 0) {
        let need = -diff;
        const batches = db
          .prepare('SELECT * FROM batches WHERE product_id=? AND qty_remaining>0 ORDER BY expiry_date IS NULL, expiry_date, id')
          .all(product.id);
        for (const b of batches) {
          if (need <= 1e-9) break;
          const take = round3(Math.min(b.qty_remaining, need));
          need = round3(need - take);
          db.prepare('UPDATE batches SET qty_remaining=? WHERE id=?').run(round3(b.qty_remaining - take), b.id);
          const value = money(take * b.cost_price);
          result.shortage_loss += value;
          logMovement(ctx, {
            product_id: product.id, batch_id: b.id, type: 'inventarizatsiya', delta: -take, unit_cost: b.cost_price,
            loss_value: value, reason: 'Inventarizatsiya kamomadi', note: str(p.note, 300),
          });
        }
      } else {
        const b = db
          .prepare(
            `INSERT INTO batches(product_id,batch_no,received_at,expiry_date,expiry_source,qty_initial,qty_remaining,cost_price,status,is_demo,created_at)
             VALUES(?,?,?,NULL,'yoq',?,?,?,'faol',?,?)`,
          )
          .run(product.id, `INV-${ctx.today}`, ctx.today, diff, diff, product.cost_price, product.is_demo, ctx.nowIso);
        logMovement(ctx, {
          product_id: product.id, batch_id: Number(b.lastInsertRowid), type: 'inventarizatsiya', delta: diff,
          unit_cost: product.cost_price, reason: 'Inventarizatsiya ortiqcha', note: str(p.note, 300),
        });
      }
      result.rows.push({ product_id: product.id, name: product.name, before: current, after: counted, diff });
    });
    return result;
  })();
}

/** Partiyani tekshiruvga yuborish / qaytarish */
export function setBatchStatus(ctx, batchId, status, note = '') {
  const { db } = ctx;
  if (!['faol', 'tekshiruv'].includes(status)) throw bad('Holat noto‘g‘ri');
  const b = db.prepare('SELECT * FROM batches WHERE id=?').get(Number(batchId));
  if (!b) throw notFound('Partiya topilmadi');
  if (status === 'faol' && b.expiry_date && b.expiry_date < ctx.today) {
    throw conflict('Muddati o‘tgan partiyani sotuvga qaytarib bo‘lmaydi. Hisobdan chiqaring');
  }
  db.prepare('UPDATE batches SET status=? WHERE id=?').run(status, b.id);
  logMovement(ctx, {
    product_id: b.product_id, batch_id: b.id, type: 'tekshiruv', delta: 0, unit_cost: b.cost_price,
    reason: status === 'tekshiruv' ? 'Tekshiruvga yuborildi' : 'Sotuvga qaytarildi', note: str(note, 300),
  });
  return db.prepare('SELECT * FROM batches WHERE id=?').get(b.id);
}

/** Barcha muddati o'tgan partiyalarni tekshiruvga (sotuvdan bloklangan holatga) yuborish */
export function quarantineExpired(ctx) {
  const { db } = ctx;
  return db.transaction(() => {
    const rows = db
      .prepare(`SELECT id FROM batches WHERE qty_remaining>0 AND status='faol' AND expiry_date IS NOT NULL AND expiry_date < ?`)
      .all(ctx.today);
    rows.forEach((r) => setBatchStatus(ctx, r.id, 'tekshiruv', 'Muddati o‘tgan — avtomatik'));
    return { count: rows.length };
  })();
}
