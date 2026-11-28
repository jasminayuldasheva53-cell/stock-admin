import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { get, newKey, post, qs } from '@/api';
import { useAuth, useMeta } from '@/auth';
import { useAction, useApi } from '@/hooks';
import { Async, Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, ProductThumb, Select, Table, dateFmt, dateTimeFmt, fmt, qtyFmt, som } from '@/ui';

const ST = { yakunlangan: ['green', 'Yakunlangan'], qisman_qaytarilgan: ['amber', 'Qisman qaytarilgan'], qaytarilgan: ['red', 'Qaytarilgan'], bekor_qilingan: ['red', 'Bekor qilingan'] };

function Receipt({ sale, onClose }) {
  const meta = useMeta();
  const st = useApi(() => get('/settings'));
  return (
    <Modal open onClose={onClose} title="Chek" footer={<><Button variant="ghost" onClick={onClose}>Yopish</Button><Button onClick={() => window.print()}>🖨 Chop etish</Button></>}>
      <div className="mx-auto max-w-xs space-y-2 font-mono text-sm">
        <div className="text-center font-bold">{st.data?.store_name || 'Do‘kon'}</div>
        <div className="text-center text-xs">{sale.code} · {dateTimeFmt(sale.date)}</div>
        <hr />
        {sale.items.map((i) => <div key={i.id}><div>{i.name}</div><div className="flex justify-between"><span>{qtyFmt(i.quantity, i.unit)} × {fmt(i.sell_price)}</span><span>{fmt(i.line_total)}</span></div></div>)}
        <hr />
        {sale.discount > 0 && <div className="flex justify-between"><span>Chegirma</span><span>−{fmt(sale.discount)}</span></div>}
        <div className="flex justify-between text-base font-bold"><span>JAMI</span><span>{fmt(sale.total)}</span></div>
        <div className="text-xs">To‘lov: {sale.payment_type}</div>
        <div className="text-center text-xs">{st.data?.receipt_footer}</div>
      </div>
    </Modal>
  );
}

function POS({ onDone }) {
  const { user } = useAuth();
  const meta = useMeta();
  const all = useApi(() => get('/products'));
  const [cart, setCart] = useState([]);
  const [code, setCode] = useState('');
  const [disc, setDisc] = useState({ type: 'percent', value: '' });
  const [pay, setPay] = useState({ payment_type: 'naqd', customer_name: '', paid_amount: '', due_days: 14 });
  const [done, setDone] = useState(null);
  const [run, busy] = useAction();
  const key = useRef(newKey());
  const input = useRef(null);
  useEffect(() => { input.current?.focus(); }, []);

  const list = (all.data || []).filter((p) => !p.archived);
  const hits = useMemo(() => {
    const c = code.trim().toLowerCase();
    if (!c) return [];
    return list.filter((p) => p.name.toLowerCase().includes(c) || p.sku.toLowerCase().includes(c) || (p.barcode || '').includes(c)).slice(0, 6);
  }, [code, list]);

  const add = (p) => {
    if (p.sellable <= 0) return toast.error(`"${p.name}" — sotuvga yaroqli qoldiq yo‘q${p.expired_qty > 0 ? ' (muddati o‘tgan)' : ''}`);
    setCart((c) => {
      const ex = c.find((x) => x.id === p.id);
      if (ex) return c.map((x) => (x.id === p.id ? { ...x, qty: x.qty + 1 } : x));
      return [...c, { id: p.id, name: p.name, unit: p.unit, price: p.sell_price, qty: p.unit === 'kg' || p.unit === 'litr' ? 1 : 1, max: p.sellable, image: p.image }];
    });
    setCode(''); input.current?.focus();
  };
  const onEnter = async () => {
    const c = code.trim();
    if (!c) return;
    try {
      const r = await get(`/products/lookup${qs({ code: c })}`);
      if (r.exact) return add(r.exact);
      if (r.matches.length === 1) return add(r.matches[0]);
      if (!r.matches.length) toast.error('Mahsulot topilmadi');
    } catch (e) { toast.error(e.message); }
  };
  const setQty = (id, v) => setCart((c) => c.map((x) => (x.id === id ? { ...x, qty: v } : x)));

  const subtotal = cart.reduce((s, x) => s + Math.round((Number(x.qty) || 0) * x.price), 0);
  const discount = Math.round(disc.type === 'percent' ? (subtotal * Math.min(Number(disc.value) || 0, 100)) / 100 : Math.min(Number(disc.value) || 0, subtotal));
  const total = subtotal - discount;

  const submit = async () => {
    if (!cart.length) return toast.error('Savat bo‘sh');
    if (cart.some((x) => !(Number(x.qty) > 0))) return toast.error('Miqdorni to‘g‘ri kiriting');
    if (pay.payment_type === 'nasiya' && !pay.customer_name.trim()) return toast.error('Nasiya uchun mijoz ismini kiriting');
    try {
      const sale = await run(() => post('/sales', {
        items: cart.map((x) => ({ product_id: x.id, quantity: Number(x.qty) })),
        discount: Number(disc.value) > 0 ? { type: disc.type, value: Number(disc.value) } : undefined,
        payment_type: pay.payment_type, customer_name: pay.customer_name, paid_amount: Number(pay.paid_amount) || 0, due_days: Number(pay.due_days) || 14,
      }, { key: key.current }), 'Sotuv amalga oshirildi');
      sale.warnings?.forEach((w) => toast(w, { icon: '⚠️' }));
      key.current = newKey();
      setCart([]); setDisc({ type: 'percent', value: '' }); setPay({ ...pay, customer_name: '', paid_amount: '' });
      setDone(sale); all.reload(); onDone();
    } catch { /* toast ko'rsatildi */ }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card className="lg:col-span-3" title="Savdo (kassa)">
        <div className="relative">
          <Input ref={input} value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), onEnter())} placeholder="Shtrix-kod skanerlang, SKU yoki nom yozing…" />
          {hits.length > 0 && (
            <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-soft dark:border-white/10 dark:bg-ink-800">
              {hits.map((p) => (
                <button key={p.id} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-white/10" onClick={() => add(p)}>
                  <ProductThumb p={p} size={32} /><div className="flex-1"><div className="text-sm font-semibold">{p.name}</div><div className="text-xs text-slate-500">{p.sku} · qoldiq {qtyFmt(p.sellable, p.unit)}</div></div><b className="text-sm">{som(p.sell_price)}</b>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="mt-4 space-y-2">
          {cart.map((x) => (
            <div key={x.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-2 dark:border-white/10">
              <ProductThumb p={x} size={36} />
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{x.name}</div><div className="text-xs text-slate-500">{som(x.price)} / {x.unit} · bor: {qtyFmt(x.max, x.unit)}</div></div>
              <Input className="w-24" type="number" min="0" step={['dona', 'quti', 'paket'].includes(x.unit) ? 1 : 0.1} value={x.qty} onChange={(e) => setQty(x.id, e.target.value)} />
              <div className="w-24 text-right text-sm font-bold">{fmt(Math.round((Number(x.qty) || 0) * x.price))}</div>
              <button className="px-2 text-slate-400 hover:text-rose-500" onClick={() => setCart((c) => c.filter((y) => y.id !== x.id))} aria-label="Olib tashlash">×</button>
            </div>
          ))}
          {!cart.length && <Empty>Savat bo‘sh. Shtrix-kodni skanerlang yoki qidiring.</Empty>}
        </div>
      </Card>
      <Card className="lg:col-span-2" title="To‘lov">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Chegirma turi"><Select value={disc.type} onChange={(e) => setDisc({ ...disc, type: e.target.value })}><option value="percent">Foiz (%)</option><option value="amount">Summa (so‘m)</option></Select></Field>
            <Field label="Chegirma"><Input type="number" min="0" value={disc.value} onChange={(e) => setDisc({ ...disc, value: e.target.value })} /></Field>
          </div>
          <Field label="To‘lov turi"><Select value={pay.payment_type} onChange={(e) => setPay({ ...pay, payment_type: e.target.value })}>{meta.payment_methods.map((m) => <option key={m} value={m}>{{ naqd: 'Naqd', karta: 'Karta', nasiya: 'Nasiya (qarz)' }[m]}</option>)}</Select></Field>
          {pay.payment_type === 'nasiya' && <>
            <Field label="Mijoz ismi *"><Input value={pay.customer_name} onChange={(e) => setPay({ ...pay, customer_name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Hozir to‘ladi"><Input type="number" min="0" value={pay.paid_amount} onChange={(e) => setPay({ ...pay, paid_amount: e.target.value })} /></Field><Field label="Muddat (kun)"><Input type="number" min="1" value={pay.due_days} onChange={(e) => setPay({ ...pay, due_days: e.target.value })} /></Field></div>
          </>}
          <div className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5">
            <div className="flex justify-between"><span>Oraliq summa</span><span>{som(subtotal)}</span></div>
            {discount > 0 && <div className="flex justify-between text-emerald-600"><span>Chegirma</span><span>−{som(discount)}</span></div>}
            <div className="flex justify-between font-display text-xl font-extrabold"><span>Jami</span><span>{som(total)}</span></div>
          </div>
          <Button className="w-full" loading={busy} onClick={submit} disabled={!cart.length}>Sotish</Button>
        </div>
      </Card>
      {done && <Receipt sale={done} onClose={() => setDone(null)} />}
    </div>
  );
}

function SaleDetail({ id, onClose, onChanged }) {
  const { can, user } = useAuth();
  const st = useApi(() => get(`/sales/${id}`), [id]);
  const [run, busy] = useAction();
  const [pay, setPay] = useState('');
  const [reason, setReason] = useState('');
  const act = async (fn, msg) => { try { await run(fn, msg); st.reload(); onChanged(); } catch { /* */ } };
  return (
    <Modal open wide onClose={onClose} title="Sotuv ma’lumoti">
      <Async state={st}>{(s) => {
        const canReturn = can('sales.return') && !['qaytarilgan', 'bekor_qilingan'].includes(s.status);
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap justify-between gap-2">
              <div><div className="font-display text-xl font-bold">{s.code}</div><div className="text-sm text-slate-500">{dateTimeFmt(s.date)} · Sotuvchi: {s.seller_name || '—'} · {s.payment_type}{s.customer_name ? ` · ${s.customer_name}` : ''}</div></div>
              <Badge tone={ST[s.status]?.[0]}>{ST[s.status]?.[1] || s.status}</Badge>
            </div>
            <Table head={['Mahsulot', 'Miqdor', 'Narx', 'Qaytarilgan', { label: 'Summa', right: true }]}>
              {s.items.map((i) => <tr key={i.id}><td className="td">{i.name}<div className="text-xs text-slate-500">{i.allocations?.map((a) => `${a.batch_no || '#'}: ${a.quantity}`).join(', ')}</div></td><td className="td">{qtyFmt(i.quantity, i.unit)}</td><td className="td">{fmt(i.sell_price)}</td><td className="td">{i.returned_qty || 0}</td><td className="td text-right">{fmt(i.net_total)}</td></tr>)}
            </Table>
            <div className="grid gap-1 text-right text-sm">
              {s.discount > 0 && <div>Chegirma: −{som(s.discount)}</div>}
              <div className="text-lg font-bold">Jami: {som(s.total)}</div>
              {s.refunded > 0 && <div className="text-rose-600">Qaytarilgan: {som(s.refunded)}</div>}
              {s.profit !== undefined && <div className="text-emerald-600">Foyda: {som(s.profit)}</div>}
              {s.payment_type === 'nasiya' && <div>To‘langan: {som(s.paid)} · Qarz: <b>{som(s.debt)}</b> · muddat {dateFmt(s.due_date)}</div>}
            </div>
            {s.payment_type === 'nasiya' && s.debt > 0 && can('sales.create') && (
              <div className="flex gap-2"><Input type="number" min="0" placeholder="To‘lov summasi" value={pay} onChange={(e) => setPay(e.target.value)} /><Button loading={busy} onClick={() => act(() => post(`/sales/${id}/payments`, { amount: Number(pay), method: 'naqd' }, { key: newKey() }), 'To‘lov qabul qilindi')}>To‘lovni qabul qilish</Button></div>
            )}
            {canReturn && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/10">
                <Input placeholder="Sabab (ixtiyoriy)" value={reason} onChange={(e) => setReason(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  <Button variant="danger" loading={busy} onClick={() => window.confirm('Sotuv to‘liq bekor qilinsinmi? Tovar omborga qaytadi.') && act(() => post(`/sales/${id}/return`, { kind: 'bekor', reason }, { key: newKey() }), 'Sotuv bekor qilindi')}>To‘liq bekor qilish</Button>
                  {s.items.filter((i) => i.returnable > 0).map((i) => (
                    <Button key={i.id} variant="ghost" loading={busy} onClick={() => {
                      const q = Number(window.prompt(`"${i.name}" — nechta qaytariladi? (max ${i.returnable})`, String(i.returnable)));
                      if (q > 0) act(() => post(`/sales/${id}/return`, { kind: 'qaytarish', reason, items: [{ sale_item_id: i.id, quantity: q }] }, { key: newKey() }), 'Qaytarildi');
                    }}>↩ {i.name}</Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      }}</Async>
    </Modal>
  );
}

export default function Sales() {
  const { can } = useAuth();
  const meta = useMeta();
  const [f, setF] = useState({ from: '', to: '', payment_type: '', status: '', q: '' });
  const st = useApi(() => get(`/sales${qs(f)}`), [f]);
  const [view, setView] = useState(null);
  return (
    <>
      <PageHeader title="Sotuvlar" subtitle="Kassa va sotuvlar tarixi" />
      {can('sales.create') && <div className="mb-6"><POS onDone={st.reload} /></div>}
      <Card title="Sotuvlar tarixi" pad={false} className="overflow-hidden">
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          <Select value={f.payment_type} onChange={(e) => setF({ ...f, payment_type: e.target.value })}><option value="">Barcha to‘lov</option>{meta.payment_methods.map((m) => <option key={m}>{m}</option>)}</Select>
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Barcha holat</option>{Object.entries(ST).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</Select>
          <Input placeholder="Chek / mijoz…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        </div>
        <Async state={st}>{(rows) => (<>
          <Table head={['Chek', 'Vaqt', 'Sotuvchi', 'To‘lov', { label: 'Jami', right: true }, 'Holat']}>
            {rows.map((s) => (
              <tr key={s.id} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5" onClick={() => setView(s.id)}>
                <td className="td font-semibold">{s.code}{s.is_demo ? <Badge className="ml-2" tone="violet">demo</Badge> : null}</td><td className="td">{dateTimeFmt(s.date)}</td><td className="td">{s.seller_name || '—'}</td><td className="td">{s.payment_type}</td><td className="td text-right">{som(s.total)}</td><td className="td"><Badge tone={ST[s.status]?.[0]}>{ST[s.status]?.[1] || s.status}</Badge></td>
              </tr>
            ))}
          </Table>
          {!rows.length && <Empty>Sotuv topilmadi</Empty>}
        </>)}</Async>
      </Card>
      {view && <SaleDetail id={view} onClose={() => setView(null)} onChanged={st.reload} />}
    </>
  );
}
