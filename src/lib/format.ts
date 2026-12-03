// Display formatting shared by every page. Pure functions, safe on server and client.

const inrFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const numFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** 111132 → "₹1,11,132.00"; null → "—" */
export function inr(n: number | null | undefined): string {
  return n == null || Number.isNaN(n) ? '—' : inrFmt.format(n);
}

/** Indian digit grouping without currency: 1200 → "1,200" */
export function num(n: number | null | undefined): string {
  return n == null || Number.isNaN(n) ? '—' : numFmt.format(n);
}

export function pct(n: number | null | undefined, digits = 0): string {
  return n == null ? '—' : `${n.toFixed(digits)}%`;
}

function parse(d: string | null | undefined): Date | null {
  if (!d) return null;
  // Plain dates (yyyy-mm-dd) are calendar dates: parse as local midnight, not UTC.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00`) : new Date(d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "2026-11-04" → "04 Nov 2026" */
export function date(d: string | null | undefined): string {
  const x = parse(d);
  return x ? x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}

/** ISO timestamp → "03 Dec, 10:42:07" */
export function dateTime(d: string | null | undefined): string {
  const x = parse(d);
  return x
    ? x.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
    : '—';
}

/** ISO timestamp → "10:42:07" */
export function time(d: string | null | undefined): string {
  const x = parse(d);
  return x ? x.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) : '—';
}

/** Duration between two ISO timestamps: "0.4 s", "12 s", "1 m 05 s" */
export function duration(start: string | null | undefined, end: string | null | undefined): string {
  const a = parse(start);
  const b = parse(end);
  if (!a || !b) return '';
  const ms = Math.max(0, b.getTime() - a.getTime());
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} m ${String(s % 60).padStart(2, '0')} s`;
}

/** Whole days from a date to now (positive = in the past). */
export function daysSince(d: string | null | undefined): number | null {
  const x = parse(d);
  return x ? Math.floor((Date.now() - x.getTime()) / 86_400_000) : null;
}

/** "3 d", "5 h", "12 m" — age of a record. */
export function age(d: string | null | undefined): string {
  const x = parse(d);
  if (!x) return '—';
  const mins = Math.max(0, Math.floor((Date.now() - x.getTime()) / 60_000));
  if (mins < 60) return `${mins} m`;
  if (mins < 60 * 24) return `${Math.floor(mins / 60)} h`;
  return `${Math.floor(mins / 1440)} d`;
}

/** "50200048317265" → "•••• 7265" */
export function maskAccount(acct: string | null | undefined): string {
  if (!acct) return '—';
  return `•••• ${acct.slice(-4)}`;
}

/** 0.93 → "93%" */
export function confidence(c: number | null | undefined): string {
  return c == null ? '—' : `${Math.round(c * 100)}%`;
}
