import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Pie, PieChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import * as XLSX from 'xlsx';
import { api, get, qs } from '@/api';
import { useApi } from '@/hooks';
import { Async, Button, Card, Empty, Input, PageHeader, Select, Stat, Table, downloadFile, dateFmt, fmt, qtyFmt, som } from '@/ui';

const COLORS = ['#6366f1', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#0ea5e9', '#64748b'];

export default function Reports() {
  const [f, setF] = useState({ period: 'month', from: '', to: '' });
  const ready = f.period !== 'custom' || (f.from && f.to);
  const st = useApi(() => (ready ? get(`/reports${qs(f)}`) : Promise.resolve(null)), [f]);

  const csv = async () => {
    const res = await api('GET', `/reports/export.csv${qs(f)}`, undefined, { raw: true });
    downloadFile(`hisobot-${f.period}.csv`, await res.blob());
  };
  const excel = (r) => {
    const s = r.summary;
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
      { 'Ko‘rsatkich': 'Tushum', Qiymat: s.revenue }, { 'Ko‘rsatkich': 'Tannarx', Qiymat: s.cogs }, { 'Ko‘rsatkich': 'Yalpi foyda', Qiymat: s.gross_profit },
      { 'Ko‘rsatkich': 'Zarar', Qiymat: s.losses }, { 'Ko‘rsatkich': 'Sof foyda', Qiymat: s.net_profit }, { 'Ko‘rsatkich': 'Xarid xarajati', Qiymat: s.purchases_amount },
    ]), 'Umumiy');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.series), 'Dinamika');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.top_products.map((p) => ({ Mahsulot: p.name, Sotildi: p.qty, Birlik: p.unit, Tushum: p.revenue, Foyda: p.profit }))), 'Top');
    XLSX.writeFile(wb, `hisobot-${r.range.from}_${r.range.to}.xlsx`);
  };

  return (
    <>
      <PageHeader title="Hisobotlar" subtitle="Tushum va foyda alohida; xarid xarajati zarar emas">
        <Select value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })} className="w-40"><option value="day">Bugun</option><option value="week">Hafta (7 kun)</option><option value="month">Shu oy</option><option value="year">Shu yil</option><option value="custom">Oraliq…</option></Select>
        {f.period === 'custom' && <><Input type="date" className="w-40" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><Input type="date" className="w-40" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></>}
        <Button variant="ghost" onClick={csv} disabled={!ready}>CSV</Button>
        <Button variant="ghost" onClick={() => st.data && excel(st.data)} disabled={!st.data}>Excel</Button>
      </PageHeader>
      {!ready ? <Empty>Sana oralig‘ini tanlang</Empty> : <Async state={st}>{(r) => {
        if (!r) return null;
        const s = r.summary;
        return (
          <div className="space-y-5">
            <div className="text-sm text-slate-500">Davr: {dateFmt(r.range.from)} — {dateFmt(r.range.to)}</div>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Tushum" value={som(s.revenue)} sub={`${s.sales_count} ta sotuv`} />
              <Stat label="Tannarx (COGS)" value={som(s.cogs)} />
              <Stat label="Yalpi foyda" value={som(s.gross_profit)} sub={`Rentabellik ${s.margin_pct}%`} tone="green" />
              <Stat label="Sof foyda" value={som(s.net_profit)} sub="zararlar chegirilgan" tone={s.net_profit < 0 ? 'red' : 'green'} />
              <Stat label="Xarid (sotib olindi)" value={som(s.purchases_amount)} sub={`${qtyFmt(s.purchased_qty)} birlik · zarar emas`} />
              <Stat label="Zararlar" value={som(s.losses)} sub="buzilgan / muddati o‘tgan / chiqarilgan" tone={s.losses ? 'red' : undefined} />
              <Stat label="Kassaga tushgan pul" value={som(s.cash_received)} />
              <Stat label="Ombor qiymati" value={som(r.stock.value)} sub={`sotish narxida ${som(r.stock.retail_value)}`} />
            </div>
            <Card title="Dinamika">
              <div className="h-72"><ResponsiveContainer><BarChart data={r.series}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} /><Tooltip formatter={(v) => som(v)} /><Legend /><Bar dataKey="revenue" name="Tushum" fill="#6366f1" radius={[4, 4, 0, 0]} /><Bar dataKey="gross_profit" name="Yalpi foyda" fill="#10b981" radius={[4, 4, 0, 0]} /><Bar dataKey="purchases" name="Xarid" fill="#f59e0b" radius={[4, 4, 0, 0]} /><Bar dataKey="losses" name="Zarar" fill="#ef4444" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>
            </Card>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card title="Kategoriyalar bo‘yicha tushum">
                {r.categories.length ? <div className="h-64"><ResponsiveContainer><PieChart><Pie data={r.categories} dataKey="value" nameKey="name" outerRadius={90} label={(e) => e.name}>{r.categories.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(v) => som(v)} /></PieChart></ResponsiveContainer></div> : <Empty />}
              </Card>
              <Card title="Zararlar sabablari" pad={false}>
                <Table head={['Sabab', 'Soni', { label: 'Zarar', right: true }]}>{r.losses.by_reason.map((x) => <tr key={x.reason}><td className="td">{x.reason}</td><td className="td">{qtyFmt(x.qty)}</td><td className="td text-right">{som(x.value)}</td></tr>)}</Table>
                {!r.losses.by_reason.length && <Empty>Zarar yo‘q</Empty>}
              </Card>
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <Card title="Eng ko‘p sotilgan" pad={false}>
                <Table head={['Mahsulot', 'Sotildi', 'Tushum', 'Foyda']}>{r.top_products.map((p) => <tr key={p.id}><td className="td">{p.name}</td><td className="td">{qtyFmt(p.qty, p.unit)}</td><td className="td">{fmt(p.revenue)}</td><td className="td text-emerald-600">{fmt(p.profit)}</td></tr>)}</Table>
                {!r.top_products.length && <Empty />}
              </Card>
              <Card title="Eng kam sotilgan (qoldig‘i bor)" pad={false}>
                <Table head={['Mahsulot', 'Sotildi', 'Qoldiq']}>{r.bottom_products.map((p) => <tr key={p.id}><td className="td">{p.name}</td><td className="td">{qtyFmt(p.qty, p.unit)}</td><td className="td">{qtyFmt(p.stock, p.unit)}</td></tr>)}</Table>
                {!r.bottom_products.length && <Empty />}
              </Card>
            </div>
            <Card title={`Meva va sabzavot hisoboti — tushum ${som(r.fruitveg.totals.revenue)}, zarar ${som(r.fruitveg.totals.loss)}`} pad={false}>
              <Table head={['Mahsulot', 'Sotildi', 'Tushum', 'Foyda', 'Zarar', 'Qoldiq']}>{r.fruitveg.rows.map((p) => <tr key={p.id}><td className="td">{p.name}</td><td className="td">{qtyFmt(p.qty, p.unit)}</td><td className="td">{fmt(p.revenue)}</td><td className="td text-emerald-600">{fmt(p.profit)}</td><td className="td text-rose-600">{fmt(p.loss)}</td><td className="td">{qtyFmt(p.stock, p.unit)}</td></tr>)}</Table>
              {!r.fruitveg.rows.length && <Empty />}
            </Card>
            {r.debts.count > 0 && <Card title={`Nasiya qarzlar: ${som(r.debts.total)}`} pad={false}>
              <Table head={['Mijoz', 'Chek', 'Qarz', 'Muddat']}>{r.debts.rows.map((d) => <tr key={d.code}><td className="td">{d.customer_name}</td><td className="td">{d.code}</td><td className="td">{som(d.remaining)}</td><td className="td">{dateFmt(d.due_date)}{d.overdue ? ' ⚠' : ''}</td></tr>)}</Table>
            </Card>}
          </div>
        );
      }}</Async>}
    </>
  );
}
