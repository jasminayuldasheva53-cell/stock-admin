import { WHOLE_UNITS, TZ_SQL, addDays, bad, conflict, isDate, money, notFound, round3, str } from '../util.js';
import { calcDiscount, docCode, logMovement } from './common.js';

/* ==========================================================
   Sotuv, qaytarish, bekor qilish, nasiya to'lovlari.

   - Narx server tomonda mahsulotdan olinadi (ixtiyoriy `price` bilan o'zgartirish mumkin).
   - FEFO: avval muddati yaqin partiya chiqadi. Muddati o'tgan va "tekshiruv"dagi
     partiyalar SOTUVDAN BLOKLANGAN.
   - Foyda = (sotish narxi − partiya kelish narxi) × soni, chegirma hisobga olinadi.
   ========================================================== */

export const PAYMENT_METHODS = ['naqd', 'karta', 'nasiya'];

const FEFO_SQL = `SELECT * FROM batches
  WHERE product_id=? AND qty_remaining>0 AND status='faol' AND (expiry_date IS NULL OR expiry_date>=?)
  ORDER BY expiry_date IS NULL, expiry_date, received_at, id`;

export function getSale(db, id) {
  const s = db
    .prepare(`SELECT s.*, u.name AS seller_name FROM sales s LEFT JOIN users u ON u.id=s.seller_id WHERE s.id=?`)
    .get(Number(id));
  if (!s) throw notFound('Sotuv topilmadi');

  s.items = db
    .prepare(
      `SELECT si.*, p.name, p.sku, p.barcode, p.unit FROM sale_items si
       LEFT JOIN products p ON p.id=si.product_id WHERE si.sale_id=? ORDER BY si.id`,
    )
    .all(s.id)
    .map((it) => ({
      ...it,
      returnable: round3(it.quantity - it.returned_qty),
      allocations: db
        .prepare(`SELECT a.*, b.batch_no, b.expiry_date FROM sale_allocations a JOIN batches b ON b.id=a.batch_id WHERE a.sale_item_id=?`)
        .all(it.id),
    }));
  s.payments = db.prepare('SELECT * FROM payments WHERE sale_id=? ORDER BY id').all(s.id);
  s.returns = db
    .prepare(`SELECT r.*, u.name AS user_name FROM returns r LEFT JOIN users u ON u.id=r.user_id WHERE r.sale_id=? ORDER BY r.id`)
    .all(s.id);
  const paid = s.payments.reduce((a, p) => a + p.amount, 0);
  s.net_total = s.total - s.refunded;
  s.paid = paid;
  s.debt = s.payment_type === 'nasiya' ? Math.max(0, s.net_total - paid) : 0;
  s.profit = s.total - s.cost;
  return s;
}

export function listSales(db, f = {}) {
  const where = [];
  const args = {};
  if (f.from) { where.push(`date(s.date,${TZ_SQL})>=@from`); args.from = f.from; }
  if (f.to) { where.push(`date(s.date,${TZ_SQL})<=@to`); args.to = f.to; }
  if (f.status) { where.push('s.status=@status'); args.status = f.status; }
  if (f.payment_type) { where.push('s.payment_type=@pt'); args.pt = f.payment_type; }
  if (f.seller_id) { where.push('s.seller_id=@seller'); args.seller = Number(f.seller_id); }
  if (f.q) { where.push('(s.code LIKE @q OR s.customer_name LIKE @q)'); args.q = `%${f.q}%`; }
  const rows = db
    .prepare(
      `SELECT s.*, u.name AS seller_name,
         (SELECT COUNT(*) FROM sale_items WHERE sale_id=s.id) AS items_count,
         (SELECT COALESCE(SUM(amount),0) FROM payments WHERE sale_id=s.id) AS paid
       FROM sales s LEFT JOIN users u ON u.id=s.seller_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY s.date DESC, s.id DESC LIMIT ${Math.min(Number(f.limit) || 500, 2000)}`,
    )
    .all(args);
  return rows.map((s) => ({
    ...s,
    net_total: s.total - s.refunded,
    profit: s.total - s.cost,
    debt: s.payment_type === 'nasiya' ? Math.max(0, s.total - s.refunded - s.paid) : 0,
  }));
}

/**
 * Sotuvni yakunlash.
 * payload: { items:[{product_id, quantity, price?}], discount:{type,value}, payment_type,
 *            customer_name, customer_phone, paid_amount, due_days, note }
 */
export function createSale(ctx, p) {
  const { db } = ctx;
  return db.transaction(() => {
    const raw = Array.isArray(p.items) ? p.items : [];
    if (!raw.length) throw bad('Savat bo‘sh', 'items');

    const payment_type = p.payment_type || 'naqd';
    if (!PAYMENT_METHODS.includes(payment_type)) throw bad('To‘lov turini tanlang', 'payment_type');
    const customer_name = str(p.customer_name, 80);
    if (payment_type === 'nasiya' && !customer_name) throw bad('Nasiya uchun mijoz ismini kiriting', 'customer_name');

    const warnings = [];
    const lines = [];

    // 1) Har bir qator uchun FEFO bo'yicha partiyalarni ajratish (partiya qoldig'i darhol kamayadi;
    //    keyingi xatoda butun tranzaksiya bekor bo'ladi)
    raw.forEach((it, i) => {
      const product = db.prepare('SELECT * FROM products WHERE id=?').get(Number(it.product_id));
      if (!product || product.archived) throw bad(`${i + 1}-qator: mahsulot topilmadi`, 'items');

      const quantity = round3(Number(it.quantity));
      if (!(quantity > 0)) throw bad(`"${product.name}": miqdorni kiriting`, 'items');
      if (WHOLE_UNITS.includes(product.unit) && !Number.isInteger(quantity)) {
        throw bad(`"${product.name}" butun sonda sotiladi (${product.unit})`, 'items');
      }

      const hasPrice = it.price !== undefined && it.price !== null && it.price !== '';
      const price = hasPrice ? money(it.price) : product.sell_price;
      if (price < 0) throw bad(`"${product.name}": narx noto‘g‘ri`, 'items');

      const batches = db.prepare(FEFO_SQL).all(product.id, ctx.today);
      let need = quantity;
      const allocations = [];
      for (const b of batches) {
        if (need <= 1e-9) break;
        const take = round3(Math.min(b.qty_remaining, need));
        allocations.push({ batch: b, take });
        db.prepare('UPDATE batches SET qty_remaining=? WHERE id=?').run(round3(b.qty_remaining - take), b.id);
        need = round3(need - take);
      }
      if (need > 1e-9) {
        // yaroqli = shu qator uchun ajratilgan miqdor; bloklangan = muddati o'tgan yoki tekshiruvdagi partiyalar
        const sellable = round3(quantity - need);
        const blocked = round3(
          db
            .prepare(
              `SELECT COALESCE(SUM(qty_remaining),0) q FROM batches
               WHERE product_id=? AND qty_remaining>0 AND NOT (status='faol' AND (expiry_date IS NULL OR expiry_date>=?))`,
            )
            .get(product.id, ctx.today).q,
        );
        throw bad(
          `"${product.name}" uchun sotuvga yaroqli qoldiq yetarli emas (yaroqli: ${sellable} ${product.unit}${blocked > 0 ? `, bloklangan: ${blocked} ${product.unit} — muddati o‘tgan yoki tekshiruvda` : ''})`,
          'items',
        );
      }

      const unitCostAvg = allocations.reduce((a, x) => a + x.take * x.batch.cost_price, 0) / quantity;
      if (price < unitCostAvg) warnings.push(`"${product.name}" tannarxdan past narxda sotildi`);
      lines.push({ product, quantity, price, allocations, line_total: money(quantity * price), cost: money(allocations.reduce((a, x) => a + x.take * x.batch.cost_price, 0)) });
    });

    // 2) Jami, chegirma (qatorlarga proporsional taqsimlanadi)
    const subtotal = lines.reduce((a, l) => a + l.line_total, 0);
    const discount = calcDiscount(subtotal, p.discount);
    let left = discount;
    lines.forEach((l, i) => {
      const share = i === lines.length - 1 ? left : subtotal > 0 ? Math.round((discount * l.line_total) / subtotal) : 0;
      l.net_total = l.line_total - Math.min(share, l.line_total);
      left -= share;
    });
    const total = lines.reduce((a, l) => a + l.net_total, 0);
    const cost = lines.reduce((a, l) => a + l.cost, 0);

    // 3) Yozish
    let due_date = null;
    if (payment_type === 'nasiya') {
      if (p.due_date && !isDate(p.due_date)) throw bad('Nasiya muddati noto‘g‘ri', 'due_date');
      due_date = p.due_date || addDays(ctx.today, Math.max(1, Number(p.due_days) || 14));
    }
    const info = db
      .prepare(
        `INSERT INTO sales(date,seller_id,customer_name,customer_phone,subtotal,discount,total,cost,payment_type,status,due_date,note,is_demo)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(ctx.nowIso, ctx.user?.id ?? null, customer_name, str(p.customer_phone, 30), subtotal, discount, total, cost, payment_type, 'yakunlangan', due_date, str(p.note, 300), ctx.demo ? 1 : 0);
    const saleId = Number(info.lastInsertRowid);
    const code = docCode('S', saleId);
    db.prepare('UPDATE sales SET code=? WHERE id=?').run(code, saleId);

    lines.forEach((l) => {
      const si = db
        .prepare(`INSERT INTO sale_items(sale_id,product_id,quantity,sell_price,line_total,net_total,cost) VALUES(?,?,?,?,?,?,?)`)
        .run(saleId, l.product.id, l.quantity, l.price, l.line_total, l.net_total, l.cost);
      l.allocations.forEach(({ batch, take }) => {
        db.prepare('INSERT INTO sale_allocations(sale_item_id,batch_id,quantity,unit_cost) VALUES(?,?,?,?)').run(si.lastInsertRowid, batch.id, take, batch.cost_price);
        logMovement(ctx, {
          product_id: l.product.id,
          batch_id: batch.id,
          type: 'sotuv',
          delta: -take,
          unit_cost: batch.cost_price,
          reason: 'Sotuv',
          note: code,
          ref_type: 'sale',
          ref_id: saleId,
        });
      });
    });

    const addPay = (method, amount) => amount !== 0 && db.prepare('INSERT INTO payments(sale_id,method,amount,paid_at) VALUES(?,?,?,?)').run(saleId, method, amount, ctx.nowIso);
    if (payment_type === 'nasiya') addPay('naqd', Math.min(Math.max(money(p.paid_amount), 0), total));
    else addPay(payment_type, total);

    const sale = getSale(db, saleId);
    sale.warnings = warnings;
    return sale;
  })();
}

/**
 * Qaytarish / bekor qilish.
 * payload: { kind:'qaytarish'|'bekor', reason, items:[{sale_item_id, quantity, restock}] }
 * kind='bekor' — barcha qolgan qatorlar to'liq qaytariladi.
 * restock=true bo'lsa va partiya muddati o'tmagan bo'lsa, tovar ombor partiyasiga qaytadi;
 * aks holda zarar (loss) sifatida yoziladi.
 */
export function returnSale(ctx, saleId, p) {
  const { db } = ctx;
  return db.transaction(() => {
    const sale = db.prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!sale) throw notFound('Sotuv topilmadi');
    if (sale.status === 'qaytarilgan' || sale.status === 'bekor_qilingan') throw conflict('Bu sotuv allaqachon to‘liq qaytarilgan yoki bekor qilingan');

    const kind = p.kind === 'bekor' ? 'bekor' : 'qaytarish';
    const reason = str(p.reason, 200);
    const sis = db.prepare('SELECT * FROM sale_items WHERE sale_id=?').all(sale.id);

    let req = [];
    if (kind === 'bekor') {
      req = sis.filter((s) => s.quantity - s.returned_qty > 1e-9).map((s) => ({ sale_item_id: s.id, quantity: round3(s.quantity - s.returned_qty), restock: p.restock !== false }));
    } else {
      req = (Array.isArray(p.items) ? p.items : []).map((x) => ({ sale_item_id: Number(x.sale_item_id), quantity: round3(Number(x.quantity)), restock: x.restock !== false }));
    }
    req = req.filter((x) => x.quantity > 0);
    if (!req.length) throw bad('Qaytariladigan mahsulotni tanlang', 'items');

    let amountTotal = 0;
    let costBack = 0;
    let lossTotal = 0;
    const retInfo = db
      .prepare('INSERT INTO returns(sale_id,date,kind,reason,amount,cost_back,loss,user_id,is_demo) VALUES(?,?,?,?,0,0,0,?,?)')
      .run(sale.id, ctx.nowIso, kind, reason, ctx.user?.id ?? null, ctx.demo ? 1 : 0);
    const returnId = Number(retInfo.lastInsertRowid);

    req.forEach((x) => {
      const si = sis.find((s) => s.id === x.sale_item_id);
      if (!si) throw bad('Sotuv qatori topilmadi', 'items');
      const product = db.prepare('SELECT name, unit FROM products WHERE id=?').get(si.product_id);
      const remaining = round3(si.quantity - si.returned_qty);
      if (x.quantity > remaining + 1e-9) throw bad(`"${product.name}": qaytariladigan miqdor ${remaining} ${product.unit} dan oshmasin`, 'items');
      if (WHOLE_UNITS.includes(product.unit) && !Number.isInteger(x.quantity)) throw bad(`"${product.name}" butun sonda qaytariladi`, 'items');

      // Qaytarish summasi: oxirgi qaytarishda qoldiq to'liq beriladi (yaxlitlash xatosi yig'ilmaydi)
      const amount = Math.abs(x.quantity - remaining) < 1e-9 ? si.net_total - si.refunded : Math.round((si.net_total * x.quantity) / si.quantity);

      // Partiyalarga qaytarish (sotilgan tartibda)
      let need = x.quantity;
      const allocs = db.prepare('SELECT * FROM sale_allocations WHERE sale_item_id=? ORDER BY id').all(si.id);
      for (const a of allocs) {
        if (need <= 1e-9) break;
        const can = round3(a.quantity - a.returned_qty);
        if (can <= 1e-9) continue;
        const take = round3(Math.min(can, need));
        need = round3(need - take);

        const batch = db.prepare('SELECT * FROM batches WHERE id=?').get(a.batch_id);
        const expired = batch.expiry_date && batch.expiry_date < ctx.today;
        const restock = x.restock && !expired && batch.status === 'faol';

        db.prepare('UPDATE sale_allocations SET returned_qty=returned_qty+? WHERE id=?').run(take, a.id);
        costBack += take * a.unit_cost;
        if (restock) {
          db.prepare('UPDATE batches SET qty_remaining=? WHERE id=?').run(round3(batch.qty_remaining + take), batch.id);
          logMovement(ctx, { product_id: si.product_id, batch_id: batch.id, type: 'qaytarish', delta: take, unit_cost: a.unit_cost, reason: reason || 'Mijoz qaytardi', note: sale.code, ref_type: 'return', ref_id: returnId });
        } else {
          const loss = money(take * a.unit_cost);
          lossTotal += loss;
          logMovement(ctx, {
            product_id: si.product_id, batch_id: batch.id, type: 'qaytarish', delta: 0, unit_cost: a.unit_cost, loss_value: loss,
            reason: expired ? 'Qaytarildi — muddati o‘tgan' : 'Qaytarildi — yaroqsiz', note: sale.code, ref_type: 'return', ref_id: returnId,
          });
        }
      }

      db.prepare('UPDATE sale_items SET returned_qty=?, refunded=refunded+? WHERE id=?').run(round3(si.returned_qty + x.quantity), amount, si.id);
      db.prepare('INSERT INTO return_items(return_id,sale_item_id,quantity,amount,restock) VALUES(?,?,?,?,?)').run(returnId, si.id, x.quantity, amount, x.restock ? 1 : 0);
      amountTotal += amount;
    });

    db.prepare('UPDATE returns SET amount=?, cost_back=?, loss=? WHERE id=?').run(amountTotal, money(costBack), lossTotal, returnId);

    const left = db.prepare('SELECT COALESCE(SUM(quantity - returned_qty),0) q FROM sale_items WHERE sale_id=?').get(sale.id).q;
    const refunded = sale.refunded + amountTotal;
    // To'liq qaytarilsa: "bekor" amali → bekor_qilingan, oddiy qaytarish → qaytarilgan; qisman → qisman_qaytarilgan
    const newStatus = left <= 1e-9 ? (kind === 'bekor' ? 'bekor_qilingan' : 'qaytarilgan') : 'qisman_qaytarilgan';
    db.prepare('UPDATE sales SET refunded=?, status=? WHERE id=?').run(refunded, newStatus, sale.id);

    // Ortiqcha to'langan summa naqd qaytariladi (manfiy to'lov)
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE sale_id=?').get(sale.id).s;
    const excess = paid - (sale.total - refunded);
    if (excess > 0) db.prepare('INSERT INTO payments(sale_id,method,amount,paid_at) VALUES(?,?,?,?)').run(sale.id, 'qaytarish', -excess, ctx.nowIso);

    return getSale(db, sale.id);
  })();
}

/** Nasiya qarzi uchun to'lov */
export function addPayment(ctx, saleId, p) {
  const { db } = ctx;
  return db.transaction(() => {
    const s = db.prepare('SELECT * FROM sales WHERE id=?').get(Number(saleId));
    if (!s) throw notFound('Sotuv topilmadi');
    if (s.payment_type !== 'nasiya') throw bad('Faqat nasiya sotuvga to‘lov qabul qilinadi');
    const amount = money(p.amount);
    if (!(amount > 0)) throw bad('Summani kiriting', 'amount');
    const method = ['naqd', 'karta'].includes(p.method) ? p.method : 'naqd';
    const paid = db.prepare('SELECT COALESCE(SUM(amount),0) s FROM payments WHERE sale_id=?').get(s.id).s;
    const remaining = s.total - s.refunded - paid;
    if (amount > remaining) throw bad(`To‘lov qolgan qarzdan (${remaining}) oshib ketdi`, 'amount');
    db.prepare('INSERT INTO payments(sale_id,method,amount,paid_at) VALUES(?,?,?,?)').run(s.id, method, amount, ctx.nowIso);
    return getSale(db, s.id);
  })();
}
