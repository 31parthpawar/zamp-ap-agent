// Formatting helpers for live step messages and reason codes (server-side).

const inrFmt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });

/** 111132 → "₹1,11,132.00" */
export const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${inrFmt.format(n)}`);
export const qty = (n: number | null | undefined) => (n == null ? '—' : qtyFmt.format(n));
export const pct = (n: number | null | undefined) => (n == null ? '—' : `${qtyFmt.format(n)}%`);
/** "50200048317265" → "••••7265" — never echo full account numbers in messages */
export const mask = (acct: string | null | undefined) => (acct ? `••••${acct.replace(/\s/g, '').slice(-4)}` : '—');
export const show = (v: unknown) => (v == null || v === '' ? '—' : String(v));
export const round2 = (n: number) => Math.round(n * 100) / 100;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
