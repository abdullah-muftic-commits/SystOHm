import { Gavel } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { DecisionsView } from '@/components/views/decisions-view';
import { IconDecisions } from '@/components/icons/nav-icons';

export const metadata = { title: 'Decision register' };

export default async function DecisionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon={<IconDecisions />} eyebrow="Institutional memory" title="Decision register" subtitle="What was decided, by which body, why — and what happened next. Records are never silently rewritten: every change is in the audit trail." />
      <DecisionsView u={u} base="/decisions" sp={await searchParams} />
    </div>
  );
}
