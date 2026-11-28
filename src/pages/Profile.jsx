import { useState } from 'react';
import { post, put } from '@/api';
import { useAuth } from '@/auth';
import { useAction } from '@/hooks';
import { Badge, Button, Card, Field, Input, PageHeader } from '@/ui';

export default function Profile() {
  const { user, setUser } = useAuth();
  const [f, setF] = useState({ name: user.name, phone: user.phone || '' });
  const [pw, setPw] = useState({ current: '', next: '' });
  const [run, busy] = useAction();
  return (
    <>
      <PageHeader title="Admin profili" subtitle={user.email}><Badge tone="indigo">{user.role}</Badge></PageHeader>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Shaxsiy ma’lumotlar"><div className="space-y-3">
          <Field label="Ism-familiya"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Telefon"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Button loading={busy} onClick={async () => { try { const r = await run(() => put('/auth/profile', f), 'Saqlandi'); setUser(r.user); } catch { /* */ } }}>Saqlash</Button>
        </div></Card>
        <Card title="Parolni almashtirish"><div className="space-y-3">
          <Field label="Joriy parol"><Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" /></Field>
          <Field label="Yangi parol (kamida 6 belgi)"><Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" /></Field>
          <Button loading={busy} onClick={async () => { try { await run(() => post('/auth/password', pw), 'Parol almashtirildi'); setPw({ current: '', next: '' }); } catch { /* */ } }}>Almashtirish</Button>
        </div></Card>
      </div>
    </>
  );
}
