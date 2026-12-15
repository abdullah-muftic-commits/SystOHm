import { FileText } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { DocumentsView } from '@/components/views/documents-view';

export const metadata = { title: 'Documents' };

export default async function DocsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon={<FileText />} eyebrow="Write together" title="Documents" subtitle="Every document you can open across the Action — your groups’, shared ones and your own drafts." />
      <DocumentsView u={u} base="/docs" sp={await searchParams} />
    </div>
  );
}
