import { Bot, Calculator, FileSearch, Scale } from 'lucide-react';
import { Card, PageHeader } from '@/components/ui';
import { STAGES } from '@/types';
import { CONFIG } from '@/config';
import { inr } from '@/lib/format';

const S = CONFIG.score;

const ASSUMPTIONS = [
  'Clerk uploads PDFs; email intake is a next step.',
  'India: INR, GST, GSTIN as the primary vendor ID.',
  'Goods only (3-way match); services invoices are out of scope.',
  'No logins; one shared view, the manager approves with a button. Separate clerk/manager logins are a next step.',
  'Approved = ready for payment; no payment or accounting-system sync.',
  'Quantities are exact; amounts are checked to ±₹1 for rounding.',
  'No PO number → never auto-approved.',
  'Bank mismatch, impersonation and a confirmed duplicate always block, regardless of score.',
  'Billable only up to accepted received qty − already billed, per PO line.',
  'Each PO records whether payment is per delivery or on full order.',
  'Vendor emails go to the contact on record and are drafted, not sent.',
  'Duplicate look-back is 90 days; invoice numbers are normalised per vendor.',
  'Edits re-run checks from validation (never re-read the PDF); every edit and override is logged.',
  'One invoice per PDF; the queue processes invoices one at a time.',
];

const NEXT_STEPS = [
  'Email intake',
  'Sending emails',
  'AI PO suggestion for invoices without a PO',
  'AI line-item pairing',
  'Drag-to-reorder queue',
  'Full vendor onboarding / offboarding flow',
  'Clerk / manager logins and roles',
  'Services invoices',
  'Accounting system sync',
  'Automatic release of held amounts when a new GRN arrives',
];

const RULES = [
  ['Scoring', `Start at ${S.start}; each Minor −${S.minorPenalty}, each Major −${S.majorPenalty}. Critical always blocks.`],
  ['Decision', `${S.approveMin}–100 Approved · ${S.noteMin}–${S.approveMin - 1} Approved with note · below ${S.noteMin} Needs review: Low score.`],
  ['Approval limit', `Approved invoices above ${inr(CONFIG.approvalLimit)} wait for a manager’s sign-off.`],
  ['Look-alike vendor', `GSTIN not on record + name ≥ ${Math.round(CONFIG.nameSimilarityThreshold * 100)}% similar to a known vendor → Critical, pipeline stops.`],
  ['Stale invoice', `Older than ${CONFIG.staleInvoiceDays} days → Minor. Missing HSN on a line → Minor.`],
  ['Duplicates', 'Same file or same normalised invoice number from the same vendor → Rejected (override possible, logged).'],
];

export default function AboutPage() {
  return (
    <>
      <PageHeader title="About this agent" subtitle="How decisions are made, and what this demo assumes." />

      <Card className="mb-5">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900"><Scale className="size-4.5 text-slate-500" aria-hidden /> AI reads; code decides.</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">
              The AI model (Gemini) is used for exactly three things: reading the fields off the invoice PDF, writing a plain-English
              explanation of a decision that has already been made, and drafting vendor emails. It never approves, rejects or scores
              anything. Every decision is made by deterministic code applying the company’s rules — vendor and bank verification,
              validation and GST, the 3-way match against the purchase order and goods receipt, and duplicate detection — so the same
              invoice always gets the same result. Every decision lists the checks that fired with the expected and found values, and even the
              AI’s reading is checked by code: values are looked up in the PDF text, lines must add up to the total, and scans are
              capped at lower confidence.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 text-sm">
            <div className="flex gap-3 rounded-lg bg-violet-50 p-3"><Bot className="mt-0.5 size-4 shrink-0 text-violet-600" aria-hidden /><div><strong className="text-violet-900">AI</strong><p className="text-violet-900/80">Extracts fields · writes the explanation · drafts emails</p></div></div>
            <div className="flex gap-3 rounded-lg bg-emerald-50 p-3"><Calculator className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden /><div><strong className="text-emerald-900">Code</strong><p className="text-emerald-900/80">Every check, the score, the status, the next action, who gets emailed</p></div></div>
            <div className="flex gap-3 rounded-lg bg-slate-100 p-3"><FileSearch className="mt-0.5 size-4 shrink-0 text-slate-600" aria-hidden /><div><strong className="text-slate-900">Clerk</strong><p className="text-slate-700">Corrects fields, re-runs checks, approves, overrides with a reason, rejects — all logged</p></div></div>
          </div>
        </div>
        <ol className="mt-6 grid grid-cols-7 gap-2 border-t border-slate-100 pt-5">
          {STAGES.map((s, i) => (
            <li key={s.name} className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs">
              <span className="num text-slate-400">{i + 1}</span>
              <div className="font-medium text-slate-800">{s.label}</div>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Card title="Assumptions">
          <ol className="space-y-2 text-sm text-slate-700">
            {ASSUMPTIONS.map((a, i) => (
              <li key={i} className="flex gap-3">
                <span className="num w-5 shrink-0 text-right text-xs font-semibold leading-5 text-slate-400">{i + 1}.</span>
                <span>{a}</span>
              </li>
            ))}
          </ol>
        </Card>
        <div className="space-y-5">
          <Card title="Key rules (configurable in one file)">
            <dl className="space-y-2.5 text-sm">
              {RULES.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs font-semibold text-slate-500">{k}</dt>
                  <dd className="text-slate-700">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card title="Next steps (not built)">
            <ul className="grid grid-cols-1 gap-1.5 text-sm text-slate-700">
              {NEXT_STEPS.map((n) => (
                <li key={n} className="flex gap-2"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden />{n}</li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
