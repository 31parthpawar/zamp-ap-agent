'use client';

import { useApp } from '@/components/Shell';
import { InvoiceTable } from '@/components/InvoiceTable';
import { QueuePanel } from '@/components/inbox/QueuePanel';
import { SampleGrid } from '@/components/inbox/SampleGrid';
import { UploadPanel } from '@/components/inbox/UploadPanel';
import { Card, Loading, PageHeader } from '@/components/ui';

export default function InboxPage() {
  const { invoices } = useApp();
  return (
    <>
      <PageHeader title="Inbox" subtitle="Upload vendor invoices. Each one runs through 7 checks; clean invoices are approved automatically." />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_380px]">
        <UploadPanel />
        <QueuePanel />
      </div>
      <Card title="Try a sample invoice" className="mt-5">
        <SampleGrid />
      </Card>
      <Card title="Recent invoices" className="mt-5" padded={false}>
        {invoices ? <InvoiceTable invoices={invoices.slice(0, 25)} empty="No invoices yet — upload a PDF or try a sample." /> : <div className="px-5"><Loading /></div>}
      </Card>
    </>
  );
}
