import { useState } from 'react';
import toast from 'react-hot-toast';
import { get, newKey, post, qs } from '@/api';
import { useAuth, useMeta } from '@/auth';
import WriteOff from '@/components/WriteOff';
import { useAction, useApi, useDebounced } from '@/hooks';
import { Async, Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, ProductThumb, Select, Stat, Table, cn, dateFmt, dateTimeFmt, expiryBadge, qtyFmt, som, stockBadge } from '@/ui';

const TYPES = { kirim: 'Kirim', sotuv: 'Sotuv', qaytarish: 'Qaytarish', hisobdan_chiqarish: 'Hisobdan chiqarish', inventarizatsiya: 'Inventarizatsiya', bekor: 'Bekor' };

function Inventory({ products, onClose, onDone }) {
  const [counts, setCounts] = useState({});
  const [run, busy] = useAction();
  const key = useState(newKey)[0];
  const go = async () => {
    const items = Object.entries(counts).filter(([, v]) => v !== '').map(([id, v]) => ({ product_id: Number(id), counted: Number(v) }));
    if (!items.length) return toast.error('Kamida bitta mahsulotni sanang');
    try {
      const r = await run(() => post('/stock/inventory', { items }, { key }));
      toast.success(`Tekshirildi: ${r.checked}, o‘zgargan: ${r.changed}${r.shortage_loss ? `, kamomad zarari: ${som(r.shortage_loss)}` : ''}`);
      onDone();
    } catch { /* */ }
  };
  return (
    <Modal open wide onClose={onClose} title="Inventarizatsiya" footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button loading={busy} onClick={go}>Natijani qo‘llash</Button></>}>
      <p className="mb-3 text-sm text-slate-500">Haqiqiy sanalgan miqdorni kiriting (bo‘sh qoldirilganlar o‘zgarmaydi). Kamomad zarar sifatida yoziladi.</p>
      <Table head={['Mahsulot', 'Tizimda', 'Sanalgan']}>
        {products.map((p) => <tr key={p.id}><td className="td">{p.name}</td><td className="td">{qtyFmt(p.stock, p.unit)}</td><td className="td"><Input className="w-28" type="number" min="0" step="any" value={counts[p.id] ?? ''} onChange={(e) => setCounts({ ...counts, [p.id]: e.target.value })} /></td></tr>)}
      </Table>
    </Modal>
  );
}

export default function Stock() {
  const { can } = useAuth();
  const meta = useMeta();
  const [tab, setTab] = useState('qoldiq');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [mv, setMv] = useState({ type: '', product_id: '' });
  const [wo, setWo] = useState(null);
  const [inv, setInv] = useState(false);
  const prods = useApi(() => get(`/products${qs({ q: dq })}`), [dq]);
  const batches = useApi(() => get('/stock/batches'), []);
  const moves = useApi(() => get(`/stock/movements${qs(mv)}`), [mv]);
  const reloadAll = () => { prods.reload(); batches.reload(); moves.reload(); };
  const w = can('stock.write');
  const setStatus = async (b, status) => { try { await post(`/stock/batches/${b.id}/status`, { status }); toast.success('Holat o‘zgartirildi'); reloadAll(); } catch (e) { toast.error(e.message); } };

  return (
    <>
      <PageHeader title="Ombor qoldig‘i" subtitle="Qoldiq = partiyalar yig‘indisi; har bir o‘zgarish jurnalga yoziladi">
        {w && <Button variant="ghost" onClick={() => setInv(true)}>Inventarizatsiya</Button>}
      </PageHeader>
      <div className="mb-4 flex gap-2">{[['qoldiq', 'Mahsulotlar'], ['partiya', 'Partiyalar'], ['harakat', 'Harakatlar jurnali']].map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={cn('rounded-xl px-4 py-2 text-sm font-semibold', tab === k ? 'bg-brand-gradient text-white' : 'btn-ghost border')}>{l}</button>)}</div>

      {tab === 'qoldiq' && <>
        <Async state={prods} skeleton={<div className="skeleton h-24" />}>{(rows) => (
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Mahsulot turlari" value={rows.filter((p) => p.stock > 0).length} />
            <Stat label="Ombor qiymati (kelish)" value={som(rows.reduce((a, p) => a + (p.stock_value || 0), 0))} />
            <Stat label="Kam qolgan" value={rows.filter((p) => p.stock_status === 'kam').length} tone="amber" />
            <Stat label="Tugagan" value={rows.filter((p) => p.stock_status === 'tugagan').length} tone="red" />
          </div>
        )}</Async>
        <Card pad={false}>
          <div className="p-4"><Input placeholder="Nom, SKU yoki shtrix-kod…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Async state={prods}>{(rows) => (<>
            <Table head={['Mahsulot', 'Qoldiq', 'Sotuvga yaroqli', 'Minimum', 'Muddat', 'Holat', '']}>
              {rows.map((p) => (
                <tr key={p.id}><td className="td"><div className="flex items-center gap-3"><ProductThumb p={p} size={32} /><div><div className="font-semibold">{p.name}</div><div className="font-mono text-xs text-slate-500">{p.sku}</div></div></div></td>
                  <td className="td">{qtyFmt(p.stock, p.unit)}</td><td className="td">{qtyFmt(p.sellable, p.unit)}{p.expired_qty > 0 && <div className="text-xs text-rose-500">muddati o‘tgan: {qtyFmt(p.expired_qty, p.unit)}</div>}</td><td className="td">{qtyFmt(p.min_stock, p.unit)}</td><td className="td">{expiryBadge(p)}</td><td className="td">{stockBadge(p.stock_status)}</td>
                  <td className="td text-right">{w && p.stock > 0 && <Button variant="ghost" onClick={() => setWo({ product_id: p.id, name: p.name, unit: p.unit, max: p.stock })}>Chiqarish</Button>}</td></tr>
              ))}
            </Table>
            {!rows.length && <Empty />}
          </>)}</Async>
        </Card>
      </>}

      {tab === 'partiya' && <Card pad={false}><Async state={batches}>{(rows) => (<>
        <Table head={['Mahsulot', 'Partiya', 'Qoldiq', 'Muddat', 'Manba', 'Qiymat', 'Holat', '']}>
          {rows.map((b) => {
            const exp = b.expiry_date && b.expiry_date < meta.today;
            return (
              <tr key={b.id}><td className="td">{b.product_name}</td><td className="td">{b.batch_no || `#${b.id}`}</td><td className="td">{qtyFmt(b.qty_remaining, b.unit)}</td><td className="td">{b.expiry_date ? <Badge tone={exp ? 'red' : 'slate'}>{dateFmt(b.expiry_date)}</Badge> : '—'}</td><td className="td text-xs">{{ ishlab_chiqaruvchi: 'Ishlab chiqaruvchi', ai_tasdiqlangan: 'AI (tasdiqlangan)' }[b.expiry_source] || '—'}</td><td className="td">{som(b.value)}</td><td className="td">{b.status === 'tekshiruv' ? <Badge tone="amber">Tekshiruvda</Badge> : exp ? <Badge tone="red">Bloklangan</Badge> : <Badge tone="green">Faol</Badge>}</td>
                <td className="td text-right whitespace-nowrap">{w && <>
                  {b.status === 'faol' ? <Button variant="ghost" onClick={() => setStatus(b, 'tekshiruv')}>Karantin</Button> : !exp && <Button variant="ghost" onClick={() => setStatus(b, 'faol')}>Sotuvga</Button>}{' '}
                  <Button variant="ghost" onClick={() => setWo({ batch_id: b.id, name: `${b.product_name} (${b.batch_no || b.id})`, unit: b.unit, max: b.qty_remaining, reason: exp ? 'Muddati o‘tgan' : undefined })}>Chiqarish</Button></>}</td></tr>
            );
          })}
        </Table>
        {!rows.length && <Empty />}
      </>)}</Async></Card>}

      {tab === 'harakat' && <Card pad={false}>
        <div className="grid gap-3 p-4 sm:grid-cols-2"><Select value={mv.type} onChange={(e) => setMv({ ...mv, type: e.target.value })}><option value="">Barcha turlar</option>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Select value={mv.product_id} onChange={(e) => setMv({ ...mv, product_id: e.target.value })}><option value="">Barcha mahsulotlar</option>{(prods.data || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
        <Async state={moves}>{(rows) => (<>
          <Table head={['Vaqt', 'Mahsulot', 'Tur', 'O‘zgarish', 'Oldin → Keyin', 'Izoh']}>
            {rows.map((m) => <tr key={m.id}><td className="td whitespace-nowrap">{dateTimeFmt(m.date)}</td><td className="td">{m.product_name}</td><td className="td"><Badge tone={m.delta >= 0 ? 'green' : 'amber'}>{TYPES[m.type] || m.type}</Badge></td><td className={cn('td font-semibold', m.delta >= 0 ? 'text-emerald-600' : 'text-rose-600')}>{m.delta > 0 ? '+' : ''}{qtyFmt(m.delta, m.unit)}</td><td className="td text-xs">{qtyFmt(m.before_qty)} → {qtyFmt(m.after_qty)}</td><td className="td text-xs">{m.reason}{m.note ? ` · ${m.note}` : ''}</td></tr>)}
          </Table>
          {!rows.length && <Empty />}
        </>)}</Async>
      </Card>}

      {wo && <WriteOff target={wo} onClose={() => setWo(null)} onDone={() => { setWo(null); reloadAll(); }} />}
      {inv && prods.data && <Inventory products={prods.data} onClose={() => setInv(false)} onDone={() => { setInv(false); reloadAll(); }} />}
    </>
  );
}
