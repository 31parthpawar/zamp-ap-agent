// Colour rules for statuses, review lists and severities (one place, used everywhere).

import type { InvoiceStatus, ReviewList, Severity } from '@/types';

export type Tone = 'green' | 'amber' | 'orange' | 'red' | 'violet' | 'blue' | 'slate' | 'stone' | 'yellow';

export const toneClasses: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/25',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/30',
  orange: 'bg-orange-50 text-orange-800 ring-orange-600/30',
  red: 'bg-red-50 text-red-800 ring-red-600/25',
  violet: 'bg-violet-50 text-violet-800 ring-violet-600/25',
  blue: 'bg-blue-50 text-blue-800 ring-blue-600/25',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/25',
  stone: 'bg-stone-100 text-rose-900 ring-stone-500/30',
  yellow: 'bg-yellow-50 text-yellow-800 ring-yellow-600/30',
};

/** Solid dot colour for the same tones. */
export const toneDot: Record<Tone, string> = {
  green: 'bg-emerald-500', amber: 'bg-amber-500', orange: 'bg-orange-500', red: 'bg-red-500', violet: 'bg-violet-500',
  blue: 'bg-blue-500', slate: 'bg-slate-400', stone: 'bg-stone-500', yellow: 'bg-yellow-500',
};

export const listTone: Record<ReviewList, Tone> = { Critical: 'red', Major: 'orange', 'Low score': 'yellow' };

export const severityTone: Record<Severity, Tone> = { Critical: 'red', Major: 'orange', Minor: 'amber', Info: 'blue' };

export function statusTone(status: InvoiceStatus, list?: ReviewList | null): Tone {
  switch (status) {
    case 'Approved': return 'green';
    case 'Approved with note':
    case 'Partially approved': return 'amber';
    case 'Needs review': return list ? listTone[list] : 'orange';
    case 'Awaiting manager approval': return 'violet';
    case 'Rejected': return 'stone';
    case "Couldn't read": return 'slate';
    case 'Processing': return 'blue';
    case 'Queued': return 'slate';
  }
}

export function statusLabel(status: InvoiceStatus, list?: ReviewList | null): string {
  return status === 'Needs review' && list ? `Needs review · ${list}` : status;
}
