import { useState } from 'react';
import toast from 'react-hot-toast';
import { get, post } from '@/api';
import { useAuth } from '@/auth';
import WriteOff from '@/components/WriteOff';
import { useApi } from '@/hooks';
import { Async, Badge, Button, Card, Empty, PageHeader, Stat, Table, dateFmt, qtyFmt, som } from '@/ui';

export default function Expiry() {
  const { can } = useAuth();
  const st = useApi(() => get('/expiry'));
  const [wo, setWo] = useState(null);
  const w = can('stock.write');
  const quarantine = async () => {
    if (!window.confirm('Muddati o‘tgan barcha partiyalar karantinga olinsinmi? (sotuvdan butunlay chiqariladi)')) return;
    try { const r = await post('/stock/quarantine-expired'); toast.success(`${r.count} ta partiya karantinga olindi`); st.reload(); } catch (e) { toast.error(e.message); }
  };
  const row = (b, expired) => (
    <tr key={b.id}><td className="td">{b.product_name}</td><td className="td">{b.batch_no || `#${b.id}`}</td><td className="td">{qtyFmt(b.qty_remaining, b.unit)}</td><td className="td"><Badge tone={expired ? 'red' : b.days_left <= 3 ? 'red' : b.days_left <= 7 ? 'amber' : 'slate'}>{dateFmt(b.expiry_date)}{expired ? ` (${-b.days_left} kun o‘tgan)` : ` (${b.days_left} kun)`}</Badge></td><td className="td">{som(b.value)}</td><td className="td text-right">{w && <Button variant="ghost" onClick={() => setWo({ batch_id: b.id, name: `${b.product_name} (${b.batch_no || b.id})`, unit: b.unit, max: b.qty_remaining, reason: expired ? 'Muddati o‘tgan' : undefined })}>Chiqarish</Button>}</td></tr>
  );
  return (
    <>
      <PageHeader title="Yaroqlilik muddati" subtitle="Muddati o‘tgan tovar sotilmaydi — karantin yoki hisobdan chiqarish">{w && <Button variant="ghost" onClick={quarantine}>Muddati o‘tganlarni karantinga olish</Button>}</PageHeader>
      <Async state={st}>{(d) => (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Stat label="Muddati o‘tgan" value={d.expired.batches} sub={som(d.expired.value)} tone={d.expired.batches ? 'red' : undefined} />
            {d.windows.map((x) => <Stat key={x.days} label={`${x.days} kun ichida`} value={x.batches} sub={`${x.products} mahsulot · ${som(x.value)}`} tone={x.days <= 3 && x.batches ? 'amber' : undefined} />)}
          </div>
          <Card title="Muddati o‘tgan partiyalar" pad={false}>
            <Table head={['Mahsulot', 'Partiya', 'Qoldiq', 'Muddat', 'Qiymat', '']}>{d.expired.rows.map((b) => row(b, true))}</Table>
            {!d.expired.rows.length && <Empty>Muddati o‘tgan partiya yo‘q 🎉</Empty>}
          </Card>
          <Card title="Tez sotish kerak (7 kun ichida)" pad={false}>
            <Table head={['Mahsulot', 'Partiya', 'Qoldiq', 'Muddat', 'Qiymat', '']}>{d.urgent.map((b) => row(b, false))}</Table>
            {!d.urgent.length && <Empty>Shoshilinch partiya yo‘q</Empty>}
          </Card>
          <Card title="30 kun ichida tugaydiganlar" pad={false}>
            <Table head={['Mahsulot', 'Partiya', 'Qoldiq', 'Muddat', 'Qiymat', '']}>{d.upcoming.map((b) => row(b, false))}</Table>
            {!d.upcoming.length && <Empty />}
          </Card>
        </div>
      )}</Async>
      {wo && <WriteOff target={wo} onClose={() => setWo(null)} onDone={() => { setWo(null); st.reload(); }} />}
    </>
  );
}
