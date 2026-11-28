import { useState } from 'react';
import toast from 'react-hot-toast';
import { del, get, post, put } from '@/api';
import { useAuth } from '@/auth';
import { useAction, useApi } from '@/hooks';
import { Async, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Table } from '@/ui';

function UserForm({ u, onClose, onSaved }) {
  const [f, setF] = useState(u || { name: '', email: '', role: 'sotuvchi', status: 'faol', password: '' });
  const [run, busy] = useAction();
  const go = async () => { try { await run(() => (u ? put(`/users/${u.id}`, f) : post('/users', f)), 'Saqlandi'); onSaved(); } catch { /* */ } };
  return (
    <Modal open onClose={onClose} title={u ? 'Foydalanuvchini tahrirlash' : 'Yangi foydalanuvchi'} footer={<><Button variant="ghost" onClick={onClose}>Bekor qilish</Button><Button loading={busy} onClick={go}>Saqlash</Button></>}>
      <div className="space-y-3">
        <Field label="Ism-familiya"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Rol"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="admin">Administrator</option><option value="omborchi">Omborchi</option><option value="sotuvchi">Sotuvchi</option></Select></Field>
          <Field label="Holat"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="faol">Faol</option><option value="nofaol">Nofaol</option></Select></Field>
        </div>
        <Field label={u ? 'Yangi parol (o‘zgartirmaslik uchun bo‘sh qoldiring)' : 'Parol (kamida 6 belgi)'}><Input type="password" value={f.password || ''} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
      </div>
    </Modal>
  );
}

export default function Settings() {
  const { user } = useAuth();
  const set = useApi(() => get('/settings'));
  const users = useApi(() => get('/users'));
  const demo = useApi(() => get('/demo'));
  const [form, setForm] = useState(null);
  const [edit, setEdit] = useState(null);
  const [run, busy] = useAction();
  const cur = form || set.data;

  const save = async () => { try { await run(() => put('/settings', form), 'Sozlamalar saqlandi'); setForm(null); set.reload(); } catch { /* */ } };
  const purge = async () => {
    if (!window.confirm('Barcha DEMO ma’lumotlar (demo mahsulot, sotuv, nakladnoy, foydalanuvchilar) butunlay o‘chiriladi. Davom etasizmi?')) return;
    try { const r = await run(() => del('/demo'), 'Demo ma’lumotlar o‘chirildi'); demo.reload(); users.reload(); window.location.reload(); return r; } catch { /* */ }
  };
  const removeUser = async (u) => {
    if (!window.confirm(`${u.name} o‘chirilsinmi?`)) return;
    try { const r = await del(`/users/${u.id}`); toast.success(r.deactivated ? 'Tarixi bor — nofaol qilindi' : 'O‘chirildi'); users.reload(); } catch (e) { toast.error(e.message); }
  };

  return (
    <>
      <PageHeader title="Sozlamalar" />
      <div className="space-y-5">
        <Card title="Do‘kon ma’lumotlari">
          <Async state={set}>{() => (
            <div className="grid gap-3 sm:grid-cols-2">
              {[['store_name', 'Do‘kon nomi'], ['store_phone', 'Telefon'], ['store_address', 'Manzil'], ['store_inn', 'STIR (INN)'], ['receipt_footer', 'Chek pastki yozuvi']].map(([k, l]) => <Field key={k} label={l}><Input value={cur[k] || ''} onChange={(e) => setForm({ ...cur, [k]: e.target.value })} /></Field>)}
              <div className="sm:col-span-2"><Button loading={busy} disabled={!form} onClick={save}>Saqlash</Button></div>
            </div>
          )}</Async>
        </Card>
        <Card title="Foydalanuvchilar va rollar" action={<Button onClick={() => setEdit({})}>+ Foydalanuvchi</Button>} pad={false}>
          <Async state={users}>{(rows) => (
            <Table head={['Ism', 'Email', 'Rol', 'Holat', '']}>
              {rows.map((u) => <tr key={u.id}><td className="td font-semibold">{u.name}{u.is_demo ? <Badge className="ml-2" tone="violet">demo</Badge> : null}</td><td className="td">{u.email}</td><td className="td"><Badge tone="indigo">{u.role}</Badge></td><td className="td"><Badge tone={u.status === 'faol' ? 'green' : 'slate'}>{u.status}</Badge></td><td className="td text-right"><Button variant="ghost" onClick={() => setEdit(u)}>✎</Button> {u.id !== user.id && <Button variant="ghost" onClick={() => removeUser(u)}>🗑</Button>}</td></tr>)}
            </Table>
          )}</Async>
        </Card>
        <Card title="Demo ma’lumotlar">
          <Async state={demo}>{(d) => (
            <div className="space-y-3 text-sm">
              {d.has_demo ? <>
                <p>Tizimda demo ma’lumotlar bor: {Object.entries(d.counts).filter(([, n]) => n).map(([k, n]) => `${d.labels[k]}: ${n}`).join(', ')}. Ular haqiqiy ma’lumotdan ajratilgan va bir bosishda o‘chiriladi.</p>
                {user.is_demo ? <p className="text-amber-600">Demo akkaunt bilan o‘chirib bo‘lmaydi. Avval haqiqiy administrator yarating (yuqorida “+ Foydalanuvchi”), shu akkaunt bilan kiring.</p> : null}
                <Button variant="danger" loading={busy} disabled={user.is_demo || !d.real.admins} onClick={purge}>Demo ma’lumotlarni o‘chirish</Button>
              </> : <p>Demo ma’lumot yo‘q — faqat haqiqiy ma’lumotlar.</p>}
            </div>
          )}</Async>
        </Card>
      </div>
      {edit && <UserForm u={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); users.reload(); }} />}
    </>
  );
}
