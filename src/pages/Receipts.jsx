import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { del, get, newKey, post, put, qs } from '@/api';
import { useAuth, useMeta } from '@/auth';
import ShelfLife from '@/components/ShelfLife';
import { useAction, useApi } from '@/hooks';
import { Async, Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Table, Textarea, dateFmt, dateTimeFmt, fmt, qtyFmt, som } from '@/ui';

const STATUS = { qoralama: ['amber', 'Qoralama'], tasdiqlangan: ['green', 'Tasdiqlangan'], bekor: ['red', 'Bekor qilingan'] };
const SRC = { ishlab_chiqaruvchi: 'Ishlab chiqaruvchi', ai_tasdiqlangan: 'AI taxmini (tasdiqlangan)', belgilanmagan: 'Belgilanmagan', yoq: 'Muddat yo‘q' };
const line0 = () => ({ _k: Math.random(), product_id: '', quantity: '', cost_price: '', batch_no: '', produced_at: '', expiry_date: '', expiry_source: 'ishlab_chiqaruvchi' });

function ReceiptForm({ receipt, onClose, onSaved }) {
  const meta = useMeta();
  const products = useApi(() => get('/products'));
  const [head, setHead] = useState({ supplier_id: receipt?.supplier_id || '', doc_date: receipt?.doc_date || meta.today, note: receipt?.note || '' });
  const [lines, setLines] = useState(receipt ? receipt.items.map((i) => ({ ...i, _k: Math.random(), batch_no: i.batch_no || '', produced_at: i.produced_at || '', expiry_date: i.expiry_date || '' })) : [line0()]);
  const [scan, setScan] = useState('');
  const [errs, setErrs] = useState('');
  const [run, busy] = useAction();
  const key = useRef(newKey());
  const list = products.data || [];
  const byId = (id) => list.find((p) => p.id === Number(id));
  const total = lines.reduce((s, l) => s + Math.round((Number(l.quantity) || 0) * (Number(l.cost_price) || 0)), 0);

  const setLine = (k, patch) => setLines((ls) => ls.map((l) => (l._k === k ? { ...l, ...patch } : l)));
  const pickProduct = (k, id) => { const p = byId(id); setLine(k, { product_id: id, cost_price: p ? p.cost_price : '' }); };
  const addByCode = () => {
    const c = scan.trim().toLowerCase();
    if (!c) return;
    const p = list.find((x) => x.barcode === c || x.sku.toLowerCase() === c);
    if (!p) return toast.error('Bu kod bilan mahsulot topilmadi. Avval “Mahsulotlar” bo‘limida qo‘shing');
    setLines((ls) => {
      const ex = ls.find((l) => Number(l.product_id) === p.id);
      if (ex) return ls.map((l) => (l === ex ? { ...l, quantity: String((Number(l.quantity) || 0) + 1) } : l));
      return [...ls.filter((l) => l.product_id), { ...line0(), product_id: p.id, cost_price: p.cost_price, quantity: '1' }];
    });
    setScan('');
  };

  const payload = () => ({
    ...head, supplier_id: head.supplier_id || null,
    items: lines.filter((l) => l.product_id).map((l) => ({ product_id: Number(l.product_id), quantity: Number(l.quantity), cost_price: Number(l.cost_price) || 0, batch_no: l.batch_no || undefined, produced_at: l.produced_at || undefined, expiry_date: l.expiry_date || undefined, expiry_source: l.expiry_date ? l.expiry_source : undefined })),
  });
  const save = async (confirm) => {
    setErrs('');
    const p = payload();
    if (!p.items.length) return setErrs('Kamida bitta mahsulot qo‘shing');
    try {
      let r;
      if (receipt) {
        r = await run(() => put(`/receipts/${receipt.id}`, p));
        if (confirm) r = await run(() => post(`/receipts/${receipt.id}/confirm`, {}, { key: key.current }));
      } else {
        r = await run(() => post('/receipts', { ...p, confirm }, { key: key.current }));
      }
      toast.success(confirm ? 'Kirim tasdiqlandi — qoldiq oshdi' : 'Qoralama saqlandi');
      onSaved(r);
    } catch (e) { setErrs(e.message); }
  };

  return (
    <Modal open wide onClose={onClose} title={receipt ? `Tahrirlash: ${receipt.code}` : 'Yangi kirim nakladnoyi'}
      footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="ghost" onClick={() => save(false)} loading={busy}>Qoralama saqlash</Button><Button onClick={() => save(true)} loading={busy}>Saqlash va tasdiqlash</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Yetkazib beruvchi"><Select value={head.supplier_id} onChange={(e) => setHead({ ...head, supplier_id: e.target.value })}><option value="">—</option>{meta.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Hujjat sanasi"><Input type="date" value={head.doc_date} onChange={(e) => setHead({ ...head, doc_date: e.target.value })} /></Field>
          <Field label="Izoh"><Input value={head.note} onChange={(e) => setHead({ ...head, note: e.target.value })} /></Field>
        </div>
        <div className="flex gap-2">
          <Input placeholder="Shtrix-kod yoki SKU ni skanerlang / yozing va Enter bosing" value={scan} onChange={(e) => setScan(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addByCode())} />
          <Button variant="ghost" onClick={addByCode}>Qo‘shish</Button>
        </div>
        <div className="space-y-3">
          {lines.map((l, i) => {
            const p = byId(l.product_id);
            const needDate = p?.shelf_mode === 'muddat';
            return (
              <div key={l._k} className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <div className="grid gap-3 sm:grid-cols-12">
                  <Field label={`${i + 1}. Mahsulot`} className="sm:col-span-5"><Select value={l.product_id} onChange={(e) => pickProduct(l._k, e.target.value)}><option value="">Tanlang…</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.sku})</option>)}</Select></Field>
                  <Field label={`Miqdor${p ? ` (${p.unit})` : ''}`} className="sm:col-span-2"><Input type="number" min="0" step="any" value={l.quantity} onChange={(e) => setLine(l._k, { quantity: e.target.value })} /></Field>
                  <Field label="Narxi" className="sm:col-span-2"><Input type="number" min="0" value={l.cost_price} onChange={(e) => setLine(l._k, { cost_price: e.target.value })} /></Field>
                  <div className="flex items-end justify-between gap-2 sm:col-span-3"><div className="text-sm"><div className="text-xs text-slate-500">Summa</div><b>{som(Math.round((Number(l.quantity) || 0) * (Number(l.cost_price) || 0)))}</b></div>{lines.length > 1 && <Button variant="ghost" onClick={() => setLines((ls) => ls.filter((x) => x._k !== l._k))}>🗑</Button>}</div>
                  <Field label="Partiya raqami" className="sm:col-span-3"><Input value={l.batch_no} onChange={(e) => setLine(l._k, { batch_no: e.target.value })} /></Field>
                  <Field label="Ishlab chiqarilgan" className="sm:col-span-3"><Input type="date" value={l.produced_at} onChange={(e) => setLine(l._k, { produced_at: e.target.value })} /></Field>
                  <Field label={`Yaroqlilik muddati${needDate ? ' *' : ''}`} className="sm:col-span-3" hint={l.expiry_date ? SRC[l.expiry_source] : ''}><Input type="date" value={l.expiry_date} onChange={(e) => setLine(l._k, { expiry_date: e.target.value, expiry_source: 'ishlab_chiqaruvchi' })} /></Field>
                  {needDate && <div className="sm:col-span-12"><ShelfLife name={p.name} kind={p.category_kind} receivedDate={head.doc_date} producedAt={l.produced_at} manufacturerExpiry={l.expiry_source === 'ishlab_chiqaruvchi' ? l.expiry_date : ''} onAccept={(d) => setLine(l._k, { expiry_date: d, expiry_source: 'ai_tasdiqlangan' })} /></div>}
                </div>
              </div>
            );
          })}
        </div>
        <Button variant="ghost" onClick={() => setLines((ls) => [...ls, line0()])}>+ Qator qo‘shish</Button>
        {errs && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{errs}</div>}
        <div className="text-right font-display text-xl font-extrabold">Jami: {som(total)}</div>
      </div>
    </Modal>
  );
}

function ReceiptView({ id, onClose, onEdit, onChanged }) {
  const { can } = useAuth();
  const st = useApi(() => get(`/receipts/${id}`), [id]);
  const [run, busy] = useAction();
  const act = async (fn, msg) => { await run(fn, msg); st.reload(); onChanged(); };
  return (
    <Modal open wide onClose={onClose} title="Kirim nakladnoyi"
      footer={st.data && <>
        <Button variant="ghost" onClick={() => window.print()}>🖨 Chop etish</Button>
        {can('receipts.write') && st.data.status === 'qoralama' && <><Button variant="ghost" onClick={() => onEdit(st.data)}>Tahrirlash</Button><Button variant="danger" onClick={async () => { if (window.confirm('Qoralama o‘chirilsinmi?')) { await run(() => del(`/receipts/${id}`), 'O‘chirildi'); onChanged(); onClose(); } }}>O‘chirish</Button><Button loading={busy} onClick={() => act(() => post(`/receipts/${id}/confirm`, {}, { key: newKey() }), 'Tasdiqlandi')}>Tasdiqlash</Button></>}
        {can('receipts.write') && st.data.status === 'tasdiqlangan' && <Button variant="danger" loading={busy} onClick={() => window.confirm('Kirim bekor qilinsinmi? Qoldiq kamayadi (sotilgan bo‘lsa — bekor qilib bo‘lmaydi).') && act(() => post(`/receipts/${id}/cancel`), 'Bekor qilindi')}>Bekor qilish</Button>}
      </>}>
      <Async state={st}>{(r) => (
        <div className="space-y-4" id="print-area">
          <div className="flex flex-wrap justify-between gap-3">
            <div><div className="font-display text-xl font-bold">{r.code}</div><div className="text-sm text-slate-500">Sana: {dateFmt(r.doc_date)} · Yetkazib beruvchi: {r.supplier_name || '—'}</div>{r.note && <div className="text-sm">Izoh: {r.note}</div>}</div>
            <Badge tone={STATUS[r.status]?.[0]}>{STATUS[r.status]?.[1] || r.status}</Badge>
          </div>
          <Table head={['#', 'Mahsulot', 'Partiya', 'Miqdor', 'Narx', 'Muddat', { label: 'Summa', right: true }]}>
            {r.items.map((it, i) => (
              <tr key={it.id}><td className="td">{i + 1}</td><td className="td">{it.product_name}<div className="font-mono text-xs text-slate-500">{it.sku}</div></td><td className="td">{it.batch_no || '—'}</td><td className="td">{qtyFmt(it.quantity, it.unit)}</td><td className="td">{fmt(it.cost_price)}</td><td className="td text-xs">{it.expiry_date ? `${dateFmt(it.expiry_date)} (${SRC[it.expiry_source] || ''})` : '—'}</td><td className="td text-right">{fmt(it.line_total)}</td></tr>
            ))}
          </Table>
          <div className="text-right font-display text-xl font-extrabold">Jami: {som(r.total)}</div>
          <div className="text-xs text-slate-500">Yaratdi: {r.created_by_name || '—'} · {dateTimeFmt(r.created_at)}{r.confirmed_by_name ? ` · Tasdiqladi: ${r.confirmed_by_name}` : ''}</div>
        </div>
      )}</Async>
    </Modal>
  );
}

export default function Receipts() {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const st = useApi(() => get(`/receipts${qs({ status })}`), [status]);
  const [form, setForm] = useState(null);
  const [view, setView] = useState(null);
  return (
    <>
      <PageHeader title="Kirim nakladnoylari" subtitle="Qoldiq faqat tasdiqlangan nakladnoy orqali oshadi">{can('receipts.write') && <Button onClick={() => setForm({})}>+ Yangi kirim</Button>}</PageHeader>
      <Card className="mb-4"><Select className="max-w-xs" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Barcha holatlar</option><option value="qoralama">Qoralama</option><option value="tasdiqlangan">Tasdiqlangan</option><option value="bekor">Bekor qilingan</option></Select></Card>
      <Card pad={false}>
        <Async state={st}>{(rows) => (<>
          <Table head={['Raqam', 'Sana', 'Yetkazib beruvchi', 'Qatorlar', { label: 'Jami', right: true }, 'Holat']}>
            {rows.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5" onClick={() => setView(r.id)}>
                <td className="td font-semibold">{r.code}{r.is_demo ? <Badge className="ml-2" tone="violet">demo</Badge> : null}</td><td className="td">{dateFmt(r.doc_date)}</td><td className="td">{r.supplier_name || '—'}</td><td className="td">{r.items_count}</td><td className="td text-right">{som(r.total)}</td><td className="td"><Badge tone={STATUS[r.status]?.[0]}>{STATUS[r.status]?.[1] || r.status}</Badge></td>
              </tr>
            ))}
          </Table>
          {!rows.length && <Empty>Nakladnoy yo‘q</Empty>}
        </>)}</Async>
      </Card>
      {form && <ReceiptForm receipt={form.id ? form : null} onClose={() => setForm(null)} onSaved={() => { setForm(null); st.reload(); }} />}
      {view && <ReceiptView id={view} onClose={() => setView(null)} onChanged={st.reload} onEdit={(r) => { setView(null); setForm(r); }} />}
    </>
  );
}
