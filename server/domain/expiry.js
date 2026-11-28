import { daysBetween, money, round3 } from '../util.js';
import { listBatches } from './stock.js';

/* ==========================================================
   Yaroqlilik muddati nazorati (partiya bo'yicha)
   Oynalar kumulyativ: "7 kun ichida" = bugundan 7 kungacha (1 va 3 kun ham kiradi).
   ========================================================== */

export const WINDOWS = [1, 3, 7, 30];

export function expiryOverview(db, today) {
  const batches = listBatches(db, today).filter((b) => b.expiry_date);

  const expired = batches.filter((b) => b.expired);
  const upcoming = batches.filter((b) => !b.expired);

  const windows = WINDOWS.map((days) => {
    const rows = upcoming.filter((b) => b.days_left <= days);
    return {
      days,
      batches: rows.length,
      products: new Set(rows.map((r) => r.product_id)).size,
      value: rows.reduce((a, r) => a + r.value, 0),
    };
  });

  const summary = (rows) => ({
    batches: rows.length,
    products: new Set(rows.map((r) => r.product_id)).size,
    value: rows.reduce((a, r) => a + r.value, 0),
    quarantine: rows.filter((r) => r.status === 'tekshiruv').length,
  });

  return {
    today,
    expired: { ...summary(expired), rows: expired },
    windows,
    upcoming: upcoming.filter((b) => b.days_left <= 30),
    // Tez sotish kerak: 7 kun ichida tugaydigan va hali sotuvga ruxsat etilgan
    urgent: upcoming.filter((b) => b.days_left <= 7 && b.status === 'faol'),
    no_expiry_tracked: round3(batches.length),
  };
}

export const expiryValue = (rows) => money(rows.reduce((a, r) => a + r.value, 0));
export { daysBetween };
