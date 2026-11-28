import { useState } from 'react';
import toast from 'react-hot-toast';
import { newKey, post } from '@/api';
import { useMeta } from '@/auth';
import { useAction } from '@/hooks';
import { Button, Field, Input, Modal, Select, qtyFmt } from '@/ui';

/** Hisobdan chiqarish: muddati o'tgan, buzilgan, singan… (zarar sifatida hisobotga tushadi) */
export default function WriteOff({ target, onClose, onDone }) {
  const meta = useMeta();
  const [f, setF] = useState({ quantity: target.max ?? '', reason: target.reason || meta.write_off_reasons[0], note: '' });
  const [run, busy] = useAction();
  const key = useState(newKey)[0];
  const go = async () => {
    if (!(Number(f.quantity) > 0)) return toast.error('Miqdorni kiriting');
    try {
      await run(() => post('/stock/write-off', { ...(target.batch_id ? { batch_id: target.batch_id } : { product_id: target.product_id }), quantity: Number(f.quantity), reason: f.reason, note: f.note }, { key }), 'Hisobdan chiqarildi');
      onDone();
    } catch { /* toast */ }
  };
  return (
    <Modal open onClose={onClose} title={`Hisobdan chiqarish: ${target.name}`} footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button variant="danger" loading={busy} onClick={go}>Hisobdan chiqarish</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Qoldiq: {qtyFmt(target.max, target.unit)}. Chiqarilgan tovar tannarxi “Zarar” sifatida hisobotda ko‘rinadi.</p>
        <Field label={`Miqdor (${target.unit || ''})`}><Input type="number" min="0" step="any" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} /></Field>
        <Field label="Sabab"><Select value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{meta.write_off_reasons.map((r) => <option key={r}>{r}</option>)}</Select></Field>
        <Field label="Izoh"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
