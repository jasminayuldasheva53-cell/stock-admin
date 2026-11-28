import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { get } from '@/api';
import { useApi } from '@/hooks';
import { Async, Badge, Card, PageHeader, Stat, Table, fmt, qtyFmt, som, dateFmt } from '@/ui';

export default function Dashboard() {
  const st = useApi(() => get('/dashboard'));
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Bugungi holat va e’tibor talab qiladigan ishlar" />
      <Async state={st}>
        {(d) => {
          const t = d.stats.today; const m = d.stats.month;
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Bugungi tushum" value={som(t.revenue)} sub={`${t.sales_count} ta sotuv`} />
                <Stat label="Bugungi yalpi foyda" value={som(t.gross_profit)} tone="green" />
                <Stat label="Oylik tushum" value={som(m.revenue)} sub={`Foyda: ${som(m.gross_profit)}`} />
                <Stat label="Ombor qiymati" value={som(d.stats.stock_value)} sub={`${d.stats.products_count} ta mahsulot`} />
              </div>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Muddati o‘tgan" value={`${d.expiry.expired.batches} partiya`} sub={som(d.expiry.expired.value)} tone={d.expiry.expired.batches ? 'red' : undefined} />
                <Stat label="7 kunda tugaydi" value={d.expiry.windows.find((w) => w.days === 7)?.batches ?? 0} sub="partiya" tone="amber" />
                <Stat label="Kam / tugagan" value={`${d.stats.low_stock_count} / ${d.stats.out_of_stock_count}`} sub="mahsulot" />
                <Stat label="Sale tavsiyalari" value={d.suggestions_total} sub={`Kutilmoqda: ${d.promotions.pending}`} />
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Tushum va foyda (14 kun)">
                  <div className="h-64">
                    <ResponsiveContainer><LineChart data={d.series}><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis dataKey="label" fontSize={11} /><YAxis fontSize={11} tickFormatter={(v) => `${Math.round(v / 1000)}k`} /><Tooltip formatter={(v) => som(v)} /><Line type="monotone" dataKey="revenue" name="Tushum" stroke="#6366f1" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="gross_profit" name="Yalpi foyda" stroke="#10b981" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer>
                  </div>
                </Card>
                <Card title="Eng ko‘p sotilgan">
                  <div className="h-64">
                    <ResponsiveContainer><BarChart data={d.top_products} layout="vertical"><CartesianGrid strokeDasharray="3 3" opacity={0.2} /><XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={120} fontSize={11} /><Tooltip formatter={(v) => som(v)} /><Bar dataKey="revenue" name="Tushum" fill="#8b5cf6" radius={[0, 6, 6, 0]} /></BarChart></ResponsiveContainer>
                  </div>
                </Card>
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <Card title="Tez sotish kerak (muddati yaqin)" action={<Link className="text-sm text-brand-600" to="/expiry">Hammasi</Link>} pad={false}>
                  <Table head={['Mahsulot', 'Qoldiq', 'Muddat']}>
                    {d.expiry.urgent.map((b) => (
                      <tr key={b.id}><td className="td">{b.product_name}</td><td className="td">{qtyFmt(b.qty_remaining, b.unit)}</td><td className="td"><Badge tone={b.days_left <= 3 ? 'red' : 'amber'}>{b.days_left} kun · {dateFmt(b.expiry_date)}</Badge></td></tr>
                    ))}
                  </Table>
                  {!d.expiry.urgent.length && <div className="p-4 text-sm text-slate-500">Hozircha shoshilinch partiya yo‘q.</div>}
                </Card>
                <Card title="Kam qolgan mahsulotlar" action={<Link className="text-sm text-brand-600" to="/stock">Ombor</Link>} pad={false}>
                  <Table head={['Mahsulot', 'Qoldiq', 'Minimum']}>
                    {d.low_stock.map((p) => (
                      <tr key={p.id}><td className="td">{p.name}</td><td className="td"><Badge tone={p.stock <= 0 ? 'red' : 'amber'}>{qtyFmt(p.stock, p.unit)}</Badge></td><td className="td">{qtyFmt(p.min_stock, p.unit)}</td></tr>
                    ))}
                  </Table>
                  {!d.low_stock.length && <div className="p-4 text-sm text-slate-500">Hammasi yetarli.</div>}
                </Card>
              </div>
              {d.suggestions.length > 0 && (
                <Card title="AI sale tavsiyalari (tasdiqlashingiz kerak)" action={<Link className="text-sm text-brand-600" to="/promotions">Hammasi</Link>}>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {d.suggestions.map((s, i) => (
                      <div key={i} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-white/10">
                        <div className="font-semibold">{s.product_name}</div>
                        <div className="text-slate-500">−{s.discount_pct}% → {som(s.new_price)} (hozir {fmt(s.current_price)})</div>
                        {s.below_cost && <Badge tone="red">Tannarxdan past!</Badge>}
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          );
        }}
      </Async>
    </>
  );
}
