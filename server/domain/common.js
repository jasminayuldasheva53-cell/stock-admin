import { localDate, round3 } from '../util.js';

/**
 * Amal konteksti. `now` ni tashqaridan berish mumkin (demo tarix va testlar uchun).
 * ctx.demo = 1 bo'lsa, yaratilgan qatorlar is_demo=1 bilan belgilanadi.
 */
export function makeCtx(db, user = null, now = new Date(), extra = {}) {
  return { db, user, now, today: localDate(now), nowIso: now.toISOString(), demo: 0, ...extra };
}

/** Mahsulotning umumiy qoldig'i = partiyalar yig'indisi (yagona haqiqat manbai) */
export function productStock(db, productId) {
  return round3(
    db.prepare('SELECT COALESCE(SUM(qty_remaining),0) q FROM batches WHERE product_id=? AND qty_remaining>0').get(productId).q,
  );
}

/**
 * Ombor harakatini jurnalga yozish. Partiya allaqachon o'zgartirilgan bo'lishi kerak:
 * after = hozirgi qoldiq, before = after − delta.
 */
export function logMovement(ctx, m) {
  const after = productStock(ctx.db, m.product_id);
  const before = round3(after - (m.delta || 0));
  const info = ctx.db
    .prepare(
      `INSERT INTO stock_movements(product_id,batch_id,type,delta,before_qty,after_qty,unit_cost,loss_value,reason,note,ref_type,ref_id,user_id,date,is_demo)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      m.product_id,
      m.batch_id ?? null,
      m.type,
      m.delta || 0,
      before,
      after,
      m.unit_cost || 0,
      m.loss_value || 0,
      m.reason || '',
      m.note || '',
      m.ref_type ?? null,
      m.ref_id ?? null,
      ctx.user?.id ?? null,
      ctx.nowIso,
      // Demo bayrog'i har doim MAHSULOTDAN olinadi (demo mahsulot harakati — demo)
      ctx.db.prepare('SELECT is_demo FROM products WHERE id=?').get(m.product_id)?.is_demo ?? 0,
    );
  return info.lastInsertRowid;
}

/** Hujjat kodi: KN-00012 */
export const docCode = (prefix, id) => `${prefix}-${String(id).padStart(5, '0')}`;

/** Chegirma summasi: { type: 'percent' | 'amount', value } */
export function calcDiscount(subtotal, discount) {
  const value = Number(discount?.value) || 0;
  if (value <= 0 || subtotal <= 0) return 0;
  const raw = discount.type === 'percent' ? (subtotal * Math.min(value, 100)) / 100 : value;
  return Math.round(Math.min(Math.max(raw, 0), subtotal));
}
