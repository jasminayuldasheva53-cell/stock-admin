# Sklad Pro — ombor va savdo admin paneli

React + Vite + Tailwind (frontend) · Express + SQLite (backend). Interfeys o‘zbek tilida.

## Ishga tushirish
```
npm install      # Node 22.13+ kerak; hech narsa kompilyatsiya qilinmaydi
npm run dev        # API :3001 va frontend :5173 (proxy) birga
# yoki ishlab chiqarish:
npm run build && npm start   # hammasi http://localhost:3001
npm test           # 13 ta backend testi
```
Birinchi ishga tushirishda DEMO ma’lumotlar yuklanadi.
Demo loginlar (parol 123456): admin@sklad.uz · ombor@sklad.uz · sotuvchi@sklad.uz

Demosiz boshlash: `SKLAD_DEMO=0 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm start`.
Demoni o‘chirish: Sozlamalar → "Demo ma’lumotlarni o‘chirish" (haqiqiy admin kerak).
Bazani qayta yaratish: `node server/index.js --reset`.

## Skladga mahsulot qo‘shish
- **Mahsulotlar → Yangi mahsulot**: nom, kategoriya, birlik, narxlar, SKU, shtrix-kod (EAN-13, bo‘sh qolsa avtomatik), muddat rejimi, boshlang‘ich qoldiq (partiya + yaroqlilik muddati).
- **Kirim nakladnoylari**: ko‘p qatorli; shtrix-kod/SKU skanerlab qator qo‘shiladi; partiya va muddat har qatorda; qoldiq faqat "tasdiqlash"dan keyin oshadi.

## Eslatma (halol)
- "AI" — qoidalarga asoslangan (saqlash muddati bazasi, chegirma hisoblagich, bazadan javob beruvchi chat). LLM emas; noma’lum mahsulotga sana o‘ylab topilmaydi.
- Chegirma hech qachon avtomatik qo‘llanmaydi — admin tasdiqlaydi.
- Lottie animatsiyalar: faqat `loader.json`; qolganlari bo‘lmasa ham interfeys buzilmaydi.
- Frontendning brauzerdagi to‘liq qo‘lda sinovi o‘tkazilmagan; backend API testlari va build o‘tgan.
# stock-admin
