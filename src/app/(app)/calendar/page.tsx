import { CalendarDays } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { CalendarView } from '@/components/views/calendar-view';
import { IconCalendar } from '@/components/icons/nav-icons';

export const metadata = { title: 'Calendar' };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<IconCalendar />} eyebrow="Plan together" title="Calendar" subtitle="Meetings, workshops, Training Schools and deadlines across the Action — shown in your time zone." />
      <CalendarView u={u} base="/calendar" sp={await searchParams} />
    </div>
  );
}
