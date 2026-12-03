'use client';

import type { AuditAction, AuditEntry } from '@/types';
import { dateTime } from '@/lib/format';
import { Badge, Empty } from '../ui';
import type { Tone } from '../status';
import { FIELD_LABELS } from './fields';

const ACTION: Record<AuditAction, { label: string; tone: Tone }> = {
  field_edit: { label: 'Field edited', tone: 'blue' },
  override: { label: 'Override', tone: 'amber' },
  approve: { label: 'Approved', tone: 'green' },
  reject: { label: 'Rejected', tone: 'stone' },
  manager_approve: { label: 'Manager approved', tone: 'violet' },
  bank_change: { label: 'Bank account added', tone: 'violet' },
  vendor_edit: { label: 'Vendor edited', tone: 'slate' },
  vendor_add: { label: 'Vendor added', tone: 'slate' },
  deactivate: { label: 'Deactivated', tone: 'red' },
  alias_add: { label: 'Alias saved', tone: 'slate' },
  rerun: { label: 'Checks re-run', tone: 'slate' },
};

export function AuditList({ entries }: { entries: AuditEntry[] }) {
  if (entries.length === 0) return <Empty>No clerk actions yet. Every edit, override, approval and rejection is logged here.</Empty>;
  return (
    <ol className="divide-y divide-slate-100">
      {entries.map((a) => {
        const meta = ACTION[a.action] ?? { label: a.action, tone: 'slate' as Tone };
        return (
          <li key={a.id} className="flex gap-4 py-3 text-sm">
            <span className="num w-36 shrink-0 text-xs text-slate-500">{dateTime(a.created_at)}</span>
            <div className="w-40 shrink-0"><Badge tone={meta.tone}>{meta.label}</Badge></div>
            <div className="min-w-0 flex-1">
              {a.field && (
                <div className="text-slate-800">
                  <span className="font-medium">{FIELD_LABELS[a.field as keyof typeof FIELD_LABELS] ?? a.field}</span>
                  {(a.old_value != null || a.new_value != null) && (
                    <span className="num ml-2 text-slate-600">
                      <span className="text-slate-400 line-through decoration-slate-300">{a.old_value ?? '(empty)'}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="font-medium text-slate-900">{a.new_value ?? '(empty)'}</span>
                    </span>
                  )}
                </div>
              )}
              {!a.field && a.new_value && <div className="text-slate-700">{a.new_value}</div>}
              {a.reason && <div className="mt-0.5 text-slate-600">Reason: “{a.reason}”</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
