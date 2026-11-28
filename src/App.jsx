import { useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, MetaProvider } from './auth';
import { Button, Field, Input, cn } from './ui';
import LottieAnimation from './components/LottieAnimation';
import Dashboard from './pages/Dashboard';
import Products from './pages/Products';
import Categories from './pages/Categories';
import Receipts from './pages/Receipts';
import Sales from './pages/Sales';
import Stock from './pages/Stock';
import Expiry from './pages/Expiry';
import Promotions from './pages/Promotions';
import Suppliers from './pages/Suppliers';
import Reports from './pages/Reports';
import Chat from './pages/Chat';
import Settings from './pages/Settings';
import Profile from './pages/Profile';

const NAV = [
  ['/', 'Dashboard', '▦', 'dashboard.read'],
  ['/products', 'Mahsulotlar', '▣', 'products.read'],
  ['/categories', 'Kategoriyalar', '◫', 'products.write'],
  ['/receipts', 'Kirim nakladnoylari', '⇩', 'receipts.read'],
  ['/sales', 'Sotuvlar', '₷', 'sales.read'],
  ['/stock', 'Ombor qoldig‘i', '▤', 'stock.read'],
  ['/expiry', 'Yaroqlilik muddati', '◔', 'expiry.read'],
  ['/promotions', 'Sale tavsiyalari', '％', 'promotions.read'],
  ['/suppliers', 'Yetkazib beruvchilar', '⚑', 'receipts.read'],
  ['/reports', 'Hisobotlar', '▥', 'reports.read'],
  ['/chat', 'AI yordamchi', '✦', 'ai.read'],
  ['/settings', 'Sozlamalar', '⚙', 'settings.write'],
  ['/profile', 'Admin profili', '☺', null],
];

function Login() {
  const { login } = useAuth();
  const [f, setF] = useState({ email: 'admin@sklad.uz', password: '123456' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr(''); setBusy(true);
    try { await login(f.email, f.password); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-screen items-center justify-center bg-mesh-light p-4 dark:bg-mesh-dark">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div>
          <LottieAnimation className="mx-auto h-20 w-28" />
          <div className="font-display text-2xl font-extrabold text-brand-600">Sklad Pro</div>
          <p className="text-sm text-slate-500">Ombor va savdo boshqaruvi</p>
        </div>
        <Field label="Email"><Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="username" /></Field>
        <Field label="Parol"><Input type="password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" /></Field>
        {err && <div className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{err}</div>}
        <Button type="submit" loading={busy} className="w-full">Kirish</Button>
        <p className="text-xs text-slate-500">Demo: admin@sklad.uz, ombor@sklad.uz, sotuvchi@sklad.uz — parol 123456</p>
      </form>
    </div>
  );
}

function Shell() {
  const { user, can, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'));
  const toggle = () => {
    const d = !dark; setDark(d);
    document.documentElement.classList.toggle('dark', d);
    try { localStorage.setItem('sklad-theme', d ? 'dark' : 'light'); } catch { /* */ }
  };
  const items = NAV.filter(([, , , p]) => !p || can(p));
  const home = can('dashboard.read') ? '/' : '/sales';
  const Menu = (
    <nav className="space-y-1 p-3">
      {items.map(([to, label, icon]) => (
        <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}
          className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition', isActive ? 'bg-brand-gradient text-white shadow-glow-lg' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10')}>
          <span className="w-5 text-center">{icon}</span>{label}
        </NavLink>
      ))}
    </nav>
  );
  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block dark:border-white/10 dark:bg-ink-900">
        <div className="px-6 py-5 font-display text-xl font-extrabold text-brand-600">Sklad Pro</div>
        {Menu}
      </aside>
      {open && <div className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden" onClick={() => setOpen(false)}><aside className="h-full w-72 overflow-y-auto bg-white dark:bg-ink-900" onClick={(e) => e.stopPropagation()}><div className="px-6 py-5 font-display text-xl font-extrabold text-brand-600">Sklad Pro</div>{Menu}</aside></div>}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white/80 px-4 py-3 backdrop-blur dark:border-white/10 dark:bg-ink-900/80">
          <button className="rounded-lg border px-2.5 py-1.5 lg:hidden dark:border-white/15" onClick={() => setOpen(true)} aria-label="Menyu">☰</button>
          <div className="flex-1" />
          <button className="rounded-lg px-2 py-1 text-lg" onClick={toggle} title="Tema">{dark ? '☀' : '☾'}</button>
          <div className="hidden text-right text-sm sm:block"><div className="font-semibold">{user.name}</div><div className="text-xs capitalize text-slate-500">{user.role}</div></div>
          <Button variant="ghost" onClick={logout}>Chiqish</Button>
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6" key={loc.pathname}>
          <Routes>
            <Route path="/" element={can('dashboard.read') ? <Dashboard /> : <Navigate to={home} replace />} />
            <Route path="/products" element={<Products />} />
            <Route path="/categories" element={<Categories />} />
            <Route path="/receipts" element={<Receipts />} />
            <Route path="/sales" element={<Sales />} />
            <Route path="/stock" element={<Stock />} />
            <Route path="/expiry" element={<Expiry />} />
            <Route path="/promotions" element={<Promotions />} />
            <Route path="/suppliers" element={<Suppliers />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="*" element={<Navigate to={home} replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return <div className="p-10 text-center text-slate-500">Yuklanmoqda…</div>;
  if (!user) return <Login />;
  return <MetaProvider><Shell /></MetaProvider>;
}
