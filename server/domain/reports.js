import { TZ_SQL, addDays, bad, daysBetween, isDate, money, round3 } from '../util.js';

/* ==========================================================
   Hisobotlar (barchasi bazadagi haqiqiy yozuvlardan hisoblanadi).

   TA'RIFLAR (aralashtirmaslik uchun):
   - Tushum (revenue)   = sotuvlar summasi − qaytarishlar summasi
   - Tannarx (COGS)     = sotilgan tovarning partiya kelish narxlari yig'indisi − qaytarilganlari
   - Yalpi foyda        = Tushum − Tannarx
   - Zarar              = hisobdan chiqarilgan/buzilgan/muddati o'tgan/kamomad/yaroqsiz qaytarilgan tovar (kelish narxida)
   - Sof foyda          = Yalpi foyda − Zarar
   - Xarid xarajati     = tasdiqlangan kirim nakladnoylari summasi — bu ZARAR EMAS, alohida ko'rsatiladi
                          (xarid qilingan tovar ombor qiymatiga aylanadi, sotilganda tannarxga o'tadi).
   ========================================================== */

const D = (col) => `date(${col},${TZ_SQL})`;
const BETWEEN = (col) => `${D(col)} BETWEEN @from AND @to`;

export function resolveRange(today, q = {}) {
  const period = ['day', 'week', 'month', 'year', 'custom'].includes(q.period) ? q.period : 'month';
  let from = today;
  let to = today;
  if (period === 'week') from = addDays(today, -6);
  else if (period === 'month') from = `${today.slice(0, 8)}01`;
  else if (period === 'year') from = `${today.slice(0, 4)}-01-01`;
  else if (period === 'custom') {
    if (!isDate(q.from) || !isDate(q.to)) throw bad('Sana oralig‘ini to‘g‘ri kiriting');
    if (q.from > q.to) throw bad('Boshlanish sanasi tugash sanasidan keyin bo‘lishi mumkin emas');
    ({ from, to } = q);
  }
  return { period, from, to };
}

/** Davr bo'yicha yig'indilar */
export function summaryFor(db, from, to) {
  const a = { from, to };
  const sales = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total),0) revenue, COALESCE(SUM(cost),0) cogs FROM sales WHERE ${BETWEEN('date')}`).get(a);
  const sold = db
    .prepare(`SELECT COALESCE(SUM(si.quantity),0) q FROM sale_items si JOIN sales s ON s.id=si.sale_id WHERE ${BETWEEN('s.date')}`)
    .get(a).q;
  const ret = db
    .prepare(`SELECT COUNT(*) n, COALESCE(SUM(amount),0) amount, COALESCE(SUM(cost_back),0) cost_back FROM returns WHERE ${BETWEEN('date')}`)
    .get(a);
  const retQty = db
    .prepare(`SELECT COALESCE(SUM(ri.quantity),0) q FROM return_items ri JOIN returns r ON r.id=ri.return_id WHERE ${BETWEEN('r.date')}`)
    .get(a).q;
  const purchases = db
    .prepare(
      `SELECT COUNT(*) n, COALESCE(SUM(total),0) amount FROM receipts
       WHERE status='tasdiqlangan' AND kind='xarid' AND ${BETWEEN('confirmed_at')}`,
    )
    .get(a);
  const purchasedQty = db
    .prepare(
      `SELECT COALESCE(SUM(ri.quantity),0) q FROM receipt_items ri JOIN receipts r ON r.id=ri.receipt_id
       WHERE r.status='tasdiqlangan' AND r.kind='xarid' AND ${BETWEEN('r.confirmed_at')}`,
    )
    .get(a).q;
  const loss = db
    .prepare(`SELECT COALESCE(SUM(loss_value),0) v FROM stock_movements WHERE loss_value>0 AND ${BETWEEN('date')}`)
    .get(a).v;

  // Kassaga haqiqatda tushgan pul (nasiyaning to'langan qismi ham, qaytarilgan pul manfiy)
  const cash = db.prepare(`SELECT COALESCE(SUM(amount),0) v FROM payments WHERE ${BETWEEN('paid_at')}`).get(a).v;
  const discounts = db.prepare(`SELECT COALESCE(SUM(discount),0) v FROM sales WHERE ${BETWEEN('date')}`).get(a).v;

  const revenue = sales.revenue - ret.amount;
  const cogs = sales.cogs - ret.cost_back;
  const gross = revenue - cogs;
  return {
    cash_received: cash,
    discounts,
    sales_count: sales.n,
    sold_qty: round3(sold - retQty),
    gross_sales: sales.revenue,
    refunds: ret.amount,
    returns_count: ret.n,
    revenue,
    cogs,
    gross_profit: gross,
    margin_pct: revenue > 0 ? Math.round((gross / revenue) * 1000) / 10 : 0,
    losses: loss,
    net_profit: gross - loss,
    purchases_count: purchases.n,
    purchases_amount: purchases.amount,
    purchased_qty: round3(purchasedQty),
  };
}

/** Kun yoki oy bo'yicha qatorlar (bo'sh davrlar nol bilan) */
export function seriesFor(db, from, to, grain) {
  const key = (col) => (grain === 'month' ? `substr(${D(col)},1,7)` : D(col));
  const a = { from, to };
  const map = new Map();

  const keys = [];
  if (grain === 'month') {
    let [y, m] = from.slice(0, 7).split('-').map(Number);
    const [ey, em] = to.slice(0, 7).split('-').map(Number);
    while (y < ey || (y === ey && m <= em)) {
      keys.push(`${y}-${String(m).padStart(2, '0')}`);
      m += 1;
      if (m > 12) { m = 1; y += 1; }
    }
  } else {
    for (let d = from; d <= to; d = addDays(d, 1)) keys.push(d);
  }
  const MONTHS = ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'];
  keys.forEach((k) => {
    const label = grain === 'month' ? `${MONTHS[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}` : `${k.slice(8)}.${k.slice(5, 7)}`;
    map.set(k, { key: k, label, sales_count: 0, gross_sales: 0, refunds: 0, cogs_gross: 0, cost_back: 0, purchases: 0, losses: 0 });
  });

  db.prepare(`SELECT ${key('date')} k, COUNT(*) n, SUM(total) t, SUM(cost) c FROM sales WHERE ${BETWEEN('date')} GROUP BY k`).all(a)
    .forEach((r) => { const x = map.get(r.k); if (x) { x.sales_count = r.n; x.gross_sales = r.t; x.cogs_gross = r.c; } });
  db.prepare(`SELECT ${key('date')} k, SUM(amount) t, SUM(cost_back) c FROM returns WHERE ${BETWEEN('date')} GROUP BY k`).all(a)
    .forEach((r) => { const x = map.get(r.k); if (x) { x.refunds = r.t; x.cost_back = r.c; } });
  db.prepare(`SELECT ${key('confirmed_at')} k, SUM(total) t FROM receipts WHERE status='tasdiqlangan' AND kind='xarid' AND ${BETWEEN('confirmed_at')} GROUP BY k`).all(a)
    .forEach((r) => { const x = map.get(r.k); if (x) x.purchases = r.t; });
  db.prepare(`SELECT ${key('date')} k, SUM(loss_value) t FROM stock_movements WHERE loss_value>0 AND ${BETWEEN('date')} GROUP BY k`).all(a)
    .forEach((r) => { const x = map.get(r.k); if (x) x.losses = r.t; });

  return [...map.values()].map((x) => {
    const revenue = x.gross_sales - x.refunds;
    const cogs = x.cogs_gross - x.cost_back;
    return {
      key: x.key,
      label: x.label,
      sales_count: x.sales_count,
      revenue,
      cogs,
      gross_profit: revenue - cogs,
      purchases: x.purchases,
      losses: x.losses,
    };
  });
}

/** Mahsulotlar bo'yicha sotuv (davr ichida) */
export function productSales(db, from, to) {
  return db
    .prepare(
      `SELECT p.id, p.name, p.sku, p.unit, p.image, c.name AS category_name, c.kind AS category_kind,
         COALESCE(SUM(si.quantity - si.returned_qty),0) AS qty,
         COALESCE(SUM(si.net_total - si.refunded),0) AS revenue,
         COALESCE(SUM(CASE WHEN si.quantity>0 THEN si.cost*(si.quantity - si.returned_qty)/si.quantity ELSE 0 END),0) AS cost
       FROM products p JOIN categories c ON c.id=p.category_id
       LEFT JOIN (SELECT si2.* FROM sale_items si2 JOIN sales s ON s.id=si2.sale_id WHERE ${BETWEEN('s.date')}) si ON si.product_id=p.id
       WHERE p.archived=0
       GROUP BY p.id`,
    )
    .all({ from, to })
    .map((r) => ({ ...r, qty: round3(r.qty), revenue: money(r.revenue), cost: money(r.cost), profit: money(r.revenue - r.cost) }));
}

/** Zarar sabablari bo'yicha */
export function lossBreakdown(db, from, to) {
  const rows = db
    .prepare(
      `SELECT reason, COUNT(*) n, COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) qty, SUM(loss_value) value
       FROM stock_movements WHERE loss_value>0 AND ${BETWEEN('date')} GROUP BY reason ORDER BY value DESC`,
    )
    .all({ from, to });
  const detail = db
    .prepare(
      `SELECT m.date, m.reason, m.loss_value AS value, -m.delta AS qty, p.name AS product_name, p.unit, b.batch_no
       FROM stock_movements m JOIN products p ON p.id=m.product_id LEFT JOIN batches b ON b.id=m.batch_id
       WHERE m.loss_value>0 AND ${BETWEEN('m.date')} ORDER BY m.date DESC LIMIT 200`,
    )
    .all({ from, to });
  return { total: rows.reduce((a, r) => a + r.value, 0), by_reason: rows, rows: detail };
}

/** Hozirgi ombor holati */
export function stockNow(db, today) {
  const totals = db
    .prepare(
      `SELECT COUNT(DISTINCT b.product_id) products, COALESCE(SUM(b.qty_remaining*b.cost_price),0) value,
         COALESCE(SUM(b.qty_remaining*p.sell_price),0) retail
       FROM batches b JOIN products p ON p.id=b.product_id WHERE b.qty_remaining>0 AND p.archived=0`,
    )
    .get();
  const byUnit = db
    .prepare(`SELECT p.unit, SUM(b.qty_remaining) qty FROM batches b JOIN products p ON p.id=b.product_id WHERE b.qty_remaining>0 AND p.archived=0 GROUP BY p.unit`)
    .all()
    .map((r) => ({ unit: r.unit, qty: round3(r.qty) }));
  const productsTotal = db.prepare('SELECT COUNT(*) n FROM products WHERE archived=0').get().n;
  const expired = db
    .prepare(`SELECT COALESCE(SUM(qty_remaining*cost_price),0) v FROM batches WHERE qty_remaining>0 AND expiry_date IS NOT NULL AND expiry_date < ?`)
    .get(today).v;
  return {
    products_total: productsTotal,
    products_in_stock: totals.products,
    value: money(totals.value),
    retail_value: money(totals.retail),
    by_unit: byUnit,
    expired_value: money(expired),
  };
}

/** Nasiya qarzlari */
export function debts(db, today) {
  const rows = db
    .prepare(
      `SELECT s.id, s.code, s.date, s.customer_name, s.customer_phone, s.due_date, s.total, s.refunded,
         COALESCE((SELECT SUM(amount) FROM payments WHERE sale_id=s.id),0) AS paid
       FROM sales s WHERE s.payment_type='nasiya' AND s.status != 'qaytarilgan'`,
    )
    .all()
    .map((s) => {
      const remaining = s.total - s.refunded - s.paid;
      return { ...s, remaining, overdue: remaining > 0 && s.due_date && s.due_date < today, days_overdue: remaining > 0 && s.due_date && s.due_date < today ? daysBetween(s.due_date, today) : 0 };
    })
    .filter((s) => s.remaining > 0)
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.remaining - a.remaining);
  return { total: rows.reduce((a, r) => a + r.remaining, 0), count: rows.length, overdue_count: rows.filter((r) => r.overdue).length, rows };
}

/** To'liq hisobot */
export function fullReport(db, today, q = {}) {
  const range = resolveRange(today, q);
  const { from, to } = range;
  const grain = daysBetween(from, to) > 62 ? 'month' : 'day';

  const ps = productSales(db, from, to);
  const sold = ps.filter((p) => p.qty > 0).sort((a, b) => b.qty - a.qty);
  const stockMap = new Map(
    db.prepare('SELECT product_id, SUM(qty_remaining) q FROM batches WHERE qty_remaining>0 GROUP BY product_id').all().map((r) => [r.product_id, r.q]),
  );
  // Eng kam sotilgan: omborda qoldig'i bor, lekin kam (yoki umuman) sotilmagan
  const bottom = ps
    .filter((p) => (stockMap.get(p.id) || 0) > 0)
    .sort((a, b) => a.qty - b.qty)
    .slice(0, 10)
    .map((p) => ({ ...p, stock: round3(stockMap.get(p.id) || 0) }));

  const losses = lossBreakdown(db, from, to);
  const lossByProduct = new Map(
    db
      .prepare(`SELECT product_id, SUM(loss_value) v FROM stock_movements WHERE loss_value>0 AND ${BETWEEN('date')} GROUP BY product_id`)
      .all({ from, to })
      .map((r) => [r.product_id, r.v]),
  );
  const fruitveg = ps
    .filter((p) => ['meva', 'sabzavot'].includes(p.category_kind))
    .map((p) => ({ ...p, loss: lossByProduct.get(p.id) || 0, stock: round3(stockMap.get(p.id) || 0) }))
    .sort((a, b) => b.qty - a.qty);

  const catMap = new Map();
  ps.forEach((p) => catMap.set(p.category_name, (catMap.get(p.category_name) || 0) + p.revenue));
  const categories = [...catMap.entries()].map(([name, value]) => ({ name, value })).filter((c) => c.value > 0).sort((a, b) => b.value - a.value);

  return {
    range: { ...range, grain },
    summary: summaryFor(db, from, to),
    series: seriesFor(db, from, to, grain),
    top_products: sold.slice(0, 10),
    bottom_products: bottom,
    fruitveg: {
      kinds: ['meva', 'sabzavot'],
      rows: fruitveg,
      totals: {
        qty: round3(fruitveg.reduce((a, r) => a + r.qty, 0)),
        revenue: fruitveg.reduce((a, r) => a + r.revenue, 0),
        profit: fruitveg.reduce((a, r) => a + r.profit, 0),
        loss: fruitveg.reduce((a, r) => a + r.loss, 0),
      },
    },
    losses,
    categories,
    stock: stockNow(db, today),
    debts: debts(db, today),
  };
}
