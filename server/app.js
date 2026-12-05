import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors'; // CORS uchun qo'shildi

import { PERMS, authenticate, hashPassword, permissionsOf, publicUser, signToken, verifyPassword, requirePerm } from './auth.js';
import { HttpError, UNITS, bad, forbidden, localDate, notFound } from './util.js';
import { makeCtx } from './domain/common.js';
import * as P from './domain/products.js';
import * as R from './domain/receipts.js';
import * as S from './domain/sales.js';
import * as ST from './domain/stock.js';
import * as PR from './domain/promotions.js';
import * as C from './domain/catalog.js';
import * as U from './domain/users.js';
import * as A from './domain/admin.js';
import { expiryOverview } from './domain/expiry.js';
import { dashboard } from './domain/dashboard.js';
import { fullReport } from './domain/reports.js';
import { reportToCsv } from './domain/csv.js';
import { estimateShelfLife } from './ai/shelfLife.js';
import { chat, CHAT_HELP } from './ai/chat.js';
import { saleSuggestions } from './ai/advisor.js';

/* ==========================================================
   REST API. Hamma biznes-mantiq domain/ va ai/ papkalarida;
   bu yerda faqat: autentifikatsiya, ruxsat, idempotentlik, javob shakli.
   ========================================================== */

const SENT = Symbol('sent');
const DUMMY_HASH = hashPassword('dummy-password-for-timing');

/** Sotuvchiga tannarx/foyda/yetkazib beruvchi ma'lumotlari ko'rsatilmaydi */
const isSeller = (u) => u?.role === 'sotuvchi';
const redactProduct = (u, p) => {
  if (!isSeller(u) || !p) return p;
  const { cost_price, stock_value, supplier_id, supplier_name, ...rest } = p;
  if (rest.batches) rest.batches = rest.batches.map(({ cost_price: _c, ...b }) => b);
  if (rest.movements) rest.movements = rest.movements.map(({ unit_cost, loss_value, ...m }) => m);
  return rest;
};
const redactSale = (u, s) => {
  if (!isSeller(u) || !s) return s;
  const { cost, profit, ...rest } = s;
  if (rest.items) rest.items = rest.items.map(({ cost: _c, allocations, ...it }) => it);
  return rest;
};

export function createApp(db, { staticDir = null, clock = () => new Date() } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // CORS sozlamalari: Netlify domeningizga ruxsat berish
  app.use(cors({
    origin: 'https://wonderful-twilight-4b4691.netlify.app',
    credentials: true,
  }));

  app.use(express.json({ limit: '2mb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Eski idempotentlik yozuvlarini tozalash (3 kundan eski)
  db.prepare(`DELETE FROM idempotency WHERE created_at < ?`).run(new Date(Date.now() - 3 * 86400000).toISOString());

  /* ---------- Yordamchilar ---------- */

  const attempts = new Map();
  function throttle(key) {
    const now = Date.now();
    const list = (attempts.get(key) || []).filter((t) => now - t < 5 * 60000);
    if (list.length >= 8) throw new HttpError(429, 'Urinishlar juda ko‘p. Bir necha daqiqadan keyin qayta urinib ko‘ring');
    return {
      fail: () => attempts.set(key, [...list, now]),
      ok: () => attempts.delete(key),
    };
  }

  /**
   * Takroriy so'rovdan himoya: mijoz `Idempotency-Key` sarlavhasini yuborsa, bir xil kalit bilan
   * ikkinchi so'rov amalni QAYTA bajarmaydi — birinchi javobni qaytaradi.
   * Xato bilan tugagan urinish saqlanmaydi (qayta urinish mumkin).
   */
  function idempotent(req, res, user, scope, run) {
    const key = String(req.get('idempotency-key') || '').trim().slice(0, 120);
    if (!key) return run();
    const sc = `${user.id}:${scope}`;
    return db.transaction(() => {
      const hit = db.prepare('SELECT response FROM idempotency WHERE key=? AND scope=?').get(key, sc);
      if (hit) {
        res.setHeader('Idempotent-Replay', 'true');
        return JSON.parse(hit.response);
      }
      const out = run();
      db.prepare('INSERT INTO idempotency(key,scope,status,response,created_at) VALUES(?,?,?,?,?)').run(key, sc, 200, JSON.stringify(out), new Date().toISOString());
      return out;
    })();
  }

  /** perm: false → ochiq; true → har qanday kirgan foydalanuvchi; 'x.y' → ruxsat kerak */
  const h = (perm, fn) => (req, res, next) => {
    try {
      const user = perm === false ? null : authenticate(db, req);
      if (typeof perm === 'string') requirePerm(user, perm);
      const t = clock();
      const out = fn({
        req, res, user, t,
        today: localDate(t),
        q: req.query,
        b: req.body ?? {},
        id: req.params.id,
        ctx: (extra = {}) => makeCtx(db, user, t, extra),
        idem: (scope, run) => idempotent(req, res, user, scope, run),
      });
      if (out === SENT) return undefined;
      if (out === undefined) return res.status(204).end();
      return res.json(out);
    } catch (e) {
      return next(e);
    }
  };

  const itemIds = (b) => (Array.isArray(b.items) ? b.items : []).map((i) => i.product_id);
  const sellerFilter = (u, f) => f; // kelajakda: sotuvchi faqat o'z sotuvlarini ko'rsin

  /* ---------- Umumiy ---------- */
  const api = express.Router();

  api.get('/health', h(false, ({ today }) => ({ ok: true, today })));

  /* ---------- Autentifikatsiya ---------- */
  api.post('/auth/login', h(false, ({ req, b }) => {
    const email = String(b.email || '').trim().toLowerCase();
    const th = throttle(`${req.ip}|${email}`);
    const user = db.prepare('SELECT * FROM users WHERE email=? COLLATE NOCASE').get(email);
    const okPass = verifyPassword(b.password, user?.password_hash || DUMMY_HASH);
    if (!user || !okPass) {
      th.fail();
      throw new HttpError(401, 'Email yoki parol noto‘g‘ri');
    }
    if (user.status !== 'faol') throw new HttpError(403, 'Akkaunt nofaol. Administratorga murojaat qiling');
    th.ok();
    return { token: signToken(db, user.id), user: publicUser(user), permissions: permissionsOf(user.role) };
  }));

  api.get('/auth/me', h(true, ({ user }) => ({ user: publicUser(user), permissions: permissionsOf(user.role) })));
  api.put('/auth/profile', h(true, ({ user, b }) => ({ user: U.updateProfile(db, user, b), permissions: permissionsOf(user.role) })));
  api.post('/auth/password', h(true, ({ user, b }) => U.changePassword(db, user, b.current, b.next)));

  /* ---------- Meta (formalar uchun ro'yxatlar) ---------- */
  api.get('/meta', h(true, ({ user, today }) => ({
    today,
    units: UNITS,
    storage: P.STORAGE,
    shelf_modes: P.SHELF_MODES,
    category_kinds: C.CATEGORY_KINDS,
    write_off_reasons: ST.WRITE_OFF_REASONS,
    payment_methods: S.PAYMENT_METHODS,
    categories: C.listCategories(db),
    suppliers: PERMS['receipts.read'].includes(user.role) ? C.listSuppliers(db) : [],
    chat_help: CHAT_HELP,
  })));

  /* ---------- Mahsulotlar ---------- */
  api.get('/products', h('products.read', ({ user, today, q }) =>
    P.listProducts(db, today, { q: q.q, category_id: q.category_id, supplier_id: q.supplier_id, kind: q.kind, status: q.status, expiry: q.expiry, archived: q.archived === '1' })
      .map((p) => redactProduct(user, p))));

  api.get('/products/lookup', h('products.read', ({ user, today, q }) => {
    const r = P.lookupProducts(db, today, q.code);
    return { exact: redactProduct(user, r.exact), matches: r.matches.map((p) => redactProduct(user, p)) };
  }));

  api.post('/products/suggest-codes', h('products.write', ({ b }) => P.suggestCodes(db, b.name)));
  api.get('/products/:id', h('products.read', ({ user, today, id }) => redactProduct(user, P.getProduct(db, today, id))));
  api.post('/products', h('products.write', ({ ctx, b }) => P.createProduct(ctx(), b)));
  api.put('/products/:id', h('products.write', ({ ctx, id, b }) => P.updateProduct(ctx(), id, b)));
  api.delete('/products/:id', h('products.write', ({ ctx, id }) => P.deleteProduct(ctx(), id)));
  api.post('/products/:id/restore', h('products.write', ({ ctx, id }) => P.restoreProduct(ctx(), id)));

  /* ---------- Kategoriyalar va yetkazib beruvchilar ---------- */
  api.get('/categories', h(true, () => C.listCategories(db)));
  api.post('/categories', h('meta.write', ({ b }) => C.saveCategory(db, b)));
  api.put('/categories/:id', h('meta.write', ({ id, b }) => C.saveCategory(db, b, Number(id))));
  api.delete('/categories/:id', h('meta.write', ({ id }) => C.deleteCategory(db, id)));

  api.get('/suppliers', h('receipts.read', () => C.listSuppliers(db)));
  api.post('/suppliers', h('meta.write', ({ ctx, b }) => C.saveSupplier(ctx(), b)));
  api.put('/suppliers/:id', h('meta.write', ({ ctx, id, b }) => C.saveSupplier(ctx(), b, Number(id))));
  api.delete('/suppliers/:id', h('meta.write', ({ id }) => C.deleteSupplier(db, id)));

  /* ---------- Kirim nakladnoylari ---------- */
  api.get('/receipts', h('receipts.read', ({ q }) => R.listReceipts(db, q)));
  api.get('/receipts/:id', h('receipts.read', ({ id }) => R.getReceipt(db, id)));

  api.post('/receipts', h('receipts.write', ({ ctx, b, idem }) => idem('receipt:create', () => {
    const c = ctx({ demo: A.demoFlag(db, itemIds(b)) });
    return b.confirm ? R.createAndConfirmReceipt(c, b) : R.createReceipt(c, b);
  })));

  api.put('/receipts/:id', h('receipts.write', ({ ctx, id, b }) => {
    const r = db.prepare('SELECT is_demo FROM receipts WHERE id=?').get(Number(id));
    if (!r) throw notFound('Nakladnoy topilmadi');
    if (A.demoFlag(db, itemIds(b)) !== r.is_demo) throw bad('Demo va haqiqiy mahsulotlarni bitta hujjatda aralashtirib bo‘lmaydi');
    return R.updateReceipt(ctx(), id, b);
  }));

  api.post('/receipts/:id/confirm', h('receipts.write', ({ ctx, id, idem }) => idem(`receipt:confirm:${id}`, () => R.confirmReceipt(ctx(), id))));
  api.post('/receipts/:id/cancel', h('receipts.write', ({ ctx, id }) => R.cancelReceipt(ctx(), id)));
  api.delete('/receipts/:id', h('receipts.write', ({ ctx, id }) => R.deleteReceipt(ctx(), id)));

  /* ---------- Sotuvlar ---------- */
  api.get('/sales', h('sales.read', ({ user, q }) => S.listSales(db, sellerFilter(user, q)).map((s) => redactSale(user, s))));
  api.get('/sales/:id', h('sales.read', ({ user, id }) => redactSale(user, S.getSale(db, id))));

  api.post('/sales', h('sales.create', ({ user, ctx, b, idem }) => idem('sale:create', () => {
    const items = Array.isArray(b.items) ? b.items : [];
    const c = ctx({ demo: A.demoFlag(db, itemIds(b)) });

    // Narxni qo'lda o'zgartirishga faqat administrator ruxsat etiladi
    if (user.role !== 'admin') {
      for (const it of items) {
        if (it.price === undefined || it.price === null || it.price === '') continue;
        const p = db.prepare('SELECT sell_price FROM products WHERE id=?').get(Number(it.product_id));
        if (p && Math.round(Number(it.price)) !== p.sell_price) throw forbidden('Narxni faqat administrator o‘zgartira oladi');
      }
    }
    return db.transaction(() => {
      const sale = S.createSale(c, b);
      if (user.role !== 'admin' && sale.total < sale.cost) {
        throw forbidden('Tannarxdan past summaga sotishga faqat administrator ruxsat bera oladi (chegirmani kamaytiring)');
      }
      return redactSale(user, sale);
    })();
  })));

  api.post('/sales/:id/return', h('sales.return', ({ user, ctx, id, b, idem }) => idem(`sale:return:${id}`, () => {
    const s = db.prepare('SELECT is_demo FROM sales WHERE id=?').get(Number(id));
    if (!s) throw notFound('Sotuv topilmadi');
    return redactSale(user, S.returnSale(ctx({ demo: s.is_demo }), id, b));
  })));

  api.post('/sales/:id/payments', h('sales.create', ({ user, ctx, id, b, idem }) => idem(`sale:pay:${id}`, () => redactSale(user, S.addPayment(ctx(), id, b)))));

  /* ---------- Ombor ---------- */
  api.get('/stock/movements', h('stock.read', ({ q }) => ST.listMovements(db, q)));
  api.get('/stock/batches', h('stock.read', ({ today, q }) => ST.listBatches(db, today, q)));
  api.post('/stock/write-off', h('stock.write', ({ ctx, b, idem }) => idem('stock:writeoff', () => ST.writeOff(ctx(), b))));
  api.post('/stock/inventory', h('stock.write', ({ ctx, b, idem }) => idem('stock:inventory', () => ST.inventory(ctx(), b))));
  api.post('/stock/batches/:id/status', h('stock.write', ({ ctx, id, b }) => ST.setBatchStatus(ctx(), id, b.status, b.note)));
  api.post('/stock/quarantine-expired', h('stock.write', ({ ctx }) => ST.quarantineExpired(ctx())));

  /* ---------- Yaroqlilik muddati, AI, chegirmalar ---------- */
  api.get('/expiry', h('expiry.read', ({ today }) => expiryOverview(db, today)));

  api.post('/ai/shelf-life', h('ai.read', ({ today, b }) => estimateShelfLife(b, today)));
  api.post('/ai/chat', h('ai.read', ({ today, b }) => chat(db, today, b.message)));
  api.get('/ai/suggestions', h('promotions.read', ({ today }) => saleSuggestions(db, today)));

  api.get('/promotions', h('promotions.read', ({ today, q }) => PR.listPromotions(db, today, q.status)));
  api.post('/promotions', h('promotions.create', ({ ctx, b }) => {
    const p = db.prepare('SELECT is_demo FROM products WHERE id=?').get(Number(b.product_id));
    return PR.createPromotion(ctx({ demo: p?.is_demo ?? 0 }), b);
  }));
  api.post('/promotions/:id/approve', h('promotions.approve', ({ ctx, id, b, idem }) => idem(`promo:approve:${id}`, () => PR.approvePromotion(ctx(), id, b))));
  api.post('/promotions/:id/reject', h('promotions.approve', ({ ctx, id }) => PR.rejectPromotion(ctx(), id)));
  api.post('/promotions/:id/end', h('promotions.approve', ({ ctx, id }) => PR.endPromotion(ctx(), id)));

  /* ---------- Dashboard va hisobotlar ---------- */
  api.get('/dashboard', h('dashboard.read', ({ today }) => dashboard(db, today)));
  api.get('/reports', h('reports.read', ({ today, q }) => fullReport(db, today, q)));
  api.get('/reports/export.csv', h('reports.read', ({ res, today, q }) => {
    const r = fullReport(db, today, q);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="hisobot-${r.range.from}_${r.range.to}.csv"`);
    res.send(reportToCsv(r));
    return SENT;
  }));

  /* ---------- Foydalanuvchilar, sozlamalar, demo ---------- */
  api.get('/users', h('users.manage', () => U.listUsers(db)));
  api.post('/users', h('users.manage', ({ ctx, b }) => U.createUser(ctx(), b)));
  api.put('/users/:id', h('users.manage', ({ ctx, id, b }) => U.updateUser(ctx(), id, b)));
  api.delete('/users/:id', h('users.manage', ({ ctx, id }) => U.deleteUser(ctx(), id)));

  api.get('/settings', h(true, () => A.getSettings(db)));
  api.put('/settings', h('settings.write', ({ b }) => A.saveSettings(db, b)));

  api.get('/demo', h(true, () => A.demoStatus(db)));
  api.delete('/demo', h('demo.manage', ({ ctx }) => A.purgeDemo(ctx())));

  api.use((req, res) => res.status(404).json({ error: 'Topilmadi' }));
  app.use('/api', api);

  /* ---------- Frontend (build qilingan bo'lsa shu serverdan beriladi) ---------- */
  if (staticDir && fs.existsSync(path.join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir));
    app.get('*', (req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  /* ---------- Xatolar ---------- */
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, ...(err.field ? { field: err.field } : {}), ...(err.extra || {}) });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'So‘rov formati noto‘g‘ri (JSON)' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Yuborilgan ma’lumot juda katta (rasm hajmini kamaytiring)' });
    if (String(err?.code || '').startsWith('SQLITE_CONSTRAINT')) {
      return res.status(409).json({ error: 'Ma’lumot cheklovga mos kelmadi (takroriy yoki bog‘langan yozuv)' });
    }
    console.error(err);
    return res.status(500).json({ error: 'Serverda kutilmagan xatolik' });
  });

  return app;
}