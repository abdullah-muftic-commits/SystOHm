import { notFound } from 'next/navigation';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { groupBySlug } from '@/lib/queries';
import { DocumentsView } from '@/components/views/documents-view';
import { RepositoryView } from '@/components/views/repository-view';
import { TasksView } from '@/components/views/tasks-view';
import { AnnouncementsView } from '@/components/views/announcements-view';
import { DecisionsView } from '@/components/views/decisions-view';
import { ProjectsView } from '@/components/views/projects-view';
import { CalendarView } from '@/components/views/calendar-view';
import { WorkplanView } from '@/components/views/workplan-view';
import { DiscussionsView, MembersView, ActivityView } from '@/components/views/group-views';

const SECTIONS = ['announcements', 'discussions', 'documents', 'repository', 'projects', 'tasks', 'meetings', 'deliverables', 'decisions', 'members', 'activity'] as const;
type Section = (typeof SECTIONS)[number];

export async function generateMetadata({ params }: { params: Promise<{ slug: string; section: string }> }) {
  const { slug, section } = await params;
  return { title: `${slug.toUpperCase()} · ${section.charAt(0).toUpperCase()}${section.slice(1)}` };
}

/** Every group workspace has the same sections, so members learn the navigation once. */
export default async function WgSection({ params, searchParams }: { params: Promise<{ slug: string; section: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug, section } = await params;
  if (!SECTIONS.includes(section as Section)) notFound();
  const u = await requireMember();
  const g = await asUser(u.id, (tx) => groupBySlug(tx, slug));
  if (!g) notFound();
  const hidden = ((g.settings as { hiddenSections?: string[] }).hiddenSections) ?? [];
  if (hidden.includes(section)) notFound();
  const sp = await searchParams;
  const base = `/wg/${slug}/${section}`;
  switch (section as Section) {
    case 'announcements': return <AnnouncementsView u={u} groupId={g.id} base={base} sp={sp} />;
    case 'discussions': return <DiscussionsView u={u} groupId={g.id} />;
    case 'documents': return <DocumentsView u={u} groupId={g.id} base={base} sp={sp} />;
    case 'repository': return <RepositoryView u={u} groupId={g.id} base={base} sp={sp} />;
    case 'projects': return <ProjectsView u={u} groupId={g.id} sp={sp} />;
    case 'tasks': return <TasksView u={u} groupId={g.id} base={base} sp={sp} defaultScope="all" />;
    case 'meetings': return <CalendarView u={u} groupId={g.id} base={base} sp={sp} defaultView="list" />;
    case 'deliverables': return <WorkplanView u={u} groupId={g.id} sp={sp} />;
    case 'decisions': return <DecisionsView u={u} groupId={g.id} base={base} sp={sp} />;
    case 'members': return <MembersView u={u} groupId={g.id} />;
    case 'activity': return <ActivityView u={u} groupId={g.id} sp={sp} />;
  }
}
