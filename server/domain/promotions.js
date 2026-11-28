import { addDays, bad, conflict, money, notFound, num, str } from '../util.js';

/* ==========================================================
   Chegirmalar (aksiyalar): taklif → admin tasdiqlaydi → narx o'zgaradi → tugatiladi.
   Avtomatik qo'llanmaydi. Narx tannarxdan past bo'lsa — ogohlantirish va alohida tasdiq talab qilinadi.
   ========================================================== */

/** Mahsulotning hozirgi o'rtacha tannarxi (qoldiq bo'yicha), bo'lmasa oxirgi kelish narxi */
function currentCost(db, product, batchId) {
  if (batchId) {
    const b = db.prepare('SELECT cost_price FROM batches WHERE id=?').get(batchId);
    if (b) return b.cost_price;
  }
  const r = db.prepare('SELECT SUM(qty_remaining*cost_price)/SUM(qty_remaining) c FROM batches WHERE product_id=? AND qty_remaining>0').get(product.id);
  return Math.round(r?.c ?? product.cost_price);
}

const withNames = (db, where = '', args = []) =>
  db
    .prepare(
      `SELECT pr.*, p.name AS product_name, p.sku, p.unit, p.sell_price AS current_price, u.name AS created_by_name, d.name AS decided_by_name
       FROM promotions pr JOIN products p ON p.id=pr.product_id
       LEFT JOIN users u ON u.id=pr.created_by LEFT JOIN users d ON d.id=pr.decided_by
       ${where} ORDER BY pr.id DESC`,
    )
    .all(...args);

export function listPromotions(db, today, status) {
  const rows = status ? withNames(db, 'WHERE pr.status=?', [status]) : withNames(db);
  return rows.map((r) => ({ ...r, overdue: r.status === 'tasdiqlangan' && r.ends_at && r.ends_at < today }));
}

/**
 * Taklif yaratish (admin/omborchi). AI tavsiyasidan yoki qo'lda.
 * payload: { product_id, batch_id?, discount_pct? | new_price?, days?, reason?, est_profit? }
 */
export function createPromotion(ctx, d) {
  const { db } = ctx;
  const product = db.prepare('SELECT * FROM products WHERE id=? AND archived=0').get(Number(d.product_id));
  if (!product) throw bad('Mahsulot topilmadi', 'product_id');
  if (db.prepare(`SELECT 1 FROM promotions WHERE product_id=? AND status IN ('taklif','tasdiqlangan')`).get(product.id)) {
    throw conflict('Bu mahsulot uchun faol yoki kutilayotgan chegirma bor');
  }

  let newPrice;
  if (d.new_price !== undefined && d.new_price !== '') newPrice = money(num(d.new_price, { field: 'new_price', label: 'Yangi narx' }));
  else if (d.discount_pct !== undefined) newPrice = Math.round(product.sell_price * (1 - num(d.discount_pct, { field: 'discount_pct', label: 'Chegirma foizi', max: 100 }) / 100));
  else throw bad('Chegirma foizi yoki yangi narxni kiriting', 'discount_pct');
  if (newPrice >= product.sell_price) throw bad('Yangi narx joriy narxdan past bo‘lishi kerak', 'new_price');

  const cost = currentCost(db, product, d.batch_id ? Number(d.batch_id) : null);
  const pct = Math.round((1 - newPrice / product.sell_price) * 1000) / 10;
  const info = db
    .prepare(
      `INSERT INTO promotions(product_id,batch_id,reason,original_price,discount_pct,new_price,cost_price,days,est_profit,status,below_cost,created_by,created_at,is_demo)
       VALUES(?,?,?,?,?,?,?,?,?,'taklif',?,?,?,?)`,
    )
    .run(product.id, d.batch_id ? Number(d.batch_id) : null, str(d.reason, 200), product.sell_price, pct, newPrice, cost, Math.max(1, Math.round(Number(d.days) || 7)), money(d.est_profit), newPrice < cost ? 1 : 0, ctx.user?.id ?? null, ctx.nowIso, ctx.demo ? 1 : 0);
  return withNames(db, 'WHERE pr.id=?', [Number(info.lastInsertRowid)])[0];
}

/** Admin tasdiqlaydi → mahsulot sotish narxi o'zgaradi */
export function approvePromotion(ctx, id, d = {}) {
  const { db } = ctx;
  return db.transaction(() => {
    const pr = db.prepare('SELECT * FROM promotions WHERE id=?').get(Number(id));
    if (!pr) throw notFound('Chegirma topilmadi');
    if (pr.status !== 'taklif') throw conflict('Faqat kutilayotgan taklifni tasdiqlash mumkin');

    const product = db.prepare('SELECT * FROM products WHERE id=?').get(pr.product_id);
    let newPrice = pr.new_price;
    if (d.new_price !== undefined && d.new_price !== '') newPrice = money(num(d.new_price, { field: 'new_price', label: 'Yangi narx' }));
    if (newPrice >= product.sell_price) throw bad('Yangi narx joriy narxdan past bo‘lishi kerak', 'new_price');

    const cost = currentCost(db, product, pr.batch_id);
    const below = newPrice < cost;
    if (below && !d.confirm_below_cost) {
      throw conflict(`Ogohlantirish: yangi narx (${newPrice}) tannarxdan (${cost}) past. Zarar bilan sotishni tasdiqlaysizmi?`, 'confirm_below_cost', { below_cost: true, cost_price: cost, new_price: newPrice });
    }

    const days = Math.max(1, Math.round(Number(d.days) || pr.days));
    db.prepare('UPDATE products SET sell_price=? WHERE id=?').run(newPrice, product.id);
    db.prepare(`UPDATE promotions SET status='tasdiqlangan', new_price=?, original_price=?, cost_price=?, below_cost=?, days=?, decided_by=?, decided_at=?, ends_at=?, discount_pct=? WHERE id=?`).run(
      newPrice, product.sell_price, cost, below ? 1 : 0, days, ctx.user?.id ?? null, ctx.nowIso, addDays(ctx.today, days), Math.round((1 - newPrice / product.sell_price) * 1000) / 10, pr.id,
    );
    return withNames(db, 'WHERE pr.id=?', [pr.id])[0];
  })();
}

export function rejectPromotion(ctx, id) {
  const pr = ctx.db.prepare('SELECT * FROM promotions WHERE id=?').get(Number(id));
  if (!pr) throw notFound('Chegirma topilmadi');
  if (pr.status !== 'taklif') throw conflict('Faqat kutilayotgan taklifni rad etish mumkin');
  ctx.db.prepare(`UPDATE promotions SET status='rad', decided_by=?, decided_at=? WHERE id=?`).run(ctx.user?.id ?? null, ctx.nowIso, pr.id);
  return withNames(ctx.db, 'WHERE pr.id=?', [pr.id])[0];
}

/** Chegirmani tugatish: narx asl holiga qaytadi (agar o'sha vaqtdan beri qo'lda o'zgartirilmagan bo'lsa) */
export function endPromotion(ctx, id) {
  const { db } = ctx;
  return db.transaction(() => {
    const pr = db.prepare('SELECT * FROM promotions WHERE id=?').get(Number(id));
    if (!pr) throw notFound('Chegirma topilmadi');
    if (pr.status !== 'tasdiqlangan') throw conflict('Faqat faol chegirmani tugatish mumkin');
    const product = db.prepare('SELECT sell_price FROM products WHERE id=?').get(pr.product_id);
    if (product.sell_price === pr.new_price) db.prepare('UPDATE products SET sell_price=? WHERE id=?').run(pr.original_price, pr.product_id);
    db.prepare(`UPDATE promotions SET status='tugagan' WHERE id=?`).run(pr.id);
    return withNames(db, 'WHERE pr.id=?', [pr.id])[0];
  })();
}
