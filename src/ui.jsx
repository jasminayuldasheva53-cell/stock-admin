import { forwardRef, useEffect } from 'react';
import clsx from 'clsx';
import { ean13Modules } from '@/utils/barcode';

export const cn = clsx;
export const fmt = (n) => new Intl.NumberFormat('uz-UZ').format(Math.round(Number(n) || 0)).replace(/,/g, ' ');
export const som = (n) => `${fmt(n)} so‘m`;
export const qtyFmt = (n, unit = '') => `${new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 3 }).format(Number(n) || 0).replace(/,/g, ' ')}${unit ? ` ${unit}` : ''}`;
export const dateFmt = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('.') : '—');
export const dateTimeFmt = (d) => {
  if (!d) return '—';
  const t = new Date(d);
  return `${dateFmt(new Date(t.getTime() + 5 * 3600000).toISOString())} ${new Date(t.getTime() + 5 * 3600000).toISOString().slice(11, 16)}`;
};

export function Spinner({ className }) {
  return <span className={cn('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />;
}

const VARIANT = { primary: 'btn-primary', ghost: 'btn-ghost', danger: 'btn-danger' };
export function Button({ variant = 'primary', loading, className, children, ...p }) {
  return (
    <button type="button" {...p} disabled={p.disabled || loading} className={cn('btn', VARIANT[variant], className)}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Field({ label, error, hint, children, className }) {
  return (
    <label className={cn('block text-sm', className)}>
      {label && <span className="mb-1 block font-medium text-slate-600 dark:text-slate-300">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-rose-500">{error}</span>}
    </label>
  );
}
export const Input = forwardRef(({ error, className, ...p }, ref) => <input ref={ref} {...p} className={cn('field', error && 'field-err', className)} />);
export const Select = ({ error, className, children, ...p }) => <select {...p} className={cn('field', error && 'field-err', className)}>{children}</select>;
export const Textarea = ({ className, ...p }) => <textarea rows={3} {...p} className={cn('field', className)} />;

const TONES = {
  slate: 'bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200',
  green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  red: 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
  indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
};
export const Badge = ({ tone = 'slate', children, className }) => (
  <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold', TONES[tone] || TONES.slate, className)}>{children}</span>
);

export const Card = ({ title, action, children, className, pad = true }) => (
  <section className={cn('card', pad && 'p-4 sm:p-5', className)}>
    {(title || action) && (
      <div className="mb-3 flex items-center justify-between gap-2">
        {title && <h3 className="font-display text-base font-bold">{title}</h3>}
        {action}
      </div>
    )}
    {children}
  </section>
);

export function Stat({ label, value, sub, tone }) {
  const color = { green: 'text-emerald-600 dark:text-emerald-400', red: 'text-rose-600 dark:text-rose-400', amber: 'text-amber-600' }[tone] || '';
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={cn('mt-1 font-display text-xl font-extrabold sm:text-2xl', color)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

export const PageHeader = ({ title, subtitle, children }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="font-display text-2xl font-extrabold">{title}</h1>
      {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>
);

export const Empty = ({ children = 'Ma’lumot topilmadi' }) => <div className="py-10 text-center text-sm text-slate-500">{children}</div>;
export const ErrorBox = ({ message, onRetry }) => (
  <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300">
    {message} {onRetry && <button className="ml-2 font-semibold underline" onClick={onRetry}>Qayta urinish</button>}
  </div>
);
export const Loading = ({ rows = 4 }) => (
  <div className="space-y-3">{Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton h-12" />)}</div>
);

/** Yuklanish/xato/bo'sh holatni bir joyda boshqarish */
export function Async({ state, children, skeleton }) {
  if (state.loading && !state.data) return skeleton || <Loading />;
  if (state.error) return <ErrorBox message={state.error} onRetry={state.reload} />;
  return children(state.data);
}

export function Modal({ open, onClose, title, children, wide, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cn('card flex max-h-[94vh] w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-2xl', wide ? 'max-w-4xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-white/10">
          <h3 className="font-display text-lg font-bold">{title}</h3>
          <button className="rounded-lg px-2 py-1 text-xl leading-none text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10" onClick={onClose} aria-label="Yopish">×</button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-white/10">{footer}</div>}
      </div>
    </div>
  );
}

export function Table({ head, children, empty }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px]">
        <thead className="border-b border-slate-200 dark:border-white/10"><tr>{head.map((h, i) => <th key={i} className={cn('th', h?.right && 'text-right')}>{h?.label ?? h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100 dark:divide-white/5">{children}</tbody>
      </table>
      {empty}
    </div>
  );
}

/** Haqiqiy EAN-13 chiziqlari (SVG) */
export function Barcode({ code, height = 54 }) {
  const bits = ean13Modules(code || '');
  if (!bits) return <div className="text-xs text-slate-500">{code || 'Shtrix-kod yo‘q'}</div>;
  const w = 95 + 20;
  return (
    <svg viewBox={`0 0 ${w} ${height + 14}`} className="h-auto w-44 bg-white" role="img" aria-label={`Shtrix-kod ${code}`}>
      {[...bits].map((b, i) => (b === '1' ? <rect key={i} x={10 + i} y="2" width="1" height={height} fill="#000" /> : null))}
      <text x={w / 2} y={height + 11} textAnchor="middle" fontSize="9" fontFamily="monospace" fill="#000">{code}</text>
    </svg>
  );
}

export const ProductThumb = ({ p, size = 40 }) => (
  p?.image
    ? <img src={p.image} alt="" style={{ width: size, height: size }} className="rounded-xl object-cover" />
    : <div style={{ width: size, height: size }} className="flex items-center justify-center rounded-xl bg-brand-100 text-sm font-bold text-brand-700 dark:bg-brand-500/20 dark:text-brand-200">{(p?.name || p?.product_name || '?').slice(0, 1).toUpperCase()}</div>
);

export function downloadFile(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
export const stockBadge = (s) => (s === 'tugagan' ? <Badge tone="red">Tugagan</Badge> : s === 'kam' ? <Badge tone="amber">Kam qoldi</Badge> : <Badge tone="green">Yetarli</Badge>);
export const expiryBadge = (p) => {
  const s = p.expiry_state;
  if (s === 'otgan') return <Badge tone="red">Muddati o‘tgan</Badge>;
  if (s === 'yaqin') return <Badge tone="amber">{p.days_left} kun qoldi</Badge>;
  if (s === 'yaxshi') return <Badge tone="green">{p.days_left} kun</Badge>;
  if (s === 'belgilanmagan') return <Badge tone="slate">Muddat yo‘q</Badge>;
  return <span className="text-slate-400">—</span>;
};
