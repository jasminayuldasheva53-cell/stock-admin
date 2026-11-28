import { useState } from 'react';
import toast from 'react-hot-toast';
import { del, get, post, put, qs, newKey } from '@/api';
import { useAuth, useMeta } from '@/auth';
import ShelfLife from '@/components/ShelfLife';
import { useAction, useApi, useDebounced } from '@/hooks';
import { Async, Badge, Barcode, Button, Card, Empty, Field, Input, Modal, PageHeader, ProductThumb, Select, Table, Textarea, dateFmt, expiryBadge, qtyFmt, som, stockBadge } from '@/ui';
import { generateEan13, isValidEan13 } from '@/utils/barcode';

const EMPTY = { name: '', category_id: '', unit: 'dona', supplier_id: '', cost_price: '', sell_price: '', min_stock: '', location: '', image: '', sku: '', barcode: '', shelf_mode: '', storage_temp: 'xona', warn_days: 7, warranty_note: '', storage_note: '' };
const OPEN0 = { quantity: '', cost_price: '', produced_at: '', expiry_date: '', expiry_source: 'ishlab_chiqaruvchi', batch_no: '' };

/** Rasmni brauzerda kichraytirish (≤ 600px, JPEG) */
function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Faqat rasm fayli tanlang'));
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => reject(new Error('Rasmni o‘qib bo‘lmadi'));
    img.src = URL.createObjectURL(file);
  });
}

function ProductForm({ product, onClose, onSaved }) {
  const meta = useMeta();
  const [f, setF] = useState(product ? { ...EMPTY, ...product, supplier_id: product.supplier_id || '', barcode: product.barcode || '' } : EMPTY);
  const [open, setOpen] = useState(OPEN0);
  const [errs, setErrs] = useState({});
  const [run, busy] = useAction();
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: '' })); };
  const cat = meta.categories.find((c) => c.id === Number(f.category_id));
  const isNew = !product;

  const autoCodes = async () => {
    try {
      const r = await post('/products/suggest-codes', { name: f.name });
      setF((x) => ({ ...x, sku: x.sku || r.sku, barcode: x.barcode || r.barcode }));
    } catch (e) { toast.error(e.message); }
  };
  const save = async () => {
    const e = {};
    if (!f.name.trim()) e.name = 'Nomni kiriting';
    if (!f.category_id) e.category_id = 'Kategoriyani tanlang';
    if (f.sell_price === '' || Number(f.sell_price) < 0) e.sell_price = 'Sotish narxini kiriting';
    if (f.barcode && f.barcode.length === 13 && !isValidEan13(f.barcode)) e.barcode = 'EAN-13 nazorat raqami noto‘g‘ri';
    if (Object.keys(e).length) return setErrs(e);
    const body = { ...f, supplier_id: f.supplier_id || null, cost_price: Number(f.cost_price) || 0, sell_price: Number(f.sell_price) || 0, min_stock: Number(f.min_stock) || 0, warn_days: Number(f.warn_days) || 7, shelf_mode: f.shelf_mode || undefined };
    if (isNew && Number(open.quantity) > 0) {
      body.opening = { ...open, quantity: Number(open.quantity), cost_price: open.cost_price === '' ? Number(f.cost_price) || 0 : Number(open.cost_price), expiry_date: open.expiry_date || undefined, produced_at: open.produced_at || undefined, batch_no: open.batch_no || undefined };
    }
    try {
      const r = await run(() => (isNew ? post('/products', body) : put(`/products/${product.id}`, body)), isNew ? 'Mahsulot qo‘shildi' : 'Saqlandi');
      r.warnings?.forEach((w) => toast(w, { icon: '⚠️' }));
      onSaved(r.product);
    } catch (x) { if (x.field) setErrs({ [x.field.split('.').pop()]: x.message }); }
  };
  const pick = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { set('image', await readImage(file)); } catch (x) { toast.error(x.message); }
  };

  return (
    <Modal open wide onClose={onClose} title={isNew ? 'Yangi mahsulot' : `Tahrirlash: ${product.name}`}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button onClick={save} loading={busy}>Saqlash</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Mahsulot nomi *" error={errs.name} className="sm:col-span-2"><Input value={f.name} error={errs.name} onChange={(e) => set('name', e.target.value)} onBlur={() => isNew && f.name && !f.sku && autoCodes()} placeholder="Masalan: Olma (Semerenko)" /></Field>
        <Field label="Kategoriya *" error={errs.category_id}>
          <Select value={f.category_id} error={errs.category_id} onChange={(e) => set('category_id', e.target.value)}>
            <option value="">Tanlang…</option>{meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Yetkazib beruvchi">
          <Select value={f.supplier_id} onChange={(e) => set('supplier_id', e.target.value)}><option value="">—</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        </Field>

        <div className="rounded-xl border border-slate-200 p-3 sm:col-span-2 dark:border-white/10">
          <div className="mb-2 flex items-center justify-between"><b className="text-sm">Mahsulot kodlari</b><Button variant="ghost" onClick={autoCodes}>Avtomatik yaratish</Button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="SKU (ichki kod)" error={errs.sku} hint="Bo‘sh qoldirsangiz avtomatik beriladi"><Input value={f.sku} error={errs.sku} onChange={(e) => set('sku', e.target.value.toUpperCase())} placeholder="OLM-001" /></Field>
            <Field label="Shtrix-kod (EAN-13)" error={errs.barcode} hint="Skaner bilan o‘qing yoki qo‘lda kiriting; bo‘sh bo‘lsa avtomatik yaratiladi">
              <div className="flex gap-2">
                <Input value={f.barcode} error={errs.barcode} inputMode="numeric" maxLength={14} onChange={(e) => set('barcode', e.target.value.replace(/\D/g, ''))} placeholder="4780000000000" />
                <Button variant="ghost" onClick={() => set('barcode', generateEan13(new Set()))} title="Yangi EAN-13">↻</Button>
              </div>
            </Field>
          </div>
          {f.barcode?.length === 13 && isValidEan13(f.barcode) && <div className="mt-3"><Barcode code={f.barcode} /></div>}
        </div>

        <Field label="Kelish narxi (so‘m)"><Input type="number" min="0" value={f.cost_price} onChange={(e) => set('cost_price', e.target.value)} /></Field>
        <Field label="Sotish narxi (so‘m) *" error={errs.sell_price}><Input type="number" min="0" value={f.sell_price} error={errs.sell_price} onChange={(e) => set('sell_price', e.target.value)} /></Field>
        <Field label="O‘lchov birligi"><Select value={f.unit} onChange={(e) => set('unit', e.target.value)}>{meta.units.map((u) => <option key={u}>{u}</option>)}</Select></Field>
        <Field label="Minimal qoldiq" hint="Shundan kam bo‘lsa ogohlantiriladi"><Input type="number" min="0" step="any" value={f.min_stock} onChange={(e) => set('min_stock', e.target.value)} /></Field>
        <Field label="Joylashuv (javon/qator)"><Input value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="A-1" /></Field>
        <Field label="Saqlash sharoiti"><Select value={f.storage_temp} onChange={(e) => set('storage_temp', e.target.value)}>{meta.storage.map((s) => <option key={s} value={s}>{{ xona: 'Xona harorati', muzlatgich: 'Muzlatgich', muzlatilgan: 'Muzlatilgan' }[s] || s}</option>)}</Select></Field>
        <Field label="Yaroqlilik rejimi" hint="Bo‘sh = kategoriyaga qarab"><Select value={f.shelf_mode} onChange={(e) => set('shelf_mode', e.target.value)}><option value="">Avtomatik</option><option value="muddat">Yaroqlilik muddati bor</option><option value="kafolat">Kafolat / saqlash (kiyim)</option><option value="yoq">Muddat yo‘q</option></Select></Field>
        <Field label="Ogohlantirish (necha kun oldin)"><Input type="number" min="0" max="365" value={f.warn_days} onChange={(e) => set('warn_days', e.target.value)} /></Field>
        <Field label="Kafolat / saqlash eslatmasi" className="sm:col-span-2"><Textarea value={f.warranty_note} onChange={(e) => set('warranty_note', e.target.value)} placeholder="Masalan: 30°C da yuving, quritgichga solmang" /></Field>
        <Field label="Rasm" className="sm:col-span-2">
          <div className="flex items-center gap-3">
            <ProductThumb p={f} size={56} />
            <input type="file" accept="image/*" onChange={pick} className="text-sm" />
            {f.image && <Button variant="ghost" onClick={() => set('image', '')}>Olib tashlash</Button>}
          </div>
        </Field>

        {isNew && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-3 sm:col-span-2 dark:border-white/10">
            <div><b className="text-sm">Boshlang‘ich qoldiq (ixtiyoriy)</b><div className="text-xs text-slate-500">Kiritilsa, avtomatik tasdiqlangan “boshlang‘ich” nakladnoy yaratiladi — qoldiq faqat hujjat orqali oshadi.</div></div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={`Miqdor (${f.unit})`}><Input type="number" min="0" step="any" value={open.quantity} onChange={(e) => setOpen({ ...open, quantity: e.target.value })} /></Field>
              <Field label="Partiya narxi" hint="Bo‘sh = kelish narxi"><Input type="number" min="0" value={open.cost_price} onChange={(e) => setOpen({ ...open, cost_price: e.target.value })} /></Field>
              <Field label="Partiya raqami"><Input value={open.batch_no} onChange={(e) => setOpen({ ...open, batch_no: e.target.value })} /></Field>
              <Field label="Ishlab chiqarilgan sana"><Input type="date" value={open.produced_at} onChange={(e) => setOpen({ ...open, produced_at: e.target.value })} /></Field>
              <Field label="Yaroqlilik muddati" className="sm:col-span-2" hint={open.expiry_source === 'ai_tasdiqlangan' ? 'AI taxmini (siz tasdiqladingiz)' : 'Ishlab chiqaruvchi ko‘rsatgan sana'}>
                <Input type="date" value={open.expiry_date} onChange={(e) => setOpen({ ...open, expiry_date: e.target.value, expiry_source: 'ishlab_chiqaruvchi' })} />
              </Field>
            </div>
            {Number(open.quantity) > 0 && (f.shelf_mode || cat?.kind) && f.shelf_mode !== 'yoq' && (
              <ShelfLife name={f.name} kind={cat?.kind} producedAt={open.produced_at} manufacturerExpiry={open.expiry_source === 'ishlab_chiqaruvchi' ? open.expiry_date : ''} onAccept={(d) => setOpen({ ...open, expiry_date: d, expiry_source: 'ai_tasdiqlangan' })} />
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function ProductDetail({ id, onClose, onEdit }) {
  const { can } = useAuth();
  const st = useApi(() => get(`/products/${id}`), [id]);
  return (
    <Modal open wide onClose={onClose} title="Mahsulot ma’lumoti" footer={can('products.write') && st.data && <Button onClick={() => onEdit(st.data)}>Tahrirlash</Button>}>
      <Async state={st}>
        {(p) => (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start gap-4">
              <ProductThumb p={p} size={84} />
              <div className="flex-1">
                <div className="font-display text-xl font-bold">{p.name}</div>
                <div className="text-sm text-slate-500">{p.category_name} · SKU: <b>{p.sku}</b> · {p.location || 'joy ko‘rsatilmagan'}</div>
                <div className="mt-2 flex flex-wrap gap-2">{stockBadge(p.stock_status)}{expiryBadge(p)}{p.promotion && <Badge tone="violet">Sale: {som(p.promotion.new_price)}</Badge>}</div>
              </div>
              <Barcode code={p.barcode} />
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>Qoldiq: <b>{qtyFmt(p.stock, p.unit)}</b></div>
              <div>Sotish: <b>{som(p.sell_price)}</b></div>
              {p.cost_price !== undefined && <div>Kelish: <b>{som(p.cost_price)}</b></div>}
              {p.stock_value !== undefined && <div>Qiymat: <b>{som(p.stock_value)}</b></div>}
            </div>
            {p.warranty_note && <div className="rounded-xl bg-violet-50 p-3 text-sm dark:bg-violet-500/10">ℹ️ {p.warranty_note}</div>}
            <Card title="Partiyalar (FEFO tartibida)" pad={false}>
              <Table head={['Partiya', 'Qoldiq', 'Muddat', 'Manba', 'Holat']}>
                {p.batches.map((b) => (
                  <tr key={b.id}><td className="td">{b.batch_no || `#${b.id}`}</td><td className="td">{qtyFmt(b.qty_remaining, p.unit)}</td><td className="td">{b.expiry_date ? <Badge tone={b.expired ? 'red' : b.days_left <= p.warn_days ? 'amber' : 'green'}>{dateFmt(b.expiry_date)} ({b.days_left} kun)</Badge> : '—'}</td><td className="td text-xs">{{ ishlab_chiqaruvchi: 'Ishlab chiqaruvchi', ai_tasdiqlangan: 'AI taxmini (tasdiqlangan)' }[b.expiry_source] || '—'}</td><td className="td">{b.status === 'tekshiruv' ? <Badge tone="amber">Tekshiruvda</Badge> : <Badge tone="green">Faol</Badge>}</td></tr>
                ))}
              </Table>
              {!p.batches.length && <Empty>Qoldiq yo‘q</Empty>}
            </Card>
          </div>
        )}
      </Async>
    </Modal>
  );
}

export default function Products() {
  const { can } = useAuth();
  const meta = useMeta();
  const [q, setQ] = useState('');
  const [f, setF] = useState({ category_id: '', status: '', expiry: '', archived: false });
  const dq = useDebounced(q);
  const st = useApi(() => get(`/products${qs({ q: dq, ...f, archived: f.archived ? '1' : '' })}`), [dq, f]);
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);

  const remove = async (p) => {
    if (!window.confirm(`"${p.name}" o‘chirilsinmi? Tarixi bo‘lsa arxivga olinadi.`)) return;
    try { const r = await del(`/products/${p.id}`); toast.success(r.archived ? 'Arxivga olindi' : 'O‘chirildi'); st.reload(); } catch (e) { toast.error(e.message); }
  };
  const restore = async (p) => { try { await post(`/products/${p.id}/restore`); toast.success('Qaytarildi'); st.reload(); } catch (e) { toast.error(e.message); } };

  return (
    <>
      <PageHeader title="Mahsulotlar" subtitle="Kod, SKU, shtrix-kod, narx va qoldiq">
        {can('products.write') && <Button onClick={() => setEdit({})}>+ Mahsulot qo‘shish</Button>}
      </PageHeader>
      <Card className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Input className="lg:col-span-2" placeholder="Nom, SKU yoki shtrix-kod…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}><option value="">Barcha kategoriyalar</option>{meta.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Barcha qoldiq</option><option value="yetarli">Yetarli</option><option value="kam">Kam qoldi</option><option value="tugagan">Tugagan</option></Select>
          <Select value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })}><option value="">Barcha muddat</option><option value="yaqin">Muddati yaqin</option><option value="otgan">Muddati o‘tgan</option><option value="belgilanmagan">Muddat belgilanmagan</option></Select>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.target.checked })} /> Arxivdagilarni ko‘rsatish</label>
      </Card>
      <Card pad={false}>
        <Async state={st}>
          {(rows) => (
            <>
              <Table head={['Mahsulot', 'SKU / Shtrix-kod', 'Sotish narxi', 'Qoldiq', 'Muddat', '']}>
                {rows.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-white/5">
                    <td className="td"><button className="flex items-center gap-3 text-left" onClick={() => setView(p.id)}><ProductThumb p={p} /><div><div className="font-semibold">{p.name}</div><div className="text-xs text-slate-500">{p.category_name}{p.location ? ` · ${p.location}` : ''}</div></div></button></td>
                    <td className="td"><div className="font-mono text-xs">{p.sku}</div><div className="font-mono text-xs text-slate-500">{p.barcode || '—'}</div></td>
                    <td className="td">{som(p.sell_price)}</td>
                    <td className="td"><div>{qtyFmt(p.stock, p.unit)}</div>{stockBadge(p.stock_status)}</td>
                    <td className="td">{expiryBadge(p)}</td>
                    <td className="td text-right">
                      {can('products.write') && (f.archived ? <Button variant="ghost" onClick={() => restore(p)}>Qaytarish</Button> : <><Button variant="ghost" onClick={() => setEdit(p)}>✎</Button> <Button variant="ghost" onClick={() => remove(p)}>🗑</Button></>)}
                    </td>
                  </tr>
                ))}
              </Table>
              {!rows.length && <Empty>Mahsulot topilmadi. “+ Mahsulot qo‘shish” tugmasi bilan yangisini qo‘shing.</Empty>}
            </>
          )}
        </Async>
      </Card>
      {edit && <ProductForm product={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); }} />}
      {view && <ProductDetail id={view} onClose={() => setView(null)} onEdit={(p) => { setView(null); setEdit(p); }} />}
    </>
  );
}
