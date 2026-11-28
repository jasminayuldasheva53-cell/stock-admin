import { addDays, daysBetween, isDate, normalizeText } from '../util.js';

/* ==========================================================
   Saqlash muddati maslahatchisi ("AI")

   MUHIM: bu — ishlab chiqaruvchi muddati EMAS, faqat taxminiy tavsiya.
   - Bilimlar bazasi qoidalarga asoslangan (offline, uydirma yo'q).
   - Noma'lum mahsulot uchun ANIQ sana BERILMAYDI — qo'lda kiritish so'raladi.
   - Qadoqlangan mahsulotlarda (konserva, makaron, ichimlik...) faqat ishlab chiqaruvchi
     muddati qabul qilinadi: bu yerda sana taklif qilinmaydi.
   - Natija foydalanuvchi tasdiqlagandan keyingina partiyaga "ai_tasdiqlangan" manba bilan yoziladi.
   ========================================================== */

// storage: [min, odatiy, max] — kun hisobida
const E = (label, keys, storage, notes = [], extra = {}) => ({ label, keys, storage, notes, group: 'yangi', ...extra });

const KB = [
  // --- Mevalar ---
  E('Banan', ['banan'], { xona: [3, 5, 7], muzlatgich: [5, 7, 10] }, ['Muzlatgichda po‘sti qorayadi, ammo ichi saqlanadi.', 'Pishmagan bananni xonada saqlang.']),
  E('Olma', ['olma'], { xona: [7, 14, 21], muzlatgich: [30, 45, 60] }, ['Boshqa mevalardan alohida saqlang (etilen gazi).']),
  E('Apelsin', ['apelsin'], { xona: [7, 10, 14], muzlatgich: [21, 28, 42] }),
  E('Mandarin', ['mandarin'], { xona: [7, 10, 14], muzlatgich: [21, 28, 35] }),
  E('Limon', ['limon'], { xona: [7, 10, 14], muzlatgich: [21, 30, 45] }),
  E('Uzum', ['uzum'], { xona: [1, 2, 3], muzlatgich: [5, 7, 14] }, ['Yuvmasdan, ochiq idishda saqlang.']),
  E('Anor', ['anor'], { xona: [14, 21, 28], muzlatgich: [30, 45, 60] }),
  E('Nok', ['nok'], { xona: [3, 5, 7], muzlatgich: [10, 14, 21] }),
  E('Shaftoli', ['shaftoli'], { xona: [2, 4, 6], muzlatgich: [5, 7, 10] }),
  E('Qulupnay', ['qulupnay', 'klubnika'], { muzlatgich: [2, 3, 5] }, ['Juda tez buziladi — yuvmasdan sovutgichda saqlang.']),
  E('Qovun', ['qovun'], { xona: [7, 14, 21], muzlatgich: [3, 5, 7] }, ['Butun holda xonada, kesilganini sovutgichda 3–4 kun saqlang.']),
  E('Tarvuz', ['tarvuz'], { xona: [7, 14, 21], muzlatgich: [3, 5, 7] }),
  // --- Sabzavotlar ---
  E('Pomidor', ['pomidor', 'tomat'], { xona: [3, 5, 7], muzlatgich: [7, 10, 14] }, ['Muzlatgichda ta’mi pasayishi mumkin.']),
  E('Bodring', ['bodring'], { xona: [3, 5, 7], muzlatgich: [7, 10, 14] }),
  E('Kartoshka', ['kartoshka'], { xona: [30, 60, 90] }, ['Salqin (8–15°C), qorong‘i joyda saqlang.', 'Muzlatgichda saqlamang — kraxmal shirinlashadi.']),
  E('Piyoz', ['piyoz'], { xona: [30, 60, 120] }, ['Quruq va shamollatiladigan joy kerak.']),
  E('Sabzi', ['sabzi'], { xona: [5, 7, 10], muzlatgich: [14, 21, 30] }),
  E('Karam', ['karam'], { muzlatgich: [14, 21, 60], xona: [3, 5, 7] }),
  E('Bulg‘or qalampiri', ['bolgar', "bulg'or", 'qalampir', 'kapsikum'], { xona: [3, 5, 7], muzlatgich: [7, 10, 14] }),
  E('Baqlajon', ['baqlajon'], { xona: [3, 5, 7], muzlatgich: [7, 10, 14] }),
  E('Sarimsoq', ['sarimsoq'], { xona: [60, 120, 180] }),
  E('Ko‘katlar', ['kokat', "ko'kat", 'ukrop', 'petrushka', 'kashnich', 'rayhon'], { muzlatgich: [3, 5, 7] }, ['Nam salfetkaga o‘rab saqlang.']),
  // --- Sut mahsulotlari ---
  E('UHT sut (yopiq qadoq)', ['uht'], { xona: [90, 120, 180], muzlatgich: [90, 120, 180] }, ['Ochilgach 3–4 kun ichida iste’mol qilinadi.'], { group: 'sut', requires_manufacturer: true }),
  E('Sut (pasterizatsiyalangan)', ['sut', 'moloko'], { muzlatgich: [3, 5, 7] }, ['0–6°C da saqlang. Ishlab chiqaruvchi muddati ustuvor.'], { group: 'sut' }),
  E('Qatiq / yogurt', ['qatiq', 'yogurt', 'yogurt', 'kefir', 'ayron'], { muzlatgich: [7, 14, 21] }, [], { group: 'sut' }),
  E('Smetana', ['smetana'], { muzlatgich: [5, 7, 10] }, [], { group: 'sut' }),
  E('Tvorog', ['tvorog', 'suzma'], { muzlatgich: [3, 5, 7] }, [], { group: 'sut' }),
  E('Yumshoq pishloq (suluguni, brinza)', ['suluguni', 'brinza', 'mozzarella'], { muzlatgich: [7, 14, 21] }, [], { group: 'sut' }),
  E('Qattiq pishloq', ['pishloq', 'rossiya pishlogi', 'gollandiya'], { muzlatgich: [21, 30, 60] }, [], { group: 'sut' }),
  E('Sariyog‘', ['sariyog', "sariyog'"], { muzlatgich: [30, 45, 60], muzlatilgan: [180, 240, 270] }, [], { group: 'sut' }),
  E('Tuxum', ['tuxum'], { xona: [7, 14, 21], muzlatgich: [21, 28, 35] }, ['Yuvilmagan tuxumni saqlang.'], { group: 'sut' }),
  // --- Go'sht va baliq ---
  E('Mol/qo‘y go‘shti (xom)', ['gosht', "go'sht", 'mol go', 'qo'], { muzlatgich: [2, 3, 5], muzlatilgan: [90, 180, 270] }, ['0–4°C da saqlang. Qayta muzlatmang.'], { group: 'gosht', keysExact: ['gosht', "go'sht"], generic: true }),
  E('Tovuq go‘shti (xom)', ['tovuq', 'chicken', 'kuriza'], { muzlatgich: [1, 2, 3], muzlatilgan: [90, 180, 270] }, ['Eng tez buziladigan mahsulotlardan.'], { group: 'gosht' }),
  E('Baliq (xom)', ['baliq', 'losos', 'sazan'], { muzlatgich: [1, 2, 3], muzlatilgan: [60, 120, 180] }, [], { group: 'gosht' }),
  E('Kolbasa', ['kolbasa', 'sosiska', 'sardelka'], { muzlatgich: [7, 14, 30] }, ['Turi va qadoqqa qarab keskin farq qiladi — ishlab chiqaruvchi muddati ustuvor.'], { group: 'gosht' }),
  // --- Non ---
  E('Non (tandir)', ['non', 'tandir'], { xona: [1, 1, 2] }, [], { group: 'non' }),
  E('Patir / lochira', ['patir', 'lochira'], { xona: [2, 3, 4] }, [], { group: 'non' }),
  E('Pishiriq / tort', ['tort', 'pirojniy', 'pishiriq'], { muzlatgich: [2, 3, 5] }, [], { group: 'non' }),
];

// Qadoqlangan mahsulotlar: faqat ishlab chiqaruvchi muddati
const PACKAGED = [
  ['konserva', 'Konserva', 'Odatda 1–3 yil (turiga qarab)'],
  ['makaron', 'Makaron', 'Odatda 12–24 oy'],
  ['guruch', 'Guruch', 'Odatda 12–24 oy'],
  ['un', 'Un', 'Odatda 6–12 oy'],
  ['shakar', 'Shakar', 'Odatda 12–24 oy'],
  ['tuz', 'Tuz', 'Odatda 24–60 oy'],
  ["yog'", 'O‘simlik yog‘i', 'Odatda 6–12 oy'],
  ['choy', 'Choy', 'Odatda 18–36 oy'],
  ['kofe', 'Kofe', 'Odatda 12–24 oy'],
  ['shokolad', 'Shokolad', 'Odatda 8–12 oy'],
  ['pechenye', 'Pechenye', 'Odatda 3–9 oy'],
  ['konfet', 'Konfet', 'Odatda 6–12 oy'],
  ['sharbat', 'Sharbat', 'Odatda 6–12 oy'],
  ['coca', 'Gazli ichimlik', 'Odatda 6–12 oy'],
  ['cola', 'Gazli ichimlik', 'Odatda 6–12 oy'],
  ['fanta', 'Gazli ichimlik', 'Odatda 6–12 oy'],
  ['pepsi', 'Gazli ichimlik', 'Odatda 6–12 oy'],
  ['suv', 'Ichimlik suvi', 'Odatda 12–24 oy'],
  ['ketchup', 'Ketchup / sous', 'Odatda 6–18 oy'],
  ['mayonez', 'Mayonez', 'Odatda 3–6 oy'],
];

const CLOTHES = ['kiyim', 'koylak', "ko'ylak", 'shim', 'jinsi', 'kurtka', 'futbolka', 'paypoq', 'palto', 'sviter', 'ichki kiyim', 'bluzka', 'yubka', 'kostyum', 'poyabzal', 'krossovka', 'tufli', 'shapka', 'sharf'];

const CLOTHES_NOTES = [
  'Kiyim-kechak uchun yaroqlilik muddati yo‘q.',
  'Saqlash: quruq, shamollatiladigan joy; namlik 60% dan past; to‘g‘ridan-to‘g‘ri quyoshdan saqlang.',
  'Kafolat/almashtirish: odatda 14–30 kun (chek bilan) yoki ishlab chiqaruvchi kafolati — do‘kon siyosatiga qarab belgilang.',
];

const DISCLAIMER =
  'Bu — taxminiy tavsiya, ishlab chiqaruvchi ko‘rsatgan muddat EMAS. Qadoqdagi sanani tekshiring; tasdiqlangan taxmin partiyada "AI taxmini" deb alohida belgilanadi.';

/** Harorat (°C) → saqlash turi */
export function storageFromTemp(t) {
  const n = Number(t);
  if (t === undefined || t === null || t === '' || !Number.isFinite(n)) return null;
  if (n <= -10) return 'muzlatilgan';
  if (n <= 8) return 'muzlatgich';
  return 'xona';
}

const STORAGE_LABEL = { xona: 'Xona haroratida', muzlatgich: 'Muzlatgichda (0–6°C)', muzlatilgan: 'Muzlatilgan (−18°C)' };

/** Qisqa kalitlar (≤3 harf) — butun so'z; uzunlari — so'z boshidan (olma → olmalar) */
const hasKey = (padded, key) => (key.length <= 3 ? padded.includes(` ${key} `) : padded.includes(` ${key}`));

function findEntry(norm) {
  const padded = ` ${norm} `;
  let best = null;
  let bestLen = 0;
  let generic = null;
  for (const e of KB) {
    const keys = e.keysExact || e.keys;
    for (const k of keys) {
      const key = normalizeText(k);
      if (!key) continue;
      // so'z boshidan moslik: "banan" → "banan sariq", "bananlar"
      const hit = hasKey(padded, key);
      if (hit && e.generic) generic = e;
      else if (hit && key.length > bestLen) { best = e; bestLen = key.length; }
    }
  }
  // Umumiy ("go'sht") yozuv — faqat aniqroq (tovuq, baliq...) topilmaganda
  return best || generic;
}

/**
 * Saqlash muddati taxmini.
 * input: { name, category_kind, received_date, produced_at, manufacturer_expiry, storage, temperature }
 */
export function estimateShelfLife(input, today) {
  const name = String(input.name || '').trim();
  const norm = normalizeText(name);
  const received = isDate(input.received_date) ? input.received_date : today;
  const base = isDate(input.produced_at) ? input.produced_at : received;
  const manufacturer = isDate(input.manufacturer_expiry) ? input.manufacturer_expiry : null;
  const storage = input.storage || storageFromTemp(input.temperature) || null;

  const out = {
    known: false,
    label: null,
    mode: 'muddat',
    requires_manufacturer: false,
    confidence: 'yoq',
    options: [],
    selected_storage: null,
    suggested_expiry: null,
    base_date: base,
    notes: [],
    disclaimer: DISCLAIMER,
    source: 'ai_taxmin',
    manufacturer: { provided: Boolean(manufacturer), expiry_date: manufacturer, comparison: null },
  };

  // Kiyim-kechak: muddat emas, kafolat/saqlash eslatmasi
  const isClothes = input.category_kind === 'kiyim' || CLOTHES.some((c) => (` ${norm} `).includes(` ${normalizeText(c)}`));
  if (isClothes) {
    return { ...out, known: true, label: 'Kiyim-kechak', mode: 'kafolat', confidence: 'o‘rta', notes: CLOTHES_NOTES, suggested_expiry: null };
  }

  const entry = findEntry(norm);
  if (!entry) {
    const pack = PACKAGED.find(([k]) => hasKey(` ${norm} `, normalizeText(k)));
    if (pack) {
      out.known = true;
      out.label = pack[1];
      out.requires_manufacturer = true;
      out.confidence = 'past';
      out.notes = [`${pack[2]}. Aniq muddat faqat qadoqdagi ishlab chiqaruvchi sanasi bo‘yicha belgilanadi — AI sana taklif qilmaydi.`];
    } else {
      out.notes = [
        'Bu mahsulot turi bazada topilmadi — xavfsizlik uchun AI taxminiy sana BERMAYDI.',
        'Ishlab chiqaruvchi ko‘rsatgan yaroqlilik muddatini qo‘lda kiriting (yoki “muddati yo‘q” deb belgilang).',
      ];
      if (['meva', 'sabzavot'].includes(input.category_kind)) out.notes.push('Yangi meva/sabzavot uchun umumiy qoida: sovutgichda, yuvmasdan, boshqa mahsulotlardan alohida saqlang.');
    }
    return finishManufacturer(out, null, today);
  }

  out.known = true;
  out.label = entry.label;
  out.group = entry.group;
  out.requires_manufacturer = Boolean(entry.requires_manufacturer);
  out.confidence = out.requires_manufacturer ? 'past' : 'o‘rta';
  out.notes = [...entry.notes];

  // Saqlash variantlari
  out.options = Object.entries(entry.storage).map(([key, [min, typ, max]]) => ({
    storage: key,
    label: STORAGE_LABEL[key],
    days_min: min,
    days_typical: typ,
    days_max: max,
    expiry_min: addDays(base, min),
    expiry_typical: addDays(base, typ),
    expiry_max: addDays(base, max),
  }));

  let selected = storage && entry.storage[storage] ? storage : Object.keys(entry.storage)[0];
  if (storage && !entry.storage[storage]) {
    out.notes.push(`${STORAGE_LABEL[storage]} saqlash bu mahsulot uchun tavsiya etilmaydi — ${STORAGE_LABEL[selected].toLowerCase()} variant ko‘rsatildi.`);
  }
  out.selected_storage = selected;

  if (out.requires_manufacturer) {
    out.notes.push('Yopiq qadoq: ishlab chiqaruvchi sanasi ustuvor, AI sana taklif qilmaydi.');
  } else {
    const opt = out.options.find((o) => o.storage === selected);
    out.suggested_expiry = opt.expiry_typical;
  }

  return finishManufacturer(out, out.options.find((o) => o.storage === selected) || null, today);
}

/** Ishlab chiqaruvchi muddati berilgan bo'lsa — AI bilan SOLISHTIRADI, lekin uni almashtirmaydi */
function finishManufacturer(out, opt, today) {
  const m = out.manufacturer;
  if (!m.provided) return out;
  const daysLeft = daysBetween(today, m.expiry_date);
  m.days_left = daysLeft;
  if (daysLeft < 0) {
    m.comparison = { verdict: 'otgan', text: 'Ishlab chiqaruvchi muddati o‘tib ketgan — qabul qilmang.' };
  } else if (opt) {
    const diff = daysBetween(opt.expiry_typical, m.expiry_date);
    const verdict = m.expiry_date > opt.expiry_max ? 'uzun' : m.expiry_date < opt.expiry_min ? 'qisqa' : 'mos';
    m.comparison = {
      verdict,
      ai_typical_date: opt.expiry_typical,
      diff_days: diff,
      text:
        verdict === 'mos'
          ? 'Ishlab chiqaruvchi muddati AI taxmini oralig‘ida.'
          : verdict === 'uzun'
            ? 'Ishlab chiqaruvchi muddati odatdagidan uzoq (qadoqlash/qayta ishlash tufayli bo‘lishi mumkin).'
            : 'Ishlab chiqaruvchi muddati odatdagidan qisqa — tezroq sotish rejalashtiring.',
    };
  }
  // Ishlab chiqaruvchi sanasi bor — AI sana taklif qilmaydi (aralashmasligi uchun)
  out.suggested_expiry = null;
  out.notes.push('Ishlab chiqaruvchi sanasi kiritilgan: partiyada aynan shu sana ishlatiladi, AI taxmini faqat solishtirish uchun.');
  return out;
}
