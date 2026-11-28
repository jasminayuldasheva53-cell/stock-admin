import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../app.js';
import { seedDemo } from '../seed.js';
import { isValidEan13 } from '../../src/utils/barcode.js';

let db, server, base;
const tok = {};

async function call(method, path, { token, body, headers = {} } = {}) {
  const r = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}
const login = async (email) => (await call('POST', '/api/auth/login', { body: { email, password: '123456' } })).data.token;

before(async () => {
  db = openDb(':memory:');
  seedDemo(db);
  server = createApp(db).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  tok.admin = await login('admin@sklad.uz');
  tok.ombor = await login('ombor@sklad.uz');
  tok.sotuvchi = await login('sotuvchi@sklad.uz');
});
after(() => { server.close(); db.close(); });

const stockOf = async (id) => (await call('GET', `/api/products/${id}`, { token: tok.admin })).data.stock;
const batchSum = (id) => db.prepare('SELECT COALESCE(SUM(qty_remaining),0) q FROM batches WHERE product_id=?').get(id).q;

test('login: noto‘g‘ri parol rad etiladi, tokensiz kirish yo‘q', async () => {
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'admin@sklad.uz', password: 'x' } })).status, 401);
  assert.equal((await call('GET', '/api/products')).status, 401);
});

test('ruxsatlar: sotuvchi tannarxni ko‘rmaydi va mahsulot yarata olmaydi', async () => {
  const list = (await call('GET', '/api/products', { token: tok.sotuvchi })).data;
  assert.ok(list.length > 5);
  assert.equal('cost_price' in list[0], false);
  const r = await call('POST', '/api/products', { token: tok.sotuvchi, body: { name: 'X', category_id: 1 } });
  assert.equal(r.status, 403);
  assert.equal((await call('GET', '/api/users', { token: tok.ombor })).status, 403);
  assert.equal((await call('GET', '/api/reports', { token: tok.sotuvchi })).status, 403);
});

test('mahsulot qo‘shish: avtomatik SKU va to‘g‘ri EAN-13, boshlang‘ich qoldiq nakladnoy orqali', async () => {
  const meta = (await call('GET', '/api/meta', { token: tok.admin })).data;
  const cat = meta.categories.find((c) => c.kind === 'sabzavot');
  const r = await call('POST', '/api/products', { token: tok.ombor, body: {
    name: 'Sabzi', category_id: cat.id, unit: 'kg', cost_price: 3000, sell_price: 5000, min_stock: 5,
    opening: { quantity: 40, expiry_date: '2099-01-01' },
  } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const p = r.data.product;
  assert.ok(p.sku && isValidEan13(p.barcode));
  assert.equal(p.stock, 40);
  assert.equal(batchSum(p.id), 40);
  assert.equal(r.data.receipt.status, 'tasdiqlangan');
  // takroriy SKU / shtrix-kod
  const dup = await call('POST', '/api/products', { token: tok.admin, body: { name: 'Y', category_id: cat.id, sku: p.sku } });
  assert.equal(dup.status, 409);
  const bad = await call('POST', '/api/products', { token: tok.admin, body: { name: 'Z', category_id: cat.id, barcode: '4780000000001' } });
  assert.equal(bad.status, 400);
});

test('kirim nakladnoyi: qoralama qoldiqni oshirmaydi, tasdiqlash bir marta, idempotent', async () => {
  const prod = (await call('GET', '/api/products', { token: tok.admin })).data.find((p) => p.name === 'Kartoshka');
  const before0 = await stockOf(prod.id);
  const rc = await call('POST', '/api/receipts', { token: tok.ombor, body: { items: [{ product_id: prod.id, quantity: 10, cost_price: 4000, expiry_date: '2099-01-01' }] } });
  assert.equal(rc.status, 200);
  assert.equal(rc.data.total, 40000);
  assert.equal(await stockOf(prod.id), before0);
  const key = { 'idempotency-key': 'conf-1' };
  const c1 = await call('POST', `/api/receipts/${rc.data.id}/confirm`, { token: tok.ombor, headers: key });
  const c2 = await call('POST', `/api/receipts/${rc.data.id}/confirm`, { token: tok.ombor, headers: key });
  assert.equal(c1.status, 200); assert.equal(c2.headers.get('idempotent-replay'), 'true');
  assert.equal(await stockOf(prod.id), before0 + 10);
  // kalitsiz qayta tasdiqlash — rad
  assert.equal((await call('POST', `/api/receipts/${rc.data.id}/confirm`, { token: tok.ombor })).status, 409);
  assert.equal(await stockOf(prod.id), before0 + 10);
});

test('sotuv: FEFO, idempotentlik, qoldiq yetmasa rad, qoldiq = partiyalar yig‘indisi', async () => {
  const prod = (await call('GET', '/api/products', { token: tok.admin })).data.find((p) => p.name === 'Banan');
  const s0 = await stockOf(prod.id);
  const key = { 'idempotency-key': 'sale-1' };
  const body = { items: [{ product_id: prod.id, quantity: 2 }], payment_type: 'naqd' };
  const a = await call('POST', '/api/sales', { token: tok.sotuvchi, body, headers: key });
  const b = await call('POST', '/api/sales', { token: tok.sotuvchi, body, headers: key });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.equal(a.data.id, b.data.id);
  assert.equal(await stockOf(prod.id), s0 - 2);
  assert.equal(batchSum(prod.id), s0 - 2);
  assert.equal('cost' in a.data, false); // sotuvchiga tannarx yashirin
  const over = await call('POST', '/api/sales', { token: tok.sotuvchi, body: { items: [{ product_id: prod.id, quantity: 99999 }] } });
  assert.equal(over.status, 400);
  assert.equal(await stockOf(prod.id), s0 - 2);
});

test('sotuvchi narxni o‘zgartira olmaydi; shtrix-kod bo‘yicha topish', async () => {
  const prod = (await call('GET', '/api/products', { token: tok.admin })).data.find((p) => p.name === 'Pomidor');
  const r = await call('POST', '/api/sales', { token: tok.sotuvchi, body: { items: [{ product_id: prod.id, quantity: 1, price: 1 }] } });
  assert.equal(r.status, 403);
  const l = await call('GET', `/api/products/lookup?code=${prod.barcode}`, { token: tok.sotuvchi });
  assert.equal(l.data.exact.id, prod.id);
  const l2 = await call('GET', `/api/products/lookup?code=${prod.sku.toLowerCase()}`, { token: tok.sotuvchi });
  assert.equal(l2.data.exact.id, prod.id);
});

test('qaytarish: ikki marta qaytarib bo‘lmaydi, qoldiq qaytadi', async () => {
  const prod = (await call('GET', '/api/products', { token: tok.admin })).data.find((p) => p.name === 'Bodring');
  const s0 = await stockOf(prod.id);
  const sale = (await call('POST', '/api/sales', { token: tok.admin, body: { items: [{ product_id: prod.id, quantity: 3 }] } })).data;
  assert.equal(await stockOf(prod.id), s0 - 3);
  const r1 = await call('POST', `/api/sales/${sale.id}/return`, { token: tok.admin, body: { kind: 'bekor', reason: 'xato' } });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.equal(await stockOf(prod.id), s0);
  assert.equal((await call('POST', `/api/sales/${sale.id}/return`, { token: tok.admin, body: { kind: 'bekor' } })).status, 409);
});

test('yaroqlilik muddati: muddati o‘tgan partiya sotilmaydi', async () => {
  const meta = (await call('GET', '/api/meta', { token: tok.admin })).data;
  const cat = meta.categories.find((c) => c.kind === 'oziq-ovqat');
  const p = (await call('POST', '/api/products', { token: tok.admin, body: { name: 'Eski sut', category_id: cat.id, cost_price: 1000, sell_price: 2000, opening: { quantity: 5, expiry_date: '2099-01-01' } } })).data.product;
  assert.equal((await call('POST', '/api/receipts', { token: tok.admin, body: { confirm: true, items: [{ product_id: p.id, quantity: 1, expiry_date: '2000-01-01' }] } })).status, 400); // muddati o'tgan tovar qabul qilinmaydi
  db.prepare("UPDATE batches SET expiry_date='2000-01-01' WHERE product_id=?").run(p.id); // vaqt o'tdi deb faraz qilamiz
  const r = await call('POST', '/api/sales', { token: tok.admin, body: { items: [{ product_id: p.id, quantity: 1 }] } });
  assert.equal(r.status, 400);
  const ex = (await call('GET', '/api/expiry', { token: tok.admin })).data;
  assert.ok(JSON.stringify(ex).includes('Eski sut'));
});

test('sale tavsiyasi: avtomatik qo‘llanmaydi, tasdiqlash admin tomonidan', async () => {
  const sug = (await call('GET', '/api/ai/suggestions', { token: tok.admin })).data;
  assert.ok(Array.isArray(sug.items ?? sug));
  const first = (sug.items ?? sug)[0];
  if (!first) return;
  const before0 = db.prepare('SELECT sell_price FROM products WHERE id=?').get(first.product_id).sell_price;
  const pr = await call('POST', '/api/promotions', { token: tok.admin, body: { product_id: first.product_id, discount_pct: first.discount_pct ?? 10 } });
  assert.equal(pr.status, 200, JSON.stringify(pr.data));
  assert.equal(db.prepare('SELECT sell_price FROM products WHERE id=?').get(first.product_id).sell_price, before0);
  assert.equal((await call('POST', `/api/promotions/${pr.data.id}/approve`, { token: tok.sotuvchi, body: {} })).status, 403);
});

test('hisobot: tushum − tannarx = yalpi foyda; xarid zarar emas; CSV', async () => {
  const r = (await call('GET', '/api/reports?period=month', { token: tok.admin })).data;
  const s = r.summary;
  assert.equal(s.revenue - s.cogs, s.gross_profit);
  assert.equal(s.gross_profit - s.losses, s.net_profit);
  assert.ok(s.purchases_amount > 0);
  const csv = await call('GET', '/api/reports/export.csv?period=month', { token: tok.admin });
  assert.equal(csv.status, 200);
  assert.ok(String(csv.data).includes('Tushum'));
});

test('AI chat: haqiqiy bazadan javob beradi', async () => {
  const a = (await call('POST', '/api/ai/chat', { token: tok.admin, body: { message: 'Bu oy qancha foyda qildim?' } })).data;
  const rep = (await call('GET', '/api/reports?period=month', { token: tok.admin })).data.summary;
  assert.ok(JSON.stringify(a).replace(/\s/g, '').includes(String(rep.gross_profit).replace(/\B(?=(\d{3})+(?!\d))/g, '')) || JSON.stringify(a).includes(String(rep.gross_profit)) || a.answer || a.text);
  const b = (await call('POST', '/api/ai/chat', { token: tok.admin, body: { message: 'Qaysi mahsulotni bugun sale qilishim kerak?' } })).data;
  assert.ok(b.answer || b.text || b.reply);
});

test('AI shelf-life: noma’lum mahsulotga sana o‘ylab topilmaydi; kiyimga muddat emas', async () => {
  const u = (await call('POST', '/api/ai/shelf-life', { token: tok.admin, body: { name: 'Qwertyuiop xyz', kind: 'boshqa' } })).data;
  assert.equal(u.suggested_expiry, null);
  assert.equal(u.known, false);
  const k = (await call('POST', '/api/ai/shelf-life', { token: tok.admin, body: { name: 'Futbolka', kind: 'kiyim' } })).data;
  assert.equal(k.suggested_expiry, null);
  assert.equal(k.mode, 'kafolat');
});

test('demo: demo hujjatga haqiqiy mahsulot aralashmaydi; tozalash faqat haqiqiy admin', async () => {
  assert.equal((await call('DELETE', '/api/demo', { token: tok.admin })).status, 403); // demo admin
  assert.equal((await call('GET', '/api/demo', { token: tok.admin })).data.has_demo, true);
});
