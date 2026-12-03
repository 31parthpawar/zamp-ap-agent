// POST multipart `files` (repeatable) → Stage 1: hash, store and queue each PDF.
import { enqueuePdf } from '@/lib/server/invoices';
import { HttpError, route } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export const POST = route(async (req: Request) => {
  const form = await req.formData();
  const files = form.getAll('files').filter((f): f is File => f instanceof File);
  if (!files.length) throw new HttpError(400, 'No files uploaded');
  const ids: string[] = [];
  for (const f of files) ids.push(await enqueuePdf(f.name, new Uint8Array(await f.arrayBuffer())));
  return { ids };
});
