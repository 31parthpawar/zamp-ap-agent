'use client';

import { useRef, useState, type DragEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Upload } from 'lucide-react';
import { uploadInvoices } from '@/lib/api';
import { useApp } from '../Shell';
import { Button, cx } from '../ui';

export function UploadPanel() {
  const { refresh, toast } = useApp();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send(list: FileList | File[] | null) {
    const files = Array.from(list ?? []).filter((f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'));
    if (files.length === 0) {
      toast('Please choose PDF files (one invoice per PDF).', 'error');
      return;
    }
    setBusy(true);
    try {
      const { ids } = await uploadInvoices(files);
      await refresh();
      toast(`${ids.length} invoice${ids.length > 1 ? 's' : ''} added to the queue`);
      if (ids.length === 1) router.push(`/invoices/${ids[0]}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setOver(false);
    void send(e.dataTransfer.files);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cx(
        'flex h-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors',
        over ? 'border-blue-500 bg-blue-50/60' : 'border-slate-300 bg-white',
      )}
    >
      <div className="mb-3 flex size-11 items-center justify-center rounded-full bg-slate-100 text-slate-600">
        <Upload className="size-5" aria-hidden />
      </div>
      <p className="text-sm font-medium text-slate-900">Drop invoice PDFs here</p>
      <p className="mt-1 text-xs text-slate-500">One invoice per PDF · text PDFs and scans · processed one at a time</p>
      <Button variant="primary" className="mt-4" loading={busy} onClick={() => input.current?.click()}>
        Choose files
      </Button>
      <input ref={input} type="file" accept="application/pdf,.pdf" multiple className="sr-only" aria-label="Upload invoice PDFs" onChange={(e) => void send(e.target.files)} />
    </div>
  );
}
