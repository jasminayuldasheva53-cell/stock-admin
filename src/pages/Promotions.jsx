import { useState } from 'react';
import toast from 'react-hot-toast';
import { api, get, newKey, post } from '@/api';
import { useAuth } from '@/auth';
import { useApi } from '@/hooks';
import { Async, Badge, Button, Card, Empty, PageHeader, Table, dateFmt, fmt, qtyFmt, som } from '@/ui';

const REASON = { muddat_yaqin: 'Muddati yaqin', sekin_sotiladi: 'Sekin sotiladi' };
const PST = { taklif: ['amber', 'Kutilmoqda'], tasdiqlangan: ['green', 'Faol'], rad_etilgan: ['slate', 'Rad etilgan'], tugagan: ['slate', 'Tugagan'] };

export default function Promotions() {
  const { can } = useAuth();
  const sug = useApi(() => get('/ai/suggestions'));
  const list = useApi(() => get('/promotions'));
  const [busy, setBusy] = useState(null);
  const reload = () => { sug.reload(); list.reload(); };

  const create = async (s) => {
    setBusy(`s${s.product_id}`);
    try {
      await post('/promotions', { product_id: s.product_id, batch_id: s.batch_id, discount_pct: s.discount_pct, days: Math.max(1, Math.ceil(s.need_days || 7)), est_profit: s.est_total_profit, reason: REASON[s.reason] });
      toast.success('Taklif yaratildi — tasdiqlash kutilmoqda'); reload();
    } catch (e) { toast.error(e.message); } finally { setBusy(null); }
  };
  const approve = async (p) => {
    setBusy(`p${p.id}`);
    try {
      try { await post(`/promotions/${p.id}/approve`, {}, { key: newKey() }); }
      catch (e) {
        if (e.field === 'confirm_below_cost' && window.confirm(`${e.message}`)) await post(`/promotions/${p.id}/approve`, { confirm_below_cost: true }, { key: newKey() });
        else throw e;
      }
      toast.success('Tasdiqlandi — sotish narxi yangilandi'); reload();
    } catch (e) { if (e.field !== 'confirm_below_cost') toast.error(e.message); } finally { setBusy(null); }
  };
  const simple = async (p, act, msg) => { try { await post(`/promotions/${p.id}/${act}`); toast.success(msg); reload(); } catch (e) { toast.error(e.message); } };

  return (
    <>
      <PageHeader title="Sale tavsiyalari" subtitle="Tavsiyalar avtomatik qo‘llanmaydi — faqat administrator tasdiqlagandan keyin narx o‘zgaradi" />
      <div className="space-y-5">
        <Card title="AI tavsiyalari">
          <p className="mb-3 text-xs text-slate-500">Hisob qoidasi (LLM emas): chegirma talabni ~2× ta’sirda oshiradi deb faraz qilinadi; sotuv tezligi oxirgi sotuvlardan olinadi. Natija taxminiy.</p>
          <Async state={sug}>{(rows) => (rows.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {rows.map((s) => (
                <div key={`${s.product_id}-${s.batch_id}`} className="rounded-xl border border-slate-200 p-4 dark:border-white/10">
                  <div className="flex items-start justify-between gap-2"><div><div className="font-semibold">{s.product_name}</div><div className="text-xs text-slate-500">{s.sku} · qoldiq {qtyFmt(s.qty, s.unit)}{s.expiry_date ? ` · muddat ${dateFmt(s.expiry_date)} (${s.days_left} kun)` : ''}</div></div><Badge tone={s.reason === 'muddat_yaqin' ? 'amber' : 'indigo'}>{REASON[s.reason]}</Badge></div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>Chegirma: <b>−{s.discount_pct}%</b></div><div>Yangi narx: <b>{som(s.new_price)}</b></div>
                    <div className="text-slate-500">Hozir: {som(s.current_price)}</div><div className="text-slate-500">Tannarx: {som(s.cost_price)}</div>
                    <div>Sotilish: <b>~{Math.round(s.est_days_to_sell)} kun</b></div><div>Kutilgan foyda: <b className={s.est_total_profit < 0 ? 'text-rose-600' : 'text-emerald-600'}>{som(s.est_total_profit)}</b></div>
                  </div>
                  {s.below_cost && <div className="mt-2 rounded-lg bg-rose-50 p-2 text-xs font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">⚠ Yangi narx tannarxdan past — zarar bilan sotiladi</div>}
                  {s.notes.map((n, i) => <div key={i} className="mt-1 text-xs text-slate-500">• {n}</div>)}
                  <div className="mt-3">{s.promotion ? <Badge tone="violet">Taklif mavjud</Badge> : can('promotions.create') && <Button variant="ghost" loading={busy === `s${s.product_id}`} onClick={() => create(s)}>Taklif sifatida saqlash</Button>}</div>
                </div>
              ))}
            </div>
          ) : <Empty>Hozircha chegirma kerak bo‘lgan mahsulot yo‘q.</Empty>)}</Async>
        </Card>
        <Card title="Takliflar va chegirmalar" pad={false}>
          <Async state={list}>{(rows) => (<>
            <Table head={['Mahsulot', 'Narx', 'Chegirma', 'Muddat', 'Holat', '']}>
              {rows.map((p) => (
                <tr key={p.id}><td className="td">{p.product_name}</td><td className="td">{fmt(p.original_price)} → <b>{fmt(p.new_price)}</b>{p.below_cost ? <Badge tone="red" className="ml-1">tannarxdan past</Badge> : null}</td><td className="td">−{p.discount_pct}%</td><td className="td">{p.status === 'tasdiqlangan' ? `${dateFmt(p.ends_at)} gacha` : `${p.days} kun`}</td><td className="td"><Badge tone={PST[p.status]?.[0]}>{PST[p.status]?.[1] || p.status}</Badge></td>
                  <td className="td whitespace-nowrap text-right">
                    {p.status === 'taklif' && can('promotions.approve') && <><Button loading={busy === `p${p.id}`} onClick={() => approve(p)}>Tasdiqlash</Button> <Button variant="ghost" onClick={() => simple(p, 'reject', 'Rad etildi')}>Rad etish</Button></>}
                    {p.status === 'tasdiqlangan' && can('promotions.approve') && <Button variant="ghost" onClick={() => simple(p, 'end', 'Chegirma tugatildi — narx qaytdi')}>Tugatish</Button>}
                  </td></tr>
              ))}
            </Table>
            {!rows.length && <Empty>Hali takliflar yo‘q</Empty>}
          </>)}</Async>
        </Card>
      </div>
    </>
  );
}
