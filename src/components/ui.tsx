'use client';

// Small UI primitives shared by all pages. Plain Tailwind, no UI library.

import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import type { InvoiceStatus, ReviewList, Severity } from '@/types';
import { severityTone, statusLabel, statusTone, toneClasses, toneDot, type Tone } from './status';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ---------- Layout ----------

export function Card({ children, className, title, actions, padded = true }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode; padded?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? 'p-5' : undefined}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">{children}</div>;
}

export function ErrorNote({ error }: { error: string | null | undefined }) {
  if (!error) return null;
  return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-10 text-sm text-slate-500" aria-live="polite">
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}
    </div>
  );
}

// ---------- Buttons ----------

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success' | 'violet';
const variants: Record<Variant, string> = {
  primary: 'bg-slate-900 text-white hover:bg-slate-800 border-transparent',
  secondary: 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50',
  danger: 'bg-white text-red-700 border-red-300 hover:bg-red-50',
  ghost: 'bg-transparent text-slate-600 border-transparent hover:bg-slate-100',
  success: 'bg-emerald-600 text-white border-transparent hover:bg-emerald-700',
  violet: 'bg-violet-600 text-white border-transparent hover:bg-violet-700',
};

export function Button({ variant = 'secondary', size = 'md', loading, children, className, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        variants[variant],
        className,
      )}
    >
      {loading && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

// ---------- Badges ----------

export function Badge({ tone = 'slate', children, dot, className, size = 'sm' }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string; size?: 'sm' | 'lg' }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium ring-1 ring-inset',
        size === 'lg' ? 'px-3 py-1 text-sm' : 'px-2 py-0.5 text-xs',
        toneClasses[tone],
        className,
      )}
    >
      {dot && <span className={cx('size-1.5 rounded-full', toneDot[tone])} aria-hidden />}
      {children}
    </span>
  );
}

export function StatusBadge({ status, list, size }: { status: InvoiceStatus; list?: ReviewList | null; size?: 'sm' | 'lg' }) {
  return (
    <Badge tone={statusTone(status, list)} dot size={size}>
      {status === 'Processing' && <Loader2 className="-ml-0.5 size-3 animate-spin" aria-hidden />}
      {statusLabel(status, list)}
    </Badge>
  );
}

export function SeverityChip({ severity }: { severity: Severity }) {
  return <Badge tone={severityTone[severity]}>{severity}</Badge>;
}

export function ScorePill({ score }: { score: number | null }) {
  if (score == null) return <span className="text-slate-400">—</span>;
  const tone = score >= 90 ? 'text-emerald-700' : score >= 70 ? 'text-amber-700' : 'text-red-700';
  return <span className={cx('num font-semibold', tone)}>{score}</span>;
}

/** Confidence 0–1 as a small bar + %. Low values are highlighted amber. */
export function ConfidenceBar({ value, low }: { value: number; low: number }) {
  const pctv = Math.round(value * 100);
  const isLow = value < low;
  return (
    <span className="inline-flex items-center gap-2" title={`Confidence ${pctv}%`}>
      <span className="relative h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
        <span className={cx('absolute inset-y-0 left-0 rounded-full', isLow ? 'bg-amber-500' : pctv >= 90 ? 'bg-emerald-500' : 'bg-sky-500')} style={{ width: `${pctv}%` }} />
      </span>
      <span className={cx('num w-9 text-xs', isLow ? 'font-semibold text-amber-700' : 'text-slate-500')}>{pctv}%</span>
    </span>
  );
}

// ---------- Tabs ----------

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode; count?: number; tone?: Tone }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex gap-1 border-b border-slate-200">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          type="button"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cx(
            '-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600',
            value === t.id ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800',
          )}
        >
          {t.label}
          {t.count != null && <Badge tone={t.count > 0 ? t.tone ?? 'slate' : 'slate'}>{t.count}</Badge>}
        </button>
      ))}
    </div>
  );
}

// ---------- Modal ----------

export function Modal({ open, onClose, title, children, footer, width = 'max-w-md' }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    // Focus the first input (or the dialog) for keyboard users.
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, select, button[data-autofocus]');
    (first ?? ref.current)?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 pt-[12vh] animate-fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={cx('w-full rounded-xl bg-white shadow-xl outline-none', width)}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 id={titleId} className="text-sm font-semibold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="px-5 py-4 text-sm text-slate-700">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 rounded-b-xl">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, body, confirmLabel, variant = 'danger', onConfirm, onClose, busy }: { open: boolean; title: string; body: ReactNode; confirmLabel: string; variant?: Variant; onConfirm: () => void; onClose: () => void; busy?: boolean }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={variant === 'danger' ? 'primary' : variant} className={variant === 'danger' ? '!bg-red-600 hover:!bg-red-700' : undefined} onClick={onConfirm} loading={busy} data-autofocus>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {body}
    </Modal>
  );
}

// ---------- Form fields ----------

export const inputClass =
  'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20';

export function Label({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

// ---------- Tables ----------

export const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500';
export const td = 'px-3 py-2.5 align-top';
