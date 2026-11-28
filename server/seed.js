import { hashPassword } from './auth.js';
import { setSetting } from './db.js';
import { addDays, atLocal, localDate } from './util.js';
import { makeCtx } from './domain/common.js';
import { createProduct } from './domain/products.js';
import { createAndConfirmReceipt } from './domain/receipts.js';
import { createSale, returnSale } from './domain/sales.js';
import { writeOff } from './domain/stock.js';

/* ==========================================================
   DEMO ma'lumotlar. Hammasi is_demo=1 bilan belgilanadi va
   Sozlamalar → "Demo ma'lumotlarni o'chirish" orqali butunlay tozalanadi.
   Hamma qoldiq va sotuvlar haqiqiy domen funksiyalari orqali yaratiladi
   (nakladnoy → partiya → FEFO sotuv), shuning uchun raqamlar o'zaro mos.
   ========================================================== */

const CATEGORIES = [
  ['Meva', 'meva', 'emerald'], ['Sabzavot', 'sabzavot', 'emerald'], ['Oziq-ovqat', 'oziq-ovqat', 'amber'],
  ['Ichimliklar', 'ichimlik', 'indigo'], ['Kiyim-kechak', 'kiyim', 'violet'], ['Maishiy tovarlar', 'maishiy', 'slate'],
  ['Boshqa', 'boshqa', 'rose'],
];

// [nom, kategoriya, birlik, kelish, sotish, min, joy, muddat(kun)|null, boshlang'ich qoldiq, kunlik talab, yetkazuvchi]
const PRODUCTS = [
  ['Olma (Semerenko)', 'Meva', 'kg', 9000, 14000, 20, 'A-1', 25, 80, 6, 0],
  ['Banan', 'Meva', 'kg', 13000, 19000, 15, 'A-2', 7, 40, 5, 0],
  ['Uzum (Kishmish)', 'Meva', 'kg', 22000, 32000, 10, 'A-3', 10, 30, 3, 0],
  ['Pomidor', 'Sabzavot', 'kg', 7000, 12000, 20, 'B-1', 8, 60, 8, 0],
  ['Bodring', 'Sabzavot', 'kg', 6000, 10000, 15, 'B-2', 7, 35, 5, 0],
  ['Kartoshka', 'Sabzavot', 'kg', 4000, 6500, 50, 'B-3', 45, 200, 15, 0],
  ['Sut 1 L (Lactel)', 'Oziq-ovqat', 'dona', 9000, 12500, 20, 'C-1', 12, 70, 9, 1],
  ['Yogurt 350 g', 'Oziq-ovqat', 'dona', 6000, 9000, 20, 'C-2', 15, 60, 5, 1],
  ['Non (Obi non)', 'Oziq-ovqat', 'dona', 2500, 4000, 30, 'C-3', 2, 90, 40, 1],
  ['Guruch (Lazer) 1 kg', 'Oziq-ovqat', 'kg', 15000, 21000, 25, 'C-4', 300, 150, 7, 1],
  ['Coca-Cola 1.5 L', 'Ichimliklar', 'dona', 9500, 13500, 24, 'D-1', 240, 120, 10, 2],
  ['Mineral suv 1 L', 'Ichimliklar', 'dona', 3000, 5000, 30, 'D-2', 365, 200, 18, 2],
  ['Futbolka (erkaklar, M)', 'Kiyim-kechak', 'dona', 45000, 85000, 5, 'E-1', null, 25, 0.7, 2],
  ['Paypoq (3 juft)', 'Kiyim-kechak', 'quti', 18000, 32000, 10, 'E-2', null, 40, 1.2, 2],
  ['Idish yuvish vositasi 500 ml', 'Maishiy tovarlar', 'dona', 8000, 13000, 10, 'F-1', null, 45, 2, 2],
  ['Lampochka LED 12W', 'Maishiy tovarlar', 'dona', 7000, 12000, 10, 'F-2', null, 60, 1.5, 2],
];

const SUPPLIERS = [
  ['Bog‘ Fresh MChJ', 'Aziz Karimov', '+998 90 111 22 33', 'Toshkent, Chilonzor'],
  ['Sut-Oziq Distribyutsiya', 'Dilnoza Rahimova', '+998 91 222 33 44', 'Toshkent, Yunusobod'],
  ['Universal Savdo', 'Sardor Aliyev', '+998 93 333 44 55', 'Toshkent, Sergeli'],
];

/** Barqaror pseudo-tasodif (har ishga tushganda bir xil demo) */
function rng(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function seedDemo(db, now = new Date()) {
  const rand = rng();
  const today = localDate(now);
  const at = (dayOffset, hh = 12, mm = 0) => atLocal(addDays(today, dayOffset), hh, mm);

  db.transaction(() => {
    // Foydalanuvchilar
    const insUser = db.prepare('INSERT INTO users(name,email,password_hash,role,status,phone,is_demo,created_at) VALUES(?,?,?,?,?,?,1,?)');
    const hash = hashPassword('123456');
    const users = {};
    [['Demo Administrator', 'admin@sklad.uz', 'admin'], ['Demo Omborchi', 'ombor@sklad.uz', 'omborchi'], ['Demo Sotuvchi', 'sotuvchi@sklad.uz', 'sotuvchi']].forEach(([n, e, r]) => {
      const id = Number(insUser.run(n, e, hash, r, 'faol', '', now.toISOString()).lastInsertRowid);
      users[r] = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    });

    const catId = {};
    CATEGORIES.forEach(([name, kind, tone]) => {
      catId[name] = Number(db.prepare('INSERT INTO categories(name,kind,tone,is_demo) VALUES(?,?,?,0)').run(name, kind, tone).lastInsertRowid);
    });
    const supIds = SUPPLIERS.map(([name, contact, phone, address]) =>
      Number(db.prepare('INSERT INTO suppliers(name,contact,phone,address,is_demo,created_at) VALUES(?,?,?,?,1,?)').run(name, contact, phone, address, now.toISOString()).lastInsertRowid));

    const admin = users.admin;
    const ctxAt = (t, user = admin) => makeCtx(db, user, t, { demo: 1 });

    // Mahsulotlar + 30 kun oldin kelgan boshlang'ich partiyalar
    const created = PRODUCTS.map((p, i) => {
      const [name, cat, unit, cost, sell, min, loc, shelf, qty, perDay, sup] = p;
      const isFood = shelf !== null && cat !== 'Maishiy tovarlar';
      const received = addDays(today, -12);
      const res = createProduct(ctxAt(at(-12, 9)), {
        name, category_id: catId[cat], unit, cost_price: cost, sell_price: sell, min_stock: min, location: loc,
        supplier_id: supIds[sup], warn_days: cat === 'Sabzavot' || cat === 'Meva' ? 3 : 7,
        shelf_mode: isFood ? 'muddat' : cat === 'Kiyim-kechak' ? 'kafolat' : 'yoq',
        warranty_note: cat === 'Kiyim-kechak' ? 'Tikuv nuqsonlari uchun 14 kun almashtirish' : '',
        opening: { quantity: qty, cost_price: cost, produced_at: isFood ? addDays(today, -Math.min(3, shelf - 1)) : received, expiry_date: isFood ? addDays(today, shelf - Math.min(3, shelf - 1)) : null, expiry_source: 'ishlab_chiqaruvchi' },
      });
      return { id: res.product.id, name, unit, perDay, sell, cost, qty };
    });

    // Bitta partiya tez buzilishga yaqin bo'lsin: yangi kirim (3 kun oldin) bilan yaqin muddatli
    const sut = created.find((p) => p.name.startsWith('Sut'));
    const yogurt = created.find((p) => p.name.startsWith('Yogurt'));
    createAndConfirmReceipt(ctxAt(at(-3, 10)), {
      supplier_id: supIds[1], kind: 'xarid', note: 'Demo: muddati yaqin partiya',
      items: [
        { product_id: sut.id, quantity: 30, cost_price: 9000, batch_no: 'SUT-0710', produced_at: addDays(today, -9), expiry_date: addDays(today, 3), expiry_source: 'ishlab_chiqaruvchi' },
        { product_id: yogurt.id, quantity: 25, cost_price: 6000, batch_no: 'YOG-0711', produced_at: addDays(today, -10), expiry_date: addDays(today, 2), expiry_source: 'ishlab_chiqaruvchi' },
      ],
    });

    // So'nggi 11 kun savdolari (kuniga bir necha chek)
    for (let d = -11; d <= 0; d += 1) {
      const checks = 3 + Math.floor(rand() * 4);
      for (let c = 0; c < checks; c += 1) {
        const t = at(d, 9 + Math.floor(rand() * 11), Math.floor(rand() * 60));
        if (t > now) continue;
        const pickCount = 1 + Math.floor(rand() * 3);
        const items = [];
        for (let k = 0; k < pickCount; k += 1) {
          const p = created[Math.floor(rand() * created.length)];
          if (items.some((x) => x.product_id === p.id)) continue;
          const base = p.perDay >= 5 ? 1 + Math.floor(rand() * 3) : 1;
          const quantity = p.unit === 'kg' ? Math.round((0.5 + rand() * 2.5) * 10) / 10 : base;
          items.push({ product_id: p.id, quantity });
        }
        try {
          createSale(ctxAt(t, users.sotuvchi), { items, payment_type: rand() < 0.25 ? 'karta' : 'naqd' });
        } catch {
          /* qoldiq yetmasa — shu chek tashlab ketiladi */
        }
      }
    }

    // Bitta qaytarish va bitta hisobdan chiqarish (zarar hisobotida ko'rinsin)
    const lastSale = db.prepare(`SELECT s.id, si.id AS item_id FROM sales s JOIN sale_items si ON si.sale_id=s.id WHERE s.is_demo=1 ORDER BY s.id DESC LIMIT 1`).get();
    if (lastSale) {
      returnSale(ctxAt(now), lastSale.id, { kind: 'qaytarish', items: [{ sale_item_id: lastSale.item_id, quantity: 1 }], restock: true, reason: 'Mijoz fikrini o‘zgartirdi' });
    }
    const banana = created.find((p) => p.name === 'Banan');
    writeOff(ctxAt(at(-1, 18)), { product_id: banana.id, quantity: 2, reason: 'Buzilgan', note: 'Demo: qorayib qolgan' });

    setSetting(db, 'demo_seeded', '1');
  })();
}
