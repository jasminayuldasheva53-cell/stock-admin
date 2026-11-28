import { useState } from 'react';
import toast from 'react-hot-toast';
import { del, get, post, put } from '@/api';
import { useAuth, useMeta } from '@/auth';
import { useAction, useApi } from '@/hooks';
import { Async, Button, Card, Empty, Field, Input, Modal, PageHeader, Table, Textarea, dateFmt, som } from '@/ui';

export default function Suppliers() {
  const { can } = useAuth();
  const meta = useMeta();
  const st = useApi(() => get('/suppliers'));
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const save = async () => {
    if (!edit.name?.trim()) return toast.error('Nomini kiriting');
    await run(() => (edit.id ? put(`/suppliers/${edit.id}`, edit) : post('/suppliers', edit)), 'Saqlandi');
    setEdit(null); st.reload(); meta.reload();
  };
  const remove = async (s) => {
    if (!window.confirm(`"${s.name}" o‘chirilsinmi?`)) return;
    try { await del(`/suppliers/${s.id}`); toast.success('O‘chirildi'); st.reload(); meta.reload(); } catch (e) { toast.error(e.message); }
  };
  const w = can('meta.write');
  return (
    <>
      <PageHeader title="Yetkazib beruvchilar" subtitle="Tovar olib keluvchilar va xarid tarixi">{w && <Button onClick={() => setEdit({ name: '', contact: '', phone: '', address: '', note: '' })}>+ Yetkazib beruvchi</Button>}</PageHeader>
      <Card pad={false}>
        <Async state={st}>{(rows) => (<>
          <Table head={['Nomi', 'Aloqa', 'Mahsulotlar', 'Xarid (jami)', 'Oxirgi kirim', '']}>
            {rows.map((s) => (
              <tr key={s.id}><td className="td font-semibold">{s.name}</td><td className="td text-sm">{s.contact}<div className="text-xs text-slate-500">{s.phone}</div></td><td className="td">{s.products_count}</td><td className="td">{som(s.purchased_total)}</td><td className="td">{dateFmt(s.last_receipt)}</td>
                <td className="td text-right">{w && <><Button variant="ghost" onClick={() => setEdit(s)}>✎</Button> <Button variant="ghost" onClick={() => remove(s)}>🗑</Button></>}</td></tr>
            ))}
          </Table>
          {!rows.length && <Empty />}
        </>)}</Async>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Tahrirlash' : 'Yangi yetkazib beruvchi'} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Bekor qilish</Button><Button onClick={save} loading={busy}>Saqlash</Button></>}>
        {edit && <div className="space-y-3">
          <Field label="Kompaniya nomi *"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Aloqa shaxsi"><Input value={edit.contact} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} /></Field>
          <Field label="Telefon"><Input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
          <Field label="Manzil"><Input value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
          <Field label="Izoh"><Textarea value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
        </div>}
      </Modal>
    </>
  );
}
