import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { openDb } from './db.js';
import { createApp } from './app.js';
import { hashPassword } from './auth.js';
import { seedDemo } from './seed.js';

/* ==========================================================
   Server ishga tushirish.
   - Baza: server/data/sklad.db (DB_FILE bilan o'zgartiriladi)
   - Birinchi ishga tushirishda demo ma'lumotlar yuklanadi (SKLAD_DEMO=0 bo'lsa — yo'q)
   - dist/ papkasi bo'lsa (npm run build), frontend ham shu serverdan beriladi
   ========================================================== */

const here = path.dirname(fileURLToPath(import.meta.url));
const file = process.env.DB_FILE || path.join(here, 'data', 'sklad.db');
const port = Number(process.env.PORT) || 3001;
const args = process.argv.slice(2);

fs.mkdirSync(path.dirname(file), { recursive: true });

// `node server/index.js --reset` — bazani o'chirib, demo bilan qaytadan yaratadi
if (args.includes('--reset')) {
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(`${file}${ext}`, { force: true });
  console.log('Baza tozalandi.');
}

const db = openDb(file);

if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  if (process.env.SKLAD_DEMO === '0') {
    // Demosiz: faqat birinchi administrator
    const email = process.env.ADMIN_EMAIL || 'admin@sklad.uz';
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
    db.prepare(`INSERT INTO users(name,email,password_hash,role,status,is_demo,created_at) VALUES(?,?,?,?,?,0,?)`).run('Administrator', email, hashPassword(password), 'admin', 'faol', new Date().toISOString());
    for (const [name, kind, tone] of [['Meva', 'meva', 'emerald'], ['Sabzavot', 'sabzavot', 'emerald'], ['Oziq-ovqat', 'oziq-ovqat', 'amber'], ['Ichimliklar', 'ichimlik', 'indigo'], ['Kiyim-kechak', 'kiyim', 'violet'], ['Maishiy tovarlar', 'maishiy', 'slate'], ['Boshqa', 'boshqa', 'rose']]) {
      db.prepare('INSERT INTO categories(name,kind,tone,is_demo) VALUES(?,?,?,0)').run(name, kind, tone);
    }
    console.log(`\nBirinchi administrator yaratildi:\n  email: ${email}\n  parol: ${password}\n`);
  } else {
    seedDemo(db);
    console.log('\nDemo ma’lumotlar yuklandi (Sozlamalar → "Demo ma’lumotlarni o‘chirish" orqali o‘chiriladi).');
    console.log('  admin@sklad.uz / ombor@sklad.uz / sotuvchi@sklad.uz  —  parol: 123456\n');
  }
}

if (args.includes('--exit')) process.exit(0);

const staticDir = path.join(here, '..', 'dist');
const app = createApp(db, { staticDir });

// Render uchun 0.0.0.0 manzili qo'shildi
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`Sklad Pro API: http://localhost:${port}${fs.existsSync(staticDir) ? '  (frontend ham shu manzilda)' : ''}`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);