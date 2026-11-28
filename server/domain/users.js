import { hashPassword, publicUser, verifyPassword } from '../auth.js';
import { bad, conflict, forbidden, notFound, str } from '../util.js';

/* Foydalanuvchilar va rollar (faqat administrator boshqaradi) */

export const ROLE_LIST = ['admin', 'omborchi', 'sotuvchi'];
export const STATUS_LIST = ['faol', 'nofaol'];
const MIN_PASSWORD = 6;

export const listUsers = (db) => db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser);

function clean(db, d, currentId = null) {
  const name = str(d.name, 80);
  if (!name) throw bad('Ism-familiyani kiriting', 'name');
  const email = str(d.email, 120).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw bad('Email manzilini to‘g‘ri kiriting', 'email');
  if (db.prepare('SELECT id FROM users WHERE email=? COLLATE NOCASE AND id IS NOT ?').get(email, currentId)) {
    throw conflict('Bu email bilan foydalanuvchi mavjud', 'email');
  }
  if (!ROLE_LIST.includes(d.role)) throw bad('Rolni tanlang', 'role');
  const status = d.status || 'faol';
  if (!STATUS_LIST.includes(status)) throw bad('Holat noto‘g‘ri', 'status');
  const phone = str(d.phone, 30);
  const avatar = String(d.avatar ?? '').trim();
  if (avatar.length > 400_000) throw bad('Avatar rasmi juda katta', 'avatar');
  return { name, email, role: d.role, status, phone, avatar };
}

/** Oxirgi faol administratorni o'chirish/pasaytirishdan himoya */
function assertNotLastAdmin(db, user, next) {
  if (user.role !== 'admin' || user.status !== 'faol') return;
  if (next && next.role === 'admin' && next.status === 'faol') return;
  const others = db.prepare(`SELECT COUNT(*) n FROM users WHERE id!=? AND role='admin' AND status='faol'`).get(user.id).n;
  if (!others) throw conflict('Tizimda kamida bitta faol administrator bo‘lishi kerak');
}

export function createUser(ctx, d) {
  const { db } = ctx;
  const u = clean(db, d);
  const password = String(d.password ?? '');
  if (password.length < MIN_PASSWORD) throw bad(`Parol kamida ${MIN_PASSWORD} belgidan iborat bo‘lsin`, 'password');
  const info = db
    .prepare('INSERT INTO users(name,email,password_hash,role,status,phone,avatar,is_demo,created_at) VALUES(?,?,?,?,?,?,?,0,?)')
    .run(u.name, u.email, hashPassword(password), u.role, u.status, u.phone, u.avatar, ctx.nowIso);
  return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(info.lastInsertRowid));
}

export function updateUser(ctx, id, d) {
  const { db } = ctx;
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(id));
  if (!user) throw notFound('Foydalanuvchi topilmadi');
  const u = clean(db, { ...user, ...d }, user.id);
  if (user.id === ctx.user?.id && (u.status !== 'faol' || u.role !== user.role)) {
    throw forbidden('O‘zingizning rolingiz yoki holatingizni o‘zgartira olmaysiz');
  }
  assertNotLastAdmin(db, user, u);
  db.prepare('UPDATE users SET name=?, email=?, role=?, status=?, phone=?, avatar=? WHERE id=?').run(u.name, u.email, u.role, u.status, u.phone, u.avatar, user.id);
  if (d.password) {
    if (String(d.password).length < MIN_PASSWORD) throw bad(`Parol kamida ${MIN_PASSWORD} belgidan iborat bo‘lsin`, 'password');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(d.password), user.id);
  }
  return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id));
}

export function deleteUser(ctx, id) {
  const { db } = ctx;
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(Number(id));
  if (!user) throw notFound('Foydalanuvchi topilmadi');
  if (user.id === ctx.user?.id) throw forbidden('O‘zingizni o‘chira olmaysiz');
  assertNotLastAdmin(db, user, null);
  // Tarixi bor foydalanuvchi o'chirilmaydi — nofaol qilinadi (hujjatlardagi muallif saqlanadi)
  const used =
    db.prepare('SELECT 1 FROM sales WHERE seller_id=? LIMIT 1').get(user.id) ||
    db.prepare('SELECT 1 FROM receipts WHERE created_by=? OR confirmed_by=? LIMIT 1').get(user.id, user.id) ||
    db.prepare('SELECT 1 FROM stock_movements WHERE user_id=? LIMIT 1').get(user.id);
  if (used) {
    db.prepare(`UPDATE users SET status='nofaol' WHERE id=?`).run(user.id);
    return { id: user.id, deactivated: true };
  }
  db.prepare('DELETE FROM users WHERE id=?').run(user.id);
  return { id: user.id, deactivated: false };
}

/** O'z profilini yangilash (ism, telefon, avatar) */
export function updateProfile(db, user, d) {
  const name = str(d.name ?? user.name, 80);
  if (!name) throw bad('Ism-familiyani kiriting', 'name');
  const avatar = d.avatar === undefined ? user.avatar : String(d.avatar || '').trim();
  if (avatar.length > 400_000) throw bad('Avatar rasmi juda katta', 'avatar');
  db.prepare('UPDATE users SET name=?, phone=?, avatar=? WHERE id=?').run(name, str(d.phone ?? user.phone, 30), avatar, user.id);
  return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(user.id));
}

export function changePassword(db, user, current, next) {
  if (!verifyPassword(current, user.password_hash)) throw bad('Joriy parol noto‘g‘ri', 'current');
  if (String(next || '').length < MIN_PASSWORD) throw bad(`Yangi parol kamida ${MIN_PASSWORD} belgidan iborat bo‘lsin`, 'next');
  if (next === current) throw bad('Yangi parol joriy paroldan farq qilishi kerak', 'next');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(next), user.id);
  return { ok: true };
}
