import { ListChecks } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { TasksView } from '@/components/views/tasks-view';
import { IconTasks } from '@/components/icons/nav-icons';

export const metadata = { title: 'Tasks' };

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<IconTasks />} eyebrow="Get things done" title="Tasks" subtitle="Your tasks, your groups’ work and cross-WG activities — as a list, board, calendar or timeline." />
      <TasksView u={u} base="/tasks" sp={await searchParams} />
    </div>
  );
}
