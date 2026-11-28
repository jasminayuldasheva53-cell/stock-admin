import crypto from 'node:crypto';
import { getSetting, setSetting } from './db.js';
import { HttpError, forbidden } from './util.js';

/* Parol (scrypt) va imzolangan token (HMAC-SHA256). Tashqi kutubxonasiz. */

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(password), salt, 64);
  const real = Buffer.from(hash, 'hex');
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

function secretOf(db) {
  let s = getSetting(db, 'secret');
  if (!s) {
    s = crypto.randomBytes(32).toString('hex');
    setSetting(db, 'secret', s);
  }
  return s;
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function signToken(db, userId, ttlHours = 12) {
  const body = b64({ uid: userId, exp: Date.now() + ttlHours * 3600000 });
  const sig = crypto.createHmac('sha256', secretOf(db)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(db, token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', secretOf(db)).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

/** Rol ruxsatlari — yagona manba. Frontend ham /auth/me orqali shuni oladi. */
const ALL = ['admin', 'omborchi', 'sotuvchi'];
const STAFF = ['admin', 'omborchi'];
export const PERMS = {
  'dashboard.read': STAFF,
  'products.read': ALL,
  'products.write': STAFF,
  'meta.write': STAFF,
  'receipts.read': STAFF,
  'receipts.write': STAFF,
  'stock.read': STAFF,
  'stock.write': STAFF,
  'sales.read': ALL,
  'sales.create': ['admin', 'sotuvchi'],
  'sales.return': ALL,
  'expiry.read': STAFF,
  'ai.read': STAFF,
  'promotions.read': STAFF,
  'promotions.create': STAFF,
  'promotions.approve': ['admin'],
  'reports.read': STAFF,
  'users.manage': ['admin'],
  'settings.write': ['admin'],
  'demo.manage': ['admin'],
};

export const permissionsOf = (role) => Object.keys(PERMS).filter((p) => PERMS[p].includes(role));

/** So'rovdan foydalanuvchini aniqlash (Authorization: Bearer ...) */
export function authenticate(db, req) {
  const header = req.headers.authorization || '';
  const payload = verifyToken(db, header.startsWith('Bearer ') ? header.slice(7) : '');
  if (!payload) throw new HttpError(401, 'Tizimga kiring');
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(payload.uid);
  if (!user || user.status !== 'faol') throw new HttpError(401, 'Foydalanuvchi faol emas');
  return user;
}

export function requirePerm(user, perm) {
  if (!PERMS[perm]?.includes(user.role)) throw forbidden();
}

export const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  status: u.status,
  phone: u.phone,
  avatar: u.avatar,
  is_demo: u.is_demo,
  created_at: u.created_at,
});
