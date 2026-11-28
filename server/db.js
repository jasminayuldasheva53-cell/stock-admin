import { DatabaseSync } from 'node:sqlite';

/* ==========================================================
   SQLite sxema.

   Muhim qoidalar:
   - Qoldiq mahsulotda saqlanmaydi: u PARTIYALAR (batches.qty_remaining) yig'indisi.
     Shu sabab qoldiq hech qachon "ketib qolmaydi".
   - Qoldiq faqat TASDIQLANGAN nakladnoy, sotuv, qaytarish, hisobdan chiqarish
     va inventarizatsiya orqali o'zgaradi; har biri stock_movements ga yoziladi.
   - Pul — butun son (so'm). Miqdor — REAL (kg/litr kasr bo'lishi mumkin).
   - is_demo = 1 — demo ma'lumot (Sozlamalar orqali bir bosishda o'chiriladi).
   ========================================================== */

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','omborchi','sotuvchi')),
  status TEXT NOT NULL DEFAULT 'faol',
  phone TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL DEFAULT 'boshqa',
  tone TEXT NOT NULL DEFAULT 'indigo',
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS suppliers(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE COLLATE NOCASE,
  barcode TEXT UNIQUE,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  supplier_id INTEGER REFERENCES suppliers(id),
  cost_price INTEGER NOT NULL DEFAULT 0,
  sell_price INTEGER NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'dona',
  min_stock REAL NOT NULL DEFAULT 0,
  location TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  shelf_mode TEXT NOT NULL DEFAULT 'yoq',
  storage_temp TEXT NOT NULL DEFAULT 'xona',
  warn_days INTEGER NOT NULL DEFAULT 7,
  warranty_note TEXT NOT NULL DEFAULT '',
  storage_note TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS receipts(
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE,
  supplier_id INTEGER REFERENCES suppliers(id),
  doc_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'qoralama',
  kind TEXT NOT NULL DEFAULT 'xarid',
  note TEXT NOT NULL DEFAULT '',
  total INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  confirmed_by INTEGER REFERENCES users(id),
  confirmed_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS receipt_items(
  id INTEGER PRIMARY KEY,
  receipt_id INTEGER NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  cost_price INTEGER NOT NULL,
  batch_no TEXT NOT NULL DEFAULT '',
  produced_at TEXT,
  expiry_date TEXT,
  expiry_source TEXT NOT NULL DEFAULT 'belgilanmagan',
  storage_temp TEXT NOT NULL DEFAULT 'xona'
);

CREATE TABLE IF NOT EXISTS batches(
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  receipt_item_id INTEGER REFERENCES receipt_items(id),
  batch_no TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL,
  expiry_date TEXT,
  expiry_source TEXT NOT NULL DEFAULT 'yoq',
  qty_initial REAL NOT NULL,
  qty_remaining REAL NOT NULL CHECK(qty_remaining >= 0),
  cost_price INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'faol',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_batches_product ON batches(product_id, qty_remaining);

CREATE TABLE IF NOT EXISTS stock_movements(
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  batch_id INTEGER REFERENCES batches(id),
  type TEXT NOT NULL,
  delta REAL NOT NULL,
  before_qty REAL NOT NULL,
  after_qty REAL NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  loss_value INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  ref_type TEXT,
  ref_id INTEGER,
  user_id INTEGER REFERENCES users(id),
  date TEXT NOT NULL,
  is_demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mov_product ON stock_movements(product_id, date);

CREATE TABLE IF NOT EXISTS sales(
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE,
  date TEXT NOT NULL,
  seller_id INTEGER REFERENCES users(id),
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  payment_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'yakunlangan',
  due_date TEXT,
  note TEXT NOT NULL DEFAULT '',
  refunded INTEGER NOT NULL DEFAULT 0,
  is_demo INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);

CREATE TABLE IF NOT EXISTS sale_items(
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  sell_price INTEGER NOT NULL,
  line_total INTEGER NOT NULL,
  net_total INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  returned_qty REAL NOT NULL DEFAULT 0,
  refunded INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);

CREATE TABLE IF NOT EXISTS sale_allocations(
  id INTEGER PRIMARY KEY,
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  quantity REAL NOT NULL,
  unit_cost INTEGER NOT NULL,
  returned_qty REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  amount INTEGER NOT NULL,
  paid_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS returns(
  id INTEGER PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'qaytarish',
  reason TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  cost_back INTEGER NOT NULL DEFAULT 0,
  loss INTEGER NOT NULL DEFAULT 0,
  user_id INTEGER REFERENCES users(id),
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS return_items(
  id INTEGER PRIMARY KEY,
  return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id),
  quantity REAL NOT NULL,
  amount INTEGER NOT NULL,
  restock INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS promotions(
  id INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id),
  batch_id INTEGER REFERENCES batches(id),
  reason TEXT NOT NULL DEFAULT '',
  original_price INTEGER NOT NULL,
  discount_pct REAL NOT NULL,
  new_price INTEGER NOT NULL,
  cost_price INTEGER NOT NULL DEFAULT 0,
  days INTEGER NOT NULL DEFAULT 7,
  est_profit INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'taklif',
  below_cost INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL,
  decided_by INTEGER REFERENCES users(id),
  decided_at TEXT,
  ends_at TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS idempotency(
  key TEXT NOT NULL,
  scope TEXT NOT NULL,
  status INTEGER NOT NULL,
  response TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(key, scope)
);
`;

/** Bazani ochish ('' yoki ':memory:' — xotirada, testlar uchun) */
/* ----------------------------------------------------------
   Node'ning o'z SQLite moduli (node:sqlite, Node 22.13+) ustidan yupqa qatlam.
   Hech narsa kompilyatsiya qilinmaydi (Python/Visual Studio kerak emas).
   better-sqlite3 bilan bir xil API: prepare().get/all/run, transaction(), pragma().
   ---------------------------------------------------------- */
const norm = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
// Named parametrlar: SQLda ishlatilmagan kalitlar tashlab yuboriladi (node:sqlite ularni xato deb hisoblaydi)
const normArgs = (args, sql) =>
  args.map((a) =>
    a && typeof a === 'object' && !Buffer.isBuffer(a) && !(a instanceof Uint8Array)
      ? Object.fromEntries(Object.entries(a).filter(([k]) => new RegExp(`[@:$]${k}\\b`).test(sql)).map(([k, v]) => [k, norm(v)]))
      : norm(a),
  );

function wrapErr(e) {
  if (e && typeof e.errcode === 'number' && !e.code?.startsWith?.('SQLITE_')) {
    if ((e.errcode & 0xff) === 19) e.code = 'SQLITE_CONSTRAINT';
    else e.code = 'SQLITE_ERROR';
  }
  return e;
}

class Db {
  constructor(file) {
    this.raw = new DatabaseSync(file);
    this.depth = 0;
  }

  exec(sql) {
    try { return this.raw.exec(sql); } catch (e) { throw wrapErr(e); }
  }

  pragma(text) {
    return this.raw.prepare(`PRAGMA ${text}`).all();
  }

  prepare(sql) {
    const st = this.raw.prepare(sql);
    const call = (m) => (...args) => {
      try { return st[m](...normArgs(args, sql)); } catch (e) { throw wrapErr(e); }
    };
    return { get: call('get'), all: call('all'), run: call('run') };
  }

  /** Ichma-ich chaqirilsa SAVEPOINT ishlatiladi (better-sqlite3 kabi) */
  transaction(fn) {
    return (...args) => {
      const name = `sp${this.depth}`;
      const outer = this.depth === 0;
      this.raw.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
      this.depth += 1;
      try {
        const out = fn(...args);
        this.depth -= 1;
        this.raw.exec(outer ? 'COMMIT' : `RELEASE ${name}`);
        return out;
      } catch (e) {
        this.depth -= 1;
        try { this.raw.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`); } catch { /* allaqachon yopilgan */ }
        throw e;
      }
    };
  }

  close() { this.raw.close(); }
}

export function openDb(file = ':memory:') {
  const db = new Db(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

export const getSetting = (db, key, fallback = '') =>
  db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value ?? fallback;

export const setSetting = (db, key, value) =>
  db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
