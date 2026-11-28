import { bad, conflict, notFound, str } from '../util.js';

/* ==========================================================
   Ma'lumotnomalar: kategoriyalar va yetkazib beruvchilar
   ========================================================== */

/** Kategoriya turi mahsulotning muddat rejimini va hisobotlarni (meva/sabzavot) belgilaydi */
export const CATEGORY_KINDS = [
  { value: 'meva', label: 'Meva' },
  { value: 'sabzavot', label: 'Sabzavot' },
  { value: 'oziq-ovqat', label: 'Oziq-ovqat' },
  { value: 'ichimlik', label: 'Ichimlik' },
  { value: 'kiyim', label: 'Kiyim-kechak' },
  { value: 'maishiy', label: 'Maishiy tovar' },
  { value: 'boshqa', label: 'Boshqa' },
];
export const KIND_VALUES = CATEGORY_KINDS.map((k) => k.value);
export const TONES = ['indigo', 'violet', 'emerald', 'amber', 'rose', 'slate'];

/* ---------- Kategoriyalar ---------- */

export function listCategories(db) {
  return db
    .prepare(
      `SELECT c.*, COUNT(p.id) AS products_count
       FROM categories c LEFT JOIN products p ON p.category_id=c.id AND p.archived=0
       GROUP BY c.id ORDER BY c.name COLLATE NOCASE`,
    )
    .all();
}

export function saveCategory(db, d, id = null) {
  const name = str(d.name, 60);
  if (!name) throw bad('Kategoriya nomini kiriting', 'name');
  const kind = d.kind || 'boshqa';
  if (!KIND_VALUES.includes(kind)) throw bad('Kategoriya turi noto‘g‘ri', 'kind');
  const tone = TONES.includes(d.tone) ? d.tone : 'indigo';
  if (db.prepare('SELECT id FROM categories WHERE name=? COLLATE NOCASE AND id IS NOT ?').get(name, id)) {
    throw conflict(`"${name}" kategoriyasi allaqachon mavjud`, 'name');
  }
  if (id === null) {
    const info = db.prepare('INSERT INTO categories(name,kind,tone,is_demo) VALUES(?,?,?,0)').run(name, kind, tone);
    return listCategories(db).find((c) => c.id === Number(info.lastInsertRowid));
  }
  if (!db.prepare('SELECT id FROM categories WHERE id=?').get(Number(id))) throw notFound('Kategoriya topilmadi');
  db.prepare('UPDATE categories SET name=?, kind=?, tone=? WHERE id=?').run(name, kind, tone, Number(id));
  return listCategories(db).find((c) => c.id === Number(id));
}

export function deleteCategory(db, id) {
  const c = db.prepare('SELECT * FROM categories WHERE id=?').get(Number(id));
  if (!c) throw notFound('Kategoriya topilmadi');
  const n = db.prepare('SELECT COUNT(*) n FROM products WHERE category_id=?').get(c.id).n;
  if (n > 0) throw conflict(`Bu kategoriyada ${n} ta mahsulot bor. Avval mahsulotlarni boshqa kategoriyaga o‘tkazing`);
  db.prepare('DELETE FROM categories WHERE id=?').run(c.id);
  return { id: c.id };
}

/* ---------- Yetkazib beruvchilar ---------- */

export function listSuppliers(db) {
  return db
    .prepare(
      `SELECT s.*,
         (SELECT COUNT(*) FROM products p WHERE p.supplier_id=s.id AND p.archived=0) AS products_count,
         (SELECT COUNT(*) FROM receipts r WHERE r.supplier_id=s.id AND r.status='tasdiqlangan') AS receipts_count,
         (SELECT COALESCE(SUM(total),0) FROM receipts r WHERE r.supplier_id=s.id AND r.status='tasdiqlangan' AND r.kind='xarid') AS purchased_total,
         (SELECT MAX(doc_date) FROM receipts r WHERE r.supplier_id=s.id AND r.status='tasdiqlangan') AS last_receipt
       FROM suppliers s ORDER BY s.name COLLATE NOCASE`,
    )
    .all();
}

export function saveSupplier(ctx, d, id = null) {
  const { db } = ctx;
  const name = str(d.name, 80);
  if (!name) throw bad('Yetkazib beruvchi nomini kiriting', 'name');
  const phone = str(d.phone, 30);
  if (phone && !/^[+\d][\d\s()-]{5,}$/.test(phone)) throw bad('Telefon raqami noto‘g‘ri', 'phone');
  if (db.prepare('SELECT id FROM suppliers WHERE name=? COLLATE NOCASE AND id IS NOT ?').get(name, id)) {
    throw conflict(`"${name}" allaqachon mavjud`, 'name');
  }
  const row = [name, str(d.contact, 80), phone, str(d.address, 200), str(d.note, 300)];
  if (id === null) {
    const info = db
      .prepare('INSERT INTO suppliers(name,contact,phone,address,note,is_demo,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(...row, ctx.demo ? 1 : 0, ctx.nowIso);
    return listSuppliers(db).find((s) => s.id === Number(info.lastInsertRowid));
  }
  if (!db.prepare('SELECT id FROM suppliers WHERE id=?').get(Number(id))) throw notFound('Yetkazib beruvchi topilmadi');
  db.prepare('UPDATE suppliers SET name=?, contact=?, phone=?, address=?, note=? WHERE id=?').run(...row, Number(id));
  return listSuppliers(db).find((s) => s.id === Number(id));
}

export function deleteSupplier(db, id) {
  const s = db.prepare('SELECT * FROM suppliers WHERE id=?').get(Number(id));
  if (!s) throw notFound('Yetkazib beruvchi topilmadi');
  const used =
    db.prepare('SELECT COUNT(*) n FROM products WHERE supplier_id=?').get(s.id).n +
    db.prepare('SELECT COUNT(*) n FROM receipts WHERE supplier_id=?').get(s.id).n;
  if (used > 0) throw conflict('Bu yetkazib beruvchiga mahsulot yoki nakladnoy bog‘langan, o‘chirib bo‘lmaydi');
  db.prepare('DELETE FROM suppliers WHERE id=?').run(s.id);
  return { id: s.id };
}
