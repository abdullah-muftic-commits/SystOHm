import { Flag } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { ProgressReportLinks } from '@/components/report-links';
import { WorkplanView } from '@/components/views/workplan-view';
import { IconWorkPlan } from '@/components/icons/nav-icons';

export const metadata = { title: 'Work plan' };

export default async function WorkplanPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<IconWorkPlan />} eyebrow="CA25122 · 2026 – 2030" title="Work plan" subtitle="Grant periods, deliverables and milestones on one four-year timeline." actions={<ProgressReportLinks />} />
      <WorkplanView u={u} sp={await searchParams} />
    </div>
  );
}
