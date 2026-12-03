// Gemini client + the three AI uses: extraction, explanation, vendor email.
// Temperature 0 + fixed seed, and every result is cached (by file hash / by input hash),
// so the same input always produces the same output across runs and Reset demo.
import 'server-only';
import { createHash } from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type, type GenerateContentParameters, type Schema } from '@google/genai';
import { CONFIG } from '@/config';
import { db } from '@/lib/db';

let client: GoogleGenAI | null = null;
function ai(): GoogleGenAI {
  if (client) return client;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
  client = new GoogleGenAI({ apiKey });
  return client;
}

/** Primary model first, then pinned fallbacks (used only when a model is overloaded / unavailable). */
const models = () => [...new Set([CONFIG.gemini.model, ...CONFIG.gemini.fallbackModels])];
const baseConfig = (m: string) => ({
  temperature: CONFIG.gemini.temperature,
  seed: 7,
  // Minimal thinking: faster and more repeatable for read-and-copy work
  thinkingConfig: m.includes('2.5') ? { thinkingBudget: 0 } : { thinkingLevel: ThinkingLevel.LOW },
});

// Overload / rate limit / timeout / network → try the next model. Anything else (bad key, bad request) is thrown.
const isTransient = (e: unknown) => /\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|fetch failed|ECONNRESET|timeout|timed out|abort/i.test(String((e as Error)?.message ?? e));

/**
 * Calls Gemini once per model, in order: primary (12 s limit), then the pinned fallbacks.
 * On a transient error (429, 503, timeout…) it moves to the next model immediately — no retry
 * on the same model. Non-transient errors are thrown. Returns the text and which model answered.
 */
async function generate(build: (model: string) => GenerateContentParameters): Promise<{ text: string; model: string }> {
  let lastErr: unknown;
  const deadline = Date.now() + CONFIG.gemini.totalBudgetMs; // stay inside the serverless time limit
  for (const m of models()) {
    const left = deadline - Date.now();
    if (left <= 1000) break;
    const limit = m === CONFIG.gemini.model ? CONFIG.gemini.primaryTimeoutMs : CONFIG.gemini.fallbackTimeoutMs;
    try {
      const req = build(m);
      // A stalled call fails over instead of hanging the run
      req.config = { ...req.config, httpOptions: { timeout: Math.min(limit, left) } };
      const res = await ai().models.generateContent(req);
      const text = res.text;
      if (!text) throw new Error('empty model response');
      return { text, model: m };
    } catch (e) {
      lastErr = e;
      if (!isTransient(e)) throw e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? 'all Gemini models failed'));
}

// ---------- Extraction ----------

const str = (desc: string): Schema => ({
  type: Type.OBJECT,
  properties: { value: { type: Type.STRING, nullable: true, description: desc }, confidence: { type: Type.NUMBER } },
  required: ['value', 'confidence'],
});
const num = (desc: string): Schema => ({
  type: Type.OBJECT,
  properties: { value: { type: Type.NUMBER, nullable: true, description: desc }, confidence: { type: Type.NUMBER } },
  required: ['value', 'confidence'],
});

const FIELDS: Record<string, Schema> = {
  vendor_name: str('Seller / supplier legal name, exactly as printed'),
  vendor_address: str('Seller address'),
  vendor_gstin: str('Seller GSTIN (15 chars)'),
  vendor_bank_account: str("Seller's bank account number for payment, digits exactly as printed"),
  vendor_ifsc: str("Seller's bank IFSC code"),
  buyer_name: str('Buyer / billed-to party name'),
  buyer_gstin: str('Buyer / billed-to GSTIN'),
  invoice_number: str('Invoice number exactly as printed'),
  invoice_date: str('Invoice date as YYYY-MM-DD'),
  po_number: str('Purchase order (PO) number exactly as printed; null if not printed'),
  place_of_supply: str('Place of supply as printed'),
  due_date: str('Payment due date as YYYY-MM-DD; null if not printed'),
  payment_terms: str('Payment terms as printed, e.g. "Net 30"'),
  taxable_value: num('Total taxable value before GST'),
  cgst_rate: num('CGST rate in percent, e.g. 9; null if CGST not charged'),
  cgst_amount: num('CGST amount; null if not charged'),
  sgst_rate: num('SGST/UTGST rate in percent; null if not charged'),
  sgst_amount: num('SGST/UTGST amount; null if not charged'),
  igst_rate: num('IGST rate in percent; null if IGST not charged'),
  igst_amount: num('IGST amount; null if not charged'),
  total: num('Invoice grand total including tax'),
};

export const EXTRACTION_FIELDS = Object.keys(FIELDS);

const EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    is_invoice: { type: Type.BOOLEAN, description: 'true if this document is a tax invoice / bill from a seller asking for payment' },
    document_type: { type: Type.STRING, description: 'What the document is, in 2–4 words, e.g. "tax invoice", "purchase order", "delivery challan", "letter"' },
    ...FIELDS,
    lines: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          description: { type: Type.STRING, nullable: true },
          hsn: { type: Type.STRING, nullable: true, description: 'HSN/SAC code; null if not printed' },
          qty: { type: Type.NUMBER, nullable: true },
          unit: { type: Type.STRING, nullable: true },
          rate: { type: Type.NUMBER, nullable: true, description: 'Unit price before tax' },
          amount: { type: Type.NUMBER, nullable: true, description: 'Line amount before tax' },
          confidence: { type: Type.NUMBER },
        },
        required: ['description', 'hsn', 'qty', 'unit', 'rate', 'amount', 'confidence'],
      },
    },
  },
  required: ['is_invoice', 'document_type', ...Object.keys(FIELDS), 'lines'],
};

const EXTRACTION_PROMPT = `You extract data from one Indian GST tax invoice (PDF). Return JSON matching the schema.
First decide is_invoice: true if the document is a tax invoice or bill from a seller asking for payment (scanned or photographed invoices count).
Set is_invoice to false only if it is clearly something else (purchase order, quotation, delivery challan, receipt, statement, letter, CV, etc.); then fill document_type and leave the other fields null.
Rules:
- Copy text values EXACTLY as printed (same characters, punctuation and case). Do not correct or reformat them.
- If a value is not printed on the document, return null. NEVER guess or infer — especially PO number, bank account, IFSC and GSTINs.
- Dates: convert to YYYY-MM-DD. Amounts, quantities and rates: plain numbers (no commas, no currency symbols). GST rates in percent (9 means 9%).
- The vendor is the seller issuing the invoice; the buyer is the billed-to party. Bank details are the vendor's (payee) account.
- Lines: one entry per item row in the item table. Do not include subtotal, tax, freight-summary or total rows as lines unless they are separate item rows with their own amount.
- confidence (0 to 1) per field: how certain you are the value was read correctly from the document. Use lower values for blurry, handwritten or ambiguous text.`;

/** Raw model extraction for one PDF. Throws on invalid output (caller retries once). */
export async function geminiExtract(pdfBase64: string): Promise<{ raw: unknown; model: string }> {
  const { text, model } = await generate((m) => ({
    model: m,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } }, { text: EXTRACTION_PROMPT }] }],
    config: { ...baseConfig(m), responseMimeType: 'application/json', responseSchema: EXTRACTION_SCHEMA },
  }));
  return { raw: JSON.parse(text), model };
}

// ---------- Cached text generation (explanation, vendor email) ----------

export const hashKey = (kind: string, input: unknown) =>
  `${kind}:${createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 32)}`;

/**
 * Generates plain text with Gemini, cached by a hash of the input. Falls back to `fallback`
 * (a code-written template) if the model fails — the decision never depends on this text.
 */
export async function cachedText(kind: string, input: unknown, prompt: string, fallback: string): Promise<string> {
  const key = hashKey(kind, input);
  const sb = db();
  const { data: hit } = await sb.from('ai_text_cache').select('text').eq('key', key).maybeSingle();
  if (hit?.text) return hit.text;
  try {
    const res = await generate((m) => ({ model: m, contents: [{ role: 'user', parts: [{ text: prompt }] }], config: baseConfig(m) }));
    const text = res.text.trim();
    if (!text) return fallback;
    await sb.from('ai_text_cache').upsert({ key, text });
    return text;
  } catch {
    return fallback;
  }
}
