import { TZ_SQL, addDays, daysBetween, money, round3 } from '../util.js';

/* ==========================================================
   AI Sale maslahatchisi — chegirma tavsiyasi.

   Tavsiya HECH QACHON avtomatik qo'llanmaydi: u "taklif" bo'lib, admin tasdiqlagach narx o'zgaradi.

   Hisob-kitob (barchasi bazadagi haqiqiy ma'lumotdan):
   - sotuv tezligi = oxirgi N kunda sotilgan (qaytarilganlarsiz) / N
   - chegirma tanlanadi: partiya muddatigacha (yoki 30 kunda) qoldiqni sotish uchun
     kerakli eng kichik foiz, narx tannarxdan past tushmaydigan chegarada
   - TAXMIN: chegirma talabni oshirishi "elastiklik" koeffitsiyenti bilan modellashtiriladi.
     Bu faraz — haqiqiy natija boshqacha bo'lishi mumkin (UI da shunday deb yoziladi).
   ========================================================== */

export const TIERS = [5, 10, 15, 20, 25, 30, 40, 50];
export const ELASTICITY = 2.0; // chegirma 10% → talab +20% (faraz)
export const NO_SALES_DAYS = 90; // sotuv tarixi yo'q bo'lsa: qoldiq 90 kunda sotiladi deb faraz
export const SLOW_HORIZON = 30; // sekin sotiladigan tovar uchun maqsad: 30 kunda qoldiqning yarmi
const roundTo100 = (n) => Math.round(n / 100) * 100;
const ceilTo100 = (n) => Math.ceil(n / 100) * 100;

/** Mahsulotlar bo'yicha kunlik sotuv tezligi */
export function velocities(db, today) {
  const first = db.prepare(`SELECT MIN(date(date,${TZ_SQL})) d FROM sales`).get().d;
  const window = first ? Math.min(30, Math.max(7, daysBetween(first, today) + 1)) : 30;
  const from = addDays(today, -(window - 1));
  const rows = db
    .prepare(
      `SELECT si.product_id AS pid, SUM(si.quantity - si.returned_qty) AS q
       FROM sale_items si JOIN sales s ON s.id=si.sale_id
       WHERE date(s.date,${TZ_SQL}) BETWEEN ? AND ?
       GROUP BY si.product_id`,
    )
    .all(from, today);
  const map = new Map(rows.map((r) => [r.pid, r.q / window]));
  return { map, window };
}

/** Chegirma rejasi: bitta partiya/mahsulot uchun */
export function planDiscount({ sell, cost, qty, daysLeft, v, horizon }) {
  const baseV = v > 0 ? v : qty / NO_SALES_DAYS;
  const H = daysLeft ?? horizon ?? SLOW_HORIZON;
  const target = daysLeft !== null && daysLeft !== undefined ? qty * 0.95 : qty * 0.5;
  const baseSold = baseV * H;
  const needsDiscount = baseSold < target;

  const maxPct = sell > 0 ? Math.max(0, Math.floor((1 - cost / sell) * 100)) : 0; // narx tannarxdan pastga tushmasin
  const candidates = TIERS.filter((p) => p <= maxPct);

  let chosen = null;
  let cannotClear = false;
  if (needsDiscount) {
    chosen = candidates.find((p) => baseV * (1 + (ELASTICITY * p) / 100) * H >= target) ?? null;
    if (chosen === null) {
      cannotClear = true;
      chosen = candidates.length ? candidates[candidates.length - 1] : 0;
    }
  } else {
    chosen = 0;
  }

  let newPrice = chosen > 0 ? roundTo100(sell * (1 - chosen / 100)) : sell;
  if (newPrice < cost && chosen > 0) newPrice = Math.min(sell, ceilTo100(cost));
  const pct = sell > 0 ? Math.round((1 - newPrice / sell) * 1000) / 10 : 0;
  const vd = baseV * (1 + (ELASTICITY * pct) / 100);
  const estUnits = Math.min(qty, vd * H);
  const unitProfit = newPrice - cost;

  return {
    needs_discount: needsDiscount,
    cannot_clear: cannotClear,
    discount_pct: pct,
    new_price: newPrice,
    below_cost: newPrice < cost,
    est_days_to_sell: vd > 0 ? Math.round((qty / vd) * 10) / 10 : null,
    est_units: round3(estUnits),
    est_unit_profit: unitProfit,
    est_total_profit: money(estUnits * unitProfit),
    base_velocity: baseV,
    velocity_after: vd,
  };
}

/**
 * Tavsiyalar ro'yxati.
 * 1) muddat_yaqin — sotuvga yaroqli partiya muddati 30 kun ichida va joriy tezlikda sotilmaydi
 * 2) sekin_sotiladi — muddatsiz/uzoq muddatli, lekin 30 kunda qoldiqning ~yarmi sotilmaydigan tovar
 */
export function saleSuggestions(db, today) {
  const { map: vel, window } = velocities(db, today);
  const out = [];
  const seen = new Set();

  const active = new Map(
    db
      .prepare(`SELECT product_id, id, status FROM promotions WHERE status IN ('taklif','tasdiqlangan')`)
      .all()
      .map((p) => [p.product_id, p]),
  );

  const products = new Map(
    db
      .prepare(`SELECT p.*, c.name AS category_name, c.kind AS category_kind FROM products p JOIN categories c ON c.id=p.category_id WHERE p.archived=0`)
      .all()
      .map((p) => [p.id, p]),
  );

  // 1) Muddati yaqin partiyalar (har mahsulotning eng yaqin yaroqli partiyasi)
  const batches = db
    .prepare(
      `SELECT * FROM batches WHERE qty_remaining>0 AND status='faol' AND expiry_date IS NOT NULL AND expiry_date >= ? AND expiry_date <= ?
       ORDER BY expiry_date, id`,
    )
    .all(today, addDays(today, 30));

  for (const b of batches) {
    const p = products.get(b.product_id);
    if (!p || seen.has(p.id)) continue;
    const daysLeft = daysBetween(today, b.expiry_date);
    const v = vel.get(p.id) || 0;
    // Shu mahsulotning shu muddatgacha yetadigan umumiy qoldig'i: eng yaqin partiya va undan oldingilar
    const qty = round3(batches.filter((x) => x.product_id === p.id && x.expiry_date === b.expiry_date).reduce((a, x) => a + x.qty_remaining, 0));
    const plan = planDiscount({ sell: p.sell_price, cost: b.cost_price, qty, daysLeft, v });
    if (!plan.needs_discount) continue;
    seen.add(p.id);
    out.push(buildRow(p, b, 'muddat_yaqin', daysLeft, qty, plan, window, active, today));
  }

  // 2) Sekin sotiladigan tovarlar
  const stockRows = db
    .prepare(
      `SELECT product_id, SUM(qty_remaining) qty, SUM(qty_remaining*cost_price)/SUM(qty_remaining) AS avg_cost, SUM(qty_remaining*cost_price) AS value
       FROM batches WHERE qty_remaining>0 AND status='faol' AND (expiry_date IS NULL OR expiry_date >= ?) GROUP BY product_id`,
    )
    .all(today);
  for (const r of stockRows) {
    const p = products.get(r.product_id);
    if (!p || seen.has(p.id) || r.qty <= 0) continue;
    const v = vel.get(p.id) || 0;
    const coverDays = v > 0 ? r.qty / v : Infinity;
    if (coverDays < 60 || r.value < 50000) continue; // 60 kundan kam zaxira — normal; juda arzon tovar — ahamiyatsiz
    const plan = planDiscount({ sell: p.sell_price, cost: r.avg_cost, qty: r.qty, daysLeft: null, v, horizon: SLOW_HORIZON });
    if (!plan.needs_discount || plan.discount_pct <= 0) continue;
    seen.add(p.id);
    out.push(buildRow(p, null, 'sekin_sotiladi', null, round3(r.qty), plan, window, active, today, r.avg_cost));
  }

  // Dolzarblik: avval muddati eng yaqin, keyin qiymati katta
  out.sort((a, b) => (a.days_left ?? 999) - (b.days_left ?? 999) || b.stock_value - a.stock_value);
  return out;
}

function buildRow(p, batch, reason, daysLeft, qty, plan, window, active, today, avgCost) {
  const cost = batch ? batch.cost_price : Math.round(avgCost);
  const notes = [];
  if (plan.cannot_clear) notes.push('Tannarxdan past tushmasdan bu qoldiq muddatgacha sotilmasligi mumkin — hisobdan chiqarish yoki ulgurji sotuvni ko‘rib chiqing.');
  if (plan.below_cost) notes.push('Diqqat: yangi narx tannarxdan past!');
  if (plan.est_unit_profit <= 0 && !plan.below_cost) notes.push('Chegirmadan keyin foyda deyarli qolmaydi.');
  if (!(plan.base_velocity > 0) || (window && plan.base_velocity === qty / 90)) notes.push(`Sotuv tarixi yo‘q — qoldiq ${90} kunda sotiladi deb faraz qilindi.`);
  notes.push(`Taxmin: chegirma talabni ${ELASTICITY}× ta’sirda oshiradi deb hisoblandi (haqiqiy natija farq qilishi mumkin).`);

  const act = active.get(p.id) || null;
  return {
    product_id: p.id,
    product_name: p.name,
    sku: p.sku,
    unit: p.unit,
    image: p.image,
    category_name: p.category_name,
    batch_id: batch?.id ?? null,
    batch_no: batch?.batch_no ?? null,
    expiry_date: batch?.expiry_date ?? null,
    reason,
    days_left: daysLeft,
    qty,
    stock_value: money(qty * cost),
    cost_price: cost,
    current_price: p.sell_price,
    discount_pct: plan.discount_pct,
    new_price: plan.new_price,
    below_cost: plan.below_cost,
    cannot_clear: plan.cannot_clear,
    need_days: daysLeft ?? SLOW_HORIZON,
    est_days_to_sell: plan.est_days_to_sell,
    est_units: plan.est_units,
    est_unit_profit: plan.est_unit_profit,
    est_total_profit: plan.est_total_profit,
    velocity_per_day: Math.round(plan.base_velocity * 100) / 100,
    velocity_window_days: window,
    notes,
    promotion: act ? { id: act.id, status: act.status } : null,
    generated_on: today,
  };
}
