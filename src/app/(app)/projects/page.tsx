import { FolderKanban } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { ProjectsView } from '@/components/views/projects-view';

export const metadata = { title: 'Projects' };

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const u = await requireMember();
  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<FolderKanban />} eyebrow="Teams at work" title="Projects" subtitle="Focused teams inside a Working Group, and intergroup project spaces across them." />
      <ProjectsView u={u} sp={await searchParams} />
    </div>
  );
}
