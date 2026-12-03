// GET /api/pos → PosPayload (read-only view of POs, lines, GRNs and the billed ledger)
import { loadMasterData } from '@/lib/server/data';
import { route } from '@/lib/server/http';
import type { PosPayload } from '@/types';

export const dynamic = 'force-dynamic';

export const GET = route(async (): Promise<PosPayload> => {
  const md = await loadMasterData();
  return {
    pos: md.pos.map((p) => ({ ...p, vendor_name: md.vendors.find((v) => v.id === p.vendor_id)?.legal_name ?? p.vendor_id })),
    lines: md.poLines,
    grns: md.grns,
    grn_lines: md.grnLines,
  };
});
