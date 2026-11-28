/* Hisobotni CSV (Excel ochadigan, UTF-8 BOM bilan) ko'rinishiga aylantirish */

const cell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Excel formula in'ektsiyasidan himoya (=, +, -, @ bilan boshlangan matn)
  const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const line = (arr) => arr.map(cell).join(',');

export function reportToCsv(r) {
  const s = r.summary;
  const out = [];
  out.push(line(['Sklad Pro hisoboti']), line(['Davr', `${r.range.from} — ${r.range.to}`]), '');

  out.push(line(['UMUMIY KO‘RSATKICHLAR', 'Qiymat']));
  [
    ['Sotuvlar soni', s.sales_count],
    ['Sotilgan miqdor', s.sold_qty],
    ['Tushum (qaytarishlarsiz), so‘m', s.revenue],
    ['Kassaga tushgan pul, so‘m', s.cash_received],
    ['Tannarx, so‘m', s.cogs],
    ['Yalpi foyda, so‘m', s.gross_profit],
    ['Rentabellik, %', s.margin_pct],
    ['Zarar (buzilgan/muddati o‘tgan/hisobdan chiqarilgan), so‘m', s.losses],
    ['Sof foyda, so‘m', s.net_profit],
    ['Xarid xarajati (zarar emas), so‘m', s.purchases_amount],
    ['Xarid qilingan miqdor', s.purchased_qty],
    ['Qaytarishlar summasi, so‘m', s.refunds],
    ['Chegirmalar, so‘m', s.discounts],
  ].forEach((row) => out.push(line(row)));

  out.push('', line(['KUNLIK/OYLIK DINAMIKA', 'Tushum', 'Tannarx', 'Yalpi foyda', 'Xarid', 'Zarar']));
  r.series.forEach((x) => out.push(line([x.label, x.revenue, x.cogs, x.gross_profit, x.purchases, x.losses])));

  out.push('', line(['ENG KO‘P SOTILGAN', 'Sotildi', 'Birlik', 'Tushum', 'Foyda']));
  r.top_products.forEach((p) => out.push(line([p.name, p.qty, p.unit, p.revenue, p.profit])));

  out.push('', line(['ENG KAM SOTILGAN (qoldig‘i bor)', 'Sotildi', 'Birlik', 'Qoldiq']));
  r.bottom_products.forEach((p) => out.push(line([p.name, p.qty, p.unit, p.stock])));

  out.push('', line(['MEVA VA SABZAVOT', 'Sotildi', 'Birlik', 'Tushum', 'Foyda', 'Zarar', 'Qoldiq']));
  r.fruitveg.rows.forEach((p) => out.push(line([p.name, p.qty, p.unit, p.revenue, p.profit, p.loss, p.stock])));

  out.push('', line(['ZARAR SABABLARI', 'Soni', 'Zarar summasi']));
  r.losses.by_reason.forEach((x) => out.push(line([x.reason, x.qty, x.value])));

  out.push('', line(['NASIYA QARZLAR', 'Chek', 'Qarz', 'Muddat']));
  r.debts.rows.forEach((d) => out.push(line([d.customer_name, d.code, d.remaining, d.due_date])));

  out.push('', line(['OMBOR (hozir)', 'Qiymat']));
  out.push(line(['Mahsulot turlari (qoldig‘i bor)', r.stock.products_in_stock]));
  out.push(line(['Ombor qiymati (kelish narxida), so‘m', r.stock.value]));
  out.push(line(['Ombor qiymati (sotish narxida), so‘m', r.stock.retail_value]));
  out.push(line(['Muddati o‘tgan tovar qiymati, so‘m', r.stock.expired_value]));

  return `﻿${out.join('\r\n')}\r\n`;
}
