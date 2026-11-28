import { useEffect, useRef, useState } from 'react';
import { post } from '@/api';
import { useMeta } from '@/auth';
import { Button, Input, PageHeader, Table, Card, cn } from '@/ui';

export default function Chat() {
  const meta = useMeta();
  const [msgs, setMsgs] = useState([{ who: 'bot', answer: 'Salom! Men do‘kon bazasidagi haqiqiy ma’lumotlar asosida javob beraman. Raqamlarni o‘ylab topmayman.', suggestions: meta.chat_help }]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  const ask = async (q) => {
    const m = (q ?? text).trim();
    if (!m || busy) return;
    setText(''); setBusy(true);
    setMsgs((x) => [...x, { who: 'me', answer: m }]);
    try { const r = await post('/ai/chat', { message: m }); setMsgs((x) => [...x, { who: 'bot', ...r }]); }
    catch (e) { setMsgs((x) => [...x, { who: 'bot', answer: `Xatolik: ${e.message}` }]); }
    finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader title="AI yordamchi" subtitle="Savollarga bazadagi haqiqiy ma’lumotlar asosida javob beradi (qoidalarga asoslangan, LLM emas)" />
      <Card className="flex h-[70vh] flex-col" pad={false}>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {msgs.map((m, i) => (
            <div key={i} className={cn('flex', m.who === 'me' ? 'justify-end' : 'justify-start')}>
              <div className={cn('max-w-[90%] rounded-2xl px-4 py-3 text-sm sm:max-w-[75%]', m.who === 'me' ? 'bg-brand-gradient text-white' : 'bg-slate-100 dark:bg-white/10')}>
                <div className="whitespace-pre-line">{m.answer}</div>
                {m.table && <div className="mt-2 rounded-xl bg-white dark:bg-ink-900"><Table head={m.table.columns}>{m.table.rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j} className="td">{c}</td>)}</tr>)}</Table></div>}
                {m.source && <div className="mt-2 text-[11px] opacity-60">Manba: {m.source.join(', ')}</div>}
                {m.suggestions && <div className="mt-3 flex flex-wrap gap-2">{m.suggestions.map((s) => <button key={s} onClick={() => ask(s)} className="rounded-full border border-brand-300 bg-white px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 dark:bg-ink-900 dark:text-brand-200">{s}</button>)}</div>}
              </div>
            </div>
          ))}
          {busy && <div className="text-sm text-slate-500">Bazadan hisoblanmoqda…</div>}
          <div ref={end} />
        </div>
        <form className="flex gap-2 border-t border-slate-200 p-3 dark:border-white/10" onSubmit={(e) => { e.preventDefault(); ask(); }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Savolingizni yozing…" />
          <Button type="submit" loading={busy}>Yuborish</Button>
        </form>
      </Card>
    </>
  );
}
