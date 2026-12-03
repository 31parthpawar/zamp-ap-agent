# AP Invoice Agent

Reads vendor invoice PDFs, checks them against company records (vendors, POs, goods receipts, GST rules) and approves, holds or rejects each one with the reasons shown.

**Live app:** https://zamp-ap-agent-rust.vercel.app (use **Reset demo**, then the **Try sample** buttons)

## The problem
An AP clerk at a mid-size Indian company checks every vendor invoice by hand: is the vendor real, are the bank details unchanged, do the maths and GST add up, does it match the PO and what was actually delivered, has it been paid before? This is slow, and the risky cases (changed bank account, look-alike vendor, duplicate) are the easiest to miss.

## How it works
Each invoice runs through 7 stages, streamed live to the screen:
1. **Upload and queue** – PDF stored, SHA-256 hash computed; one invoice processed at a time (pause/resume).
2. **Read invoice (AI)** – Gemini extracts fields with confidence; code checks each value appears in the PDF text (scans get lower confidence). Cached by file hash.
3. **Vendor and bank** – match by GSTIN, then name; flags look-alike names, deactivated vendors and bank details not on record.
4. **Validate** – required fields, buyer GSTIN, dates, line/subtotal/tax/total maths (±₹1), GST rate per HSN, CGST+SGST vs IGST.
5. **3-way match** – invoice vs PO vs goods receipt per line: rate, quantity, billable now = accepted − already billed.
6. **Duplicate check** – same file, same normalised invoice number (`INV-0042` = `42`), near-identical invoices; tells a legitimate split invoice from a duplicate.
7. **Score and decide** – score, status, next action, AI-written explanation and, where relevant, a drafted vendor email.

## Design principle: AI reads, code decides
Gemini is used only to read the PDF, word the explanation and draft vendor emails. Every decision is made by deterministic rules in code, each listing the check that fired with expected vs found values. This keeps results identical on every run, makes each decision explainable, and means the model can never approve a payment. Temperature 0, pinned model versions, and all AI output cached by input hash.

## Edge cases handled
- **Bank details changed** – account not on record → Critical, payment blocked, verification email to the contact on record only.
- **Look-alike vendor** – unknown GSTIN, name ≥85% similar to a real vendor → Critical, pipeline stops, no vendor email.
- **Duplicate vs legitimate split** – same PO and items: approved if unbilled delivered quantity covers it, otherwise flagged; same number in another format → Rejected.
- **Scanned invoice without PO** – scan detected, confidence capped; missing PO → Major, email asks vendor for the PO.
- **Partial delivery** – per-delivery PO: delivered quantity approved, rest held, vendor note drafted.
- **GST type error** – same-state vendor charging IGST → Major, correction email.
- **Over approval limit** – above ₹5,00,000 → Awaiting manager approval.
- **Not an invoice** – e.g. a purchase order uploaded by mistake → Rejected, no checks run.

## Statuses and severity
- **Critical** (fraud / money-loss risk) always blocks. **Major** sends the invoice to review. **Minor** costs points but can still be approved with a note. **Info** explains a decision (e.g. held quantity) and costs nothing.
- Score = 100 − 25 per Major − 10 per Minor. 90+ Approved, 70–89 Approved with note, below 70 Needs review (Low score).
- Statuses: Approved, Approved with note, Partially approved, Needs review (Critical / Major / Low score lists), Awaiting manager approval, Rejected, Couldn't read.
- Clerk can edit fields and re-run checks (no re-extraction), approve, override with a reason, or reject; every action is logged.

## Tech stack and running locally
Next.js (App Router, TypeScript, Tailwind) · Supabase Postgres + Storage · Gemini Flash · Vercel (Mumbai region).

1. Create a Supabase project. In the SQL editor run `supabase/schema.sql`, `supabase/seed.sql`, then `supabase/security.sql`.
2. Copy `.env.example` to `.env.local` and set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY` (optional `GEMINI_MODEL`). All are server-only; the browser never talks to Supabase.
3. `npm install` then `npm run dev` and open http://localhost:3000.
4. Optional: `python scripts/run_samples.py` runs all 10 samples and checks each decision (`--repeat 5` checks they are identical). Sample PDFs and seed data come from `scripts/generate_samples.py`.

All thresholds are in `src/config.ts`.

## Key assumptions
- Clerk uploads PDFs, one invoice per PDF; India only (INR, GST, GSTIN as vendor ID); goods only (3-way match).
- No logins: one shared view; the manager approves with a button.
- Approved means ready for payment; no payment or accounting-system sync.
- Invoices without a PO are never auto-approved. Bank mismatch, impersonation and confirmed duplicates always block.
- Duplicate look-back is 90 days. Vendor emails go to the contact on record and are drafted, not sent.

## Next steps
- Email intake and sending emails.
- AI PO suggestion for invoices without a PO; AI line-item pairing.
- Clerk/manager logins and roles; full vendor onboarding.
- Services invoices; accounting-system sync.
- Automatic release of held amounts when a new goods receipt arrives.
