// Loads master data (small tables) in one go for a pipeline run.
import 'server-only';
import { db, must } from '@/lib/db';
import type { Company, Grn, GrnLine, PoLine, PurchaseOrder, Vendor, VendorBankAccount, VendorItem } from '@/types';

export interface MasterData {
  company: Company;
  vendors: Vendor[];
  banks: VendorBankAccount[];
  items: VendorItem[];
  pos: PurchaseOrder[];
  poLines: PoLine[];
  grns: Grn[];
  grnLines: GrnLine[];
}

export async function loadMasterData(): Promise<MasterData> {
  const sb = db();
  const [company, vendors, banks, items, pos, poLines, grns, grnLines] = await Promise.all([
    sb.from('company').select('*').eq('id', 1).single(),
    sb.from('vendors').select('*').order('id'),
    sb.from('vendor_bank_accounts').select('*').order('id'),
    sb.from('vendor_items').select('*').order('id'),
    sb.from('purchase_orders').select('*').order('po_number'),
    sb.from('po_lines').select('*').order('po_number').order('line_no'),
    sb.from('grns').select('*').order('received_date').order('grn_number'),
    sb.from('grn_lines').select('*').order('grn_number').order('po_line_no'),
  ]);
  return {
    company: must(company, 'company'),
    vendors: must(vendors, 'vendors') ?? [],
    banks: (must(banks, 'banks') ?? []).map((b: VendorBankAccount) => ({ ...b })),
    items: (must(items, 'items') ?? []).map((i: VendorItem) => ({ ...i, gst_rate: Number(i.gst_rate) })),
    pos: (must(pos, 'pos') ?? []).map((p: PurchaseOrder) => ({ ...p, total: Number(p.total) })),
    poLines: (must(poLines, 'po_lines') ?? []).map((l: PoLine) => ({
      ...l, qty_ordered: Number(l.qty_ordered), rate: Number(l.rate), qty_billed: Number(l.qty_billed),
    })),
    grns: must(grns, 'grns') ?? [],
    grnLines: (must(grnLines, 'grn_lines') ?? []).map((g: GrnLine) => ({
      ...g, qty_received: Number(g.qty_received), qty_accepted: Number(g.qty_accepted),
    })),
  };
}
