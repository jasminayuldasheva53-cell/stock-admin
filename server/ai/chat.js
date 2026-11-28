import { addDays, daysBetween, normalizeText, round3 } from '../util.js';
import { listProducts } from '../domain/products.js';
import { expiryOverview } from '../domain/expiry.js';
import { debts, productSales, summaryFor, lossBreakdown } from '../domain/reports.js';
import { saleSuggestions } from './advisor.js';

/* ==========================================================
   AI yordamchi (chat).

   Savolni tushunadi (kalit so'z/maqsad aniqlash), so'ng javob uchun kerakli raqamlarni
   HAR SAFAR BAZADAN hisoblaydi. Uydirma raqam yo'q: bazada javob topilmasa — shuni aytadi.
   (Xohlasangiz, bu yerga LLM ulash mumkin: u faqat shu funksiyalar natijasini matnga aylantiradi.)
   ========================================================== */

const fmt = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const som = (n) => `${fmt(n)} so‘m`;
const qty = (n, unit = '') => `${String(round3(n)).replace('.', ',')}${unit ? ` ${unit}` : ''}`;

const has = (t, ...words) => words.some((w) => t.includes(w));

function periodOf(t, today, fallback = 'month') {
  if (has(t, 'kecha')) { const d = addDays(today, -1); return { key: 'yesterday', label: 'kecha', from: d, to: d }; }
  if (has(t, 'bugun')) return { key: 'day', label: 'bugun', from: today, to: today };
  if (has(t, 'hafta')) return { key: 'week', label: 'oxirgi 7 kun', from: addDays(today, -6), to: today };
  if (has(t, ' yil', 'yillik', 'yil ')) return { key: 'year', label: 'shu yil', from: `${today.slice(0, 4)}-01-01`, to: today };
  if (has(t, ' oy', 'oylik', 'oy ')) return { key: 'month', label: 'shu oy', from: `${today.slice(0, 8)}01`, to: today };
  if (fallback === 'last30') return { key: 'last30', label: 'oxirgi 30 kun', from: addDays(today, -29), to: today };
  return { key: 'month', label: 'shu oy', from: `${today.slice(0, 8)}01`, to: today };
}

const HELP = [
  'Qaysi mahsulotni bugun sale qilishim kerak?',
  'Bu oy qancha foyda qildim?',
  'Qaysi sabzavot ko‘p sotildi?',
  'Muddati yaqin mahsulotlar qaysilar?',
  'Qaysi tovarlar kam qoldi?',
  'Bugun qancha tushum bo‘ldi?',
  'Omborda qancha tovar qiymati bor?',
  'Nasiya qarzlar qancha?',
];

export function chat(db, today, message) {
  const raw = String(message || '').trim();
  const t = ` ${normalizeText(raw)} `;
  if (!raw) return { intent: 'bosh', answer: 'Savolingizni yozing.', suggestions: HELP };

  // 1) Sale / chegirma
  if (has(t, ' sale', 'chegirma', 'aksiya', 'arzonlash')) {
    const list = saleSuggestions(db, today);
    if (!list.length) return { intent: 'sale', answer: 'Hozir chegirma talab qiladigan mahsulot topilmadi: muddati yaqin yoki sekin sotiladigan tovarlar yo‘q.', source: ['batches', 'sales'] };
    const top = list.slice(0, 5);
    return {
      intent: 'sale',
      answer:
        `Bugun sale qilish tavsiya etiladigan ${list.length} ta mahsulot bor. Eng dolzarblari:\n` +
        top.map((s, i) => `${i + 1}. ${s.product_name} — ${s.discount_pct}% (${som(s.current_price)} → ${som(s.new_price)})${s.days_left !== null ? `, muddatigacha ${s.days_left} kun` : ', sekin sotiladi'}, qoldiq ${qty(s.qty, s.unit)}`).join('\n') +
        '\nChegirma avtomatik qo‘llanmaydi — “Sale tavsiyalari” sahifasida admin tasdiqlaydi.',
      table: { columns: ['Mahsulot', 'Joriy narx', 'Taklif narx', 'Chegirma', 'Qoldiq', 'Kun'], rows: top.map((s) => [s.product_name, som(s.current_price), som(s.new_price), `${s.discount_pct}%`, qty(s.qty, s.unit), s.days_left ?? '—']) },
      source: ['batches', 'sales'],
    };
  }

  // 2) Muddat
  if (has(t, 'muddat', 'yaroqli', 'buzil', 'eskir')) {
    const o = expiryOverview(db, today);
    const m = t.match(/(\d+)\s*kun/);
    const days = m ? Number(m[1]) : 7;
    if (has(t, "o'tgan", 'otgan', 'tugagan')) {
      const rows = o.expired.rows.slice(0, 10);
      return {
        intent: 'muddat_otgan',
        answer: o.expired.batches ? `Muddati o‘tgan ${o.expired.batches} ta partiya (${o.expired.products} ta mahsulot) bor, jami ${som(o.expired.value)} (kelish narxida). Ular sotuvdan bloklangan.` : 'Muddati o‘tgan partiya yo‘q.',
        table: rows.length ? { columns: ['Mahsulot', 'Partiya', 'Muddat', 'Qoldiq'], rows: rows.map((b) => [b.product_name, b.batch_no, b.expiry_date, qty(b.qty_remaining, b.unit)]) } : undefined,
        source: ['batches'],
      };
    }
    const rows = o.upcoming.filter((b) => b.days_left <= days);
    return {
      intent: 'muddat_yaqin',
      answer: rows.length ? `${days} kun ichida muddati tugaydigan ${rows.length} ta partiya bor (jami ${som(rows.reduce((a, r) => a + r.value, 0))}). Muddati o‘tganlar: ${o.expired.batches} ta.` : `${days} kun ichida muddati tugaydigan partiya yo‘q. Muddati o‘tganlar: ${o.expired.batches} ta.`,
      table: rows.length ? { columns: ['Mahsulot', 'Partiya', 'Muddat', 'Kun', 'Qoldiq'], rows: rows.slice(0, 12).map((b) => [b.product_name, b.batch_no, b.expiry_date, b.days_left, qty(b.qty_remaining, b.unit)]) } : undefined,
      source: ['batches'],
    };
  }

  // 3) Kam qolgan
  if (has(t, 'kam qol', 'tugay', 'tugab', 'tugag', 'zaxira')) {
    const low = listProducts(db, today).filter((p) => p.stock <= p.min_stock).sort((a, b) => a.stock / (a.min_stock || 1) - b.stock / (b.min_stock || 1));
    return {
      intent: 'kam_qoldiq',
      answer: low.length ? `${low.length} ta mahsulot minimal qoldiqdan past (${low.filter((p) => p.stock <= 0).length} tasi butunlay tugagan).` : 'Hamma mahsulot minimal qoldiqdan yuqori.',
      table: low.length ? { columns: ['Mahsulot', 'Qoldiq', 'Minimal'], rows: low.slice(0, 12).map((p) => [p.name, qty(p.stock, p.unit), qty(p.min_stock, p.unit)]) } : undefined,
      source: ['batches', 'products'],
    };
  }

  // 4) Qarz
  if (has(t, 'qarz', 'nasiya')) {
    const d = debts(db, today);
    return {
      intent: 'qarz',
      answer: d.count ? `Nasiya qarzlar jami ${som(d.total)} (${d.count} ta sotuv, ${d.overdue_count} tasining muddati o‘tgan).` : 'Ochiq nasiya qarz yo‘q.',
      table: d.rows.length ? { columns: ['Mijoz', 'Chek', 'Qarz', 'Muddat'], rows: d.rows.slice(0, 10).map((r) => [r.customer_name, r.code, som(r.remaining), r.due_date || '—']) } : undefined,
      source: ['sales', 'payments'],
    };
  }

  // 5) Eng ko'p / eng kam sotilgan
  const kind = has(t, 'sabzavot') ? 'sabzavot' : has(t, 'meva') ? 'meva' : has(t, 'kiyim') ? 'kiyim' : null;
  const isTop = has(t, "ko'p sotil", 'kop sotil', 'eng ko', 'ommabop', 'xit', 'top');
  const isBottom = has(t, "kam sotil", 'eng kam', 'sotilmay', 'sotilmagan');
  if (isTop || isBottom) {
    const p = periodOf(t, today, 'last30');
    let rows = productSales(db, p.from, p.to);
    if (kind) rows = rows.filter((r) => r.category_kind === kind);
    rows = isBottom ? rows.sort((a, b) => a.qty - b.qty) : rows.filter((r) => r.qty > 0).sort((a, b) => b.qty - a.qty);
    rows = rows.slice(0, 6);
    return {
      intent: isBottom ? 'eng_kam' : 'eng_kop',
      answer: rows.length
        ? `${p.label[0].toUpperCase()}${p.label.slice(1)} ${kind ? `${kind} bo‘yicha ` : ''}${isBottom ? 'eng kam' : 'eng ko‘p'} sotilgan: ${rows.map((r) => `${r.name} (${qty(r.qty, r.unit)})`).join(', ')}.`
        : `${p.label} davrida ${kind ? `${kind} bo‘yicha ` : ''}sotuv topilmadi.`,
      table: rows.length ? { columns: ['Mahsulot', 'Sotildi', 'Tushum', 'Foyda'], rows: rows.map((r) => [r.name, qty(r.qty, r.unit), som(r.revenue), som(r.profit)]) } : undefined,
      period: p,
      source: ['sales'],
    };
  }

  // 6) Zarar
  if (has(t, 'zarar', 'hisobdan chiq', 'chiqarilgan')) {
    const p = periodOf(t, today);
    const l = lossBreakdown(db, p.from, p.to);
    return {
      intent: 'zarar',
      answer: l.total ? `${p.label[0].toUpperCase()}${p.label.slice(1)} davrida buzilgan, muddati o‘tgan va hisobdan chiqarilgan tovar zarari: ${som(l.total)}.` : `${p.label[0].toUpperCase()}${p.label.slice(1)} davrida zarar yozilmagan.`,
      table: l.by_reason.length ? { columns: ['Sabab', 'Soni', 'Zarar'], rows: l.by_reason.map((r) => [r.reason, qty(r.qty), som(r.value)]) } : undefined,
      period: p,
      source: ['stock_movements'],
    };
  }

  // 7) Moliyaviy ko'rsatkichlar
  if (has(t, 'foyda', 'tushum', 'savdo', 'sotuv', 'xarid', 'daromad')) {
    const p = periodOf(t, today);
    const s = summaryFor(db, p.from, p.to);
    const cap = `${p.label[0].toUpperCase()}${p.label.slice(1)}`;
    if (has(t, 'xarid') && !has(t, 'foyda')) {
      return { intent: 'xarid', answer: `${cap} davrida xaridga ${som(s.purchases_amount)} sarflandi (${s.purchases_count} ta tasdiqlangan nakladnoy). Bu zarar emas — ombor qiymatiga qo‘shiladi.`, period: p, source: ['receipts'] };
    }
    if (has(t, 'foyda')) {
      return {
        intent: 'foyda',
        answer: `${cap} davrida yalpi foyda ${som(s.gross_profit)} (tushum ${som(s.revenue)}, tannarx ${som(s.cogs)}, rentabellik ${String(s.margin_pct).replace('.', ',')}%). Zarar (buzilgan/muddati o‘tgan va h.k.): ${som(s.losses)}, shundan keyin sof foyda ${som(s.net_profit)}. Xaridga sarflangan ${som(s.purchases_amount)} foydadan ayirilmaydi.`,
        period: p,
        table: { columns: ['Ko‘rsatkich', 'Qiymat'], rows: [['Tushum', som(s.revenue)], ['Tannarx', som(s.cogs)], ['Yalpi foyda', som(s.gross_profit)], ['Zarar', som(s.losses)], ['Sof foyda', som(s.net_profit)], ['Xarid xarajati', som(s.purchases_amount)]] },
        source: ['sales', 'batches', 'stock_movements'],
      };
    }
    return {
      intent: 'tushum',
      answer: `${cap} davrida tushum ${som(s.revenue)} (${s.sales_count} ta sotuv${s.refunds ? `, qaytarilgan ${som(s.refunds)}` : ''}). Yalpi foyda: ${som(s.gross_profit)}.`,
      period: p,
      source: ['sales'],
    };
  }

  // 8) Ombor qiymati / mahsulot qoldig'i
  if (has(t, 'ombor', 'qoldiq', 'qancha bor', 'bormi', 'qiymat')) {
    const products = listProducts(db, today);
    const words = t.split(' ').filter((w) => w.length >= 4 && !['ombor', 'qoldiq', 'qancha', 'bormi', 'qiymat', 'tovar', 'mahsulot', 'omborda'].includes(w));
    const found = products.filter((p) => words.some((w) => normalizeText(p.name).split(' ').some((x) => x.startsWith(w) || w.startsWith(x.slice(0, Math.max(4, x.length - 2))) && x.length >= 4)));
    if (found.length && !has(t, 'qiymat')) {
      return {
        intent: 'qoldiq',
        answer: found.slice(0, 5).map((p) => `${p.name}: ${qty(p.stock, p.unit)}${p.expired_qty > 0 ? ` (shundan ${qty(p.expired_qty, p.unit)} muddati o‘tgan)` : ''}${p.next_expiry ? `, eng yaqin muddat ${p.next_expiry} (${daysBetween(today, p.next_expiry)} kun)` : ''}`).join('\n'),
        source: ['batches'],
      };
    }
    const value = products.reduce((a, p) => a + p.stock_value, 0);
    return {
      intent: 'ombor_qiymati',
      answer: `Omborda ${products.filter((p) => p.stock > 0).length} ta mahsulot turi bor, jami qiymati ${som(value)} (kelish narxida).`,
      source: ['batches'],
    };
  }

  return {
    intent: 'nomalum',
    answer: 'Kechirasiz, bu savolga bazadan ishonchli javob topa olmadim — raqamlarni o‘ylab topmayman. Quyidagicha savollar bera olasiz:',
    suggestions: HELP,
  };
}

export const CHAT_HELP = HELP;
