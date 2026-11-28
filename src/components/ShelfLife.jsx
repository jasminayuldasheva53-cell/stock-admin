import { useState } from 'react';
import { post } from '@/api';
import { Badge, Button, dateFmt } from '@/ui';

/**
 * AI saqlash muddati taxmini. Hech qachon avtomatik qo'llanmaydi:
 * foydalanuvchi "Qabul qilish" ni bosganda sana `ai_tasdiqlangan` manbasi bilan to'ldiriladi.
 */
export default function ShelfLife({ name, kind, receivedDate, producedAt, manufacturerExpiry, onAccept }) {
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = async () => {
    setBusy(true); setErr('');
    try {
      setR(await post('/ai/shelf-life', { name, category_kind: kind, received_date: receivedDate || undefined, produced_at: producedAt || undefined, manufacturer_expiry: manufacturerExpiry || undefined }));
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border border-dashed border-violet-300 bg-violet-50/60 p-3 text-sm dark:border-violet-400/30 dark:bg-violet-500/10">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={run} loading={busy} disabled={!name}>✦ AI: saqlash muddatini taxmin qilish</Button>
        <span className="text-xs text-slate-500">Bu taxmin — ishlab chiqaruvchi muddati emas. Faqat siz tasdiqlasangiz qo‘llanadi.</span>
      </div>
      {err && <div className="mt-2 text-rose-600">{err}</div>}
      {r && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <b>{r.label || 'Noma’lum mahsulot'}</b>
            <Badge tone={r.confidence === 'o‘rta' ? 'amber' : 'slate'}>Ishonch: {r.confidence}</Badge>
            {r.mode === 'kafolat' && <Badge tone="violet">Muddat emas — kafolat/saqlash</Badge>}
          </div>
          {r.options?.length > 0 && (
            <ul className="space-y-1">
              {r.options.map((o) => (
                <li key={o.storage} className={o.storage === r.selected_storage ? 'font-semibold' : ''}>
                  {o.label}: {o.days_min}–{o.days_max} kun (odatda {o.days_typical}) → {dateFmt(o.expiry_min)} … {dateFmt(o.expiry_max)}
                </li>
              ))}
            </ul>
          )}
          {r.manufacturer?.comparison && <div className="text-xs">Ishlab chiqaruvchi muddati: {r.manufacturer.comparison.text}</div>}
          {r.notes?.map((n, i) => <div key={i} className="text-xs text-slate-600 dark:text-slate-300">• {n}</div>)}
          {r.suggested_expiry && onAccept && (
            <Button onClick={() => { onAccept(r.suggested_expiry); setR(null); }}>
              AI taxminini qabul qilish ({dateFmt(r.suggested_expiry)})
            </Button>
          )}
          <div className="text-[11px] text-slate-500">{r.disclaimer}</div>
        </div>
      )}
    </div>
  );
}
