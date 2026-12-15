import { Megaphone } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { AnnouncementsView } from '@/components/views/announcements-view';

export const metadata = { title: 'Announcements' };

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader icon={<Megaphone />} eyebrow="Stay informed" title="Announcements" subtitle="Official updates for the whole Action and for your groups." />
      <AnnouncementsView u={u} base="/announcements" sp={await searchParams} />
    </div>
  );
}
