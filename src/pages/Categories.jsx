import { useState } from 'react';
import toast from 'react-hot-toast';
import { del, get, post, put } from '@/api';
import { useMeta } from '@/auth';
import { useAction, useApi } from '@/hooks';
import { Async, Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Table } from '@/ui';

export default function Categories() {
  const meta = useMeta();
  const st = useApi(() => get('/categories'));
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const save = async () => {
    if (!edit.name?.trim()) return toast.error('Kategoriya nomini kiriting');
    await run(() => (edit.id ? put(`/categories/${edit.id}`, edit) : post('/categories', edit)), 'Saqlandi');
    setEdit(null); st.reload(); meta.reload();
  };
  const remove = async (c) => {
    if (!window.confirm(`"${c.name}" o‘chirilsinmi?`)) return;
    try { await del(`/categories/${c.id}`); toast.success('O‘chirildi'); st.reload(); meta.reload(); } catch (e) { toast.error(e.message); }
  };
  return (
    <>
      <PageHeader title="Kategoriyalar" subtitle="Tur (meva/sabzavot/kiyim…) muddat rejimi va hisobotlarni belgilaydi"><Button onClick={() => setEdit({ name: '', kind: 'boshqa', tone: 'indigo' })}>+ Kategoriya</Button></PageHeader>
      <Card pad={false}>
        <Async state={st}>{(rows) => (<>
          <Table head={['Nomi', 'Turi', 'Mahsulotlar', '']}>
            {rows.map((c) => (
              <tr key={c.id}><td className="td font-semibold">{c.name}</td><td className="td"><Badge tone="indigo">{meta.category_kinds.find((k) => k.value === c.kind)?.label || c.kind}</Badge></td><td className="td">{c.products_count}</td>
                <td className="td text-right"><Button variant="ghost" onClick={() => setEdit(c)}>✎</Button> <Button variant="ghost" onClick={() => remove(c)}>🗑</Button></td></tr>
            ))}
          </Table>
          {!rows.length && <Empty />}
        </>)}</Async>
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Kategoriyani tahrirlash' : 'Yangi kategoriya'} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Bekor qilish</Button><Button onClick={save} loading={busy}>Saqlash</Button></>}>
        {edit && <div className="space-y-4">
          <Field label="Nomi *"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></Field>
          <Field label="Turi"><Select value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>{meta.category_kinds.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</Select></Field>
        </div>}
      </Modal>
    </>
  );
}
