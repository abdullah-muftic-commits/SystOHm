import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FolderKanban, Users, ListChecks, FileText, CalendarRange, UserMinus } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadItemDependencies } from '@/lib/coordination';
import { DependenciesPanel } from '@/components/dependencies-panel';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { listTasks, listResources } from '@/lib/queries';
import { getSettings } from '@/lib/settings';
import { ResourceToolbar, VisibilityBadge, LinksPanel, CommentsPanel, PeoplePicker } from '@/components/resource-client';
import { ActivityFeed, ResourceItem } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge, Avatar, Progress, LinkButton, DefList, Field, Input, Textarea } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { ActionButton, ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { TaskBoard, NewTaskButton } from '@/components/views/tasks-client';
import { addProjectMembers, removeProjectMember, updateProject } from '../actions';
import { fmtDay } from '@/lib/time';

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'project');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [p] = await tx<{ startsOn: string | null; endsOn: string | null; leadId: string | null; leadName: string | null; isCrossGroup: boolean }[]>`
      select starts_on::text, ends_on::text, lead_id, app.display_name(lead_id) as lead_name, is_cross_group from projects where resource_id = ${id}`;
    const members = await tx<{ userId: string; name: string; role: string; institution: string | null }[]>`
      select m.user_id, app.display_name(m.user_id) as name, m.role, d.institution from project_members m left join member_directory d on d.id = m.user_id where m.project_id = ${id} order by m.role, 2`;
    const tasks = await listTasks(tx, { projectId: id, includeDone: true });
    const docs = await listResources(tx, { kinds: ['document', 'file', 'map'], projectId: id, limit: 50 });
    const ctx = await loadResourceContext(tx, u.id, r);
    const deps = await loadItemDependencies(tx, id);
    return { r, p, members, tasks, docs, ctx, deps };
  });
  if (!d) notFound();
  const { r, p, ctx } = d;
  const done = d.tasks.filter((t) => t.taskStatus === 'completed').length;
  const total = d.tasks.length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const elapsed = p.startsOn && p.endsOn ? Math.min(100, Math.max(0, ((Date.now() - +new Date(p.startsOn)) / (+new Date(p.endsOn) - +new Date(p.startsOn))) * 100)) : null;
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  return (
    <div className="mx-auto max-w-[96rem]">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 text-xs text-muted"><Link href={r.groupSlug ? `/wg/${r.groupSlug}/projects` : '/projects'} className="hover:text-ink">{r.groupCode ? `${r.groupCode} projects` : 'Projects'}</Link></nav>
      <header className="mb-6 animate-rise">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <GroupTag code={r.groupCode} color={r.groupColor} />{ctx.sharedCodes.map((c) => <Badge key={c}>{c}</Badge>)}
          {p.isCrossGroup && <Badge tone="accent">Intergroup project</Badge>}<VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
        </div>
        <h1 className="mt-2 flex items-center gap-3 font-display text-2xl text-ink sm:text-3xl">{r.title}</h1>
        {r.description && <p className="mt-2 max-w-3xl text-ink-2">{r.description}</p>}
        <div className="mt-3"><ResourceToolbar id={id} href={`/projects/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="project" sharing={ctx.sharing} /></div>
      </header>
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs text-muted">Progress</p><p className="mt-1 font-display text-2xl text-ink">{pct}%</p><Progress value={pct} className="mt-2" /><p className="mt-1 text-xs text-muted">{done} of {total} tasks completed</p></Card>
        <Card className="p-4"><p className="text-xs text-muted">Timeline</p><p className="mt-1 text-sm font-medium text-ink">{p.startsOn ? fmtDay(p.startsOn) : 'No start'} → {p.endsOn ? fmtDay(p.endsOn) : 'open-ended'}</p>
          {elapsed !== null && <><Progress value={elapsed} className="mt-3" tone={elapsed > pct + 25 ? 'ochre' : 'primary'} /><p className="mt-1 text-xs text-muted">{Math.round(elapsed)}% of the time elapsed{elapsed > pct + 25 ? ' — work is behind schedule' : ''}</p></>}</Card>
        <Card className="p-4"><p className="text-xs text-muted">Team</p><p className="mt-1 text-sm font-medium text-ink">{d.members.length} people · lead {p.leadName ?? '—'}</p>
          <div className="mt-2 flex -space-x-2">{d.members.slice(0, 8).map((m) => <Avatar key={m.userId} id={m.userId} name={m.name} size={28} ring />)}</div></Card>
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <Card className="p-4">
            <div className="mb-3 flex items-center gap-2"><ListChecks className="h-4 w-4 text-primary" /><h2 className="font-medium text-ink">Tasks</h2>
              <div className="ml-auto">{r.level >= 2 && !u.isGuest && <NewTaskButton groups={groups} defaultGroup={r.ownerGroupId} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items} projects={[{ id, title: r.title }]} defaults={{ projectId: id }} />}</div></div>
            <TaskBoard tasks={d.tasks} statuses={settings.task_statuses.items} />
          </Card>
          <Card>
            <CardHeader title="Documents & files" icon={<FileText />} action={r.level >= 3 ? <LinkButton href={`/docs/new?project=${id}${r.ownerGroupId ? `&group=${r.ownerGroupId}` : ''}`} size="sm">New document</LinkButton> : undefined} />
            <div className="px-2 pb-3">{d.docs.length === 0 ? <p className="px-3 pb-2 text-sm text-muted">No documents in this project yet.</p> : d.docs.map((x) => <ResourceItem key={x.id} r={x} compact />)}</div>
          </Card>
          <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card>
            <CardHeader title="Team" icon={<Users />} action={r.level >= 4 ? <Dialog title="Add team members" trigger={<button className="text-xs text-primary hover:underline">Add</button>}><ActionForm action={addProjectMembers.bind(null, id)} className="space-y-3"><PeoplePicker name="members" guests /><div className="flex justify-end"><SubmitButton>Add</SubmitButton></div></ActionForm></Dialog> : undefined} />
            <ul className="space-y-0.5 px-3 pb-3">{d.members.map((m) => (
              <li key={m.userId} className="group flex items-center gap-2 rounded-lg px-2 py-1 text-sm"><Avatar id={m.userId} name={m.name} size={26} />
                <span className="min-w-0 flex-1"><Link href={`/people/${m.userId}`} className="block truncate text-ink hover:underline">{m.name}</Link>{m.institution && <span className="block truncate text-[11px] text-muted">{m.institution}</span>}</span>
                {m.role === 'lead' && <Badge tone="primary">Lead</Badge>}
                {r.level >= 4 && m.role !== 'lead' && <ActionButton action={removeProjectMember.bind(null, id, m.userId)} variant="ghost" size="xs" confirm={`Remove ${m.name} from the project?`} title="Remove"><UserMinus className="h-3.5 w-3.5" /></ActionButton>}
              </li>))}</ul>
          </Card>
          <Card className="p-4">
            <DefList items={[['Owning group', r.groupName ?? '—'], ['Shared with', ctx.sharedCodes.join(', ') || '—'], ['Lead', p.leadName ?? '—']]} />
            {r.level >= 3 && <Dialog title="Edit project" trigger={<button className="mt-3 text-xs text-primary hover:underline"><CalendarRange className="mr-1 inline h-3.5 w-3.5" />Edit dates and purpose</button>}>
              <ActionForm action={updateProject.bind(null, id)} className="space-y-3">
                <Field label="Purpose"><Textarea name="description" defaultValue={r.description ?? ''} /></Field>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Starts"><Input type="date" name="starts_on" defaultValue={p.startsOn ?? ''} /></Field><Field label="Ends"><Input type="date" name="ends_on" defaultValue={p.endsOn ?? ''} /></Field></div>
                <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
              </ActionForm>
            </Dialog>}
          </Card>
          <Card><CardHeader title="Dependencies" subtitle="What this waits on, and what waits on it." /><div className="px-3 pb-4"><DependenciesPanel id={id} canEdit={r.level >= 3} deps={d.deps} /></div></Card>
          <Card><CardHeader title="Related" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={r.level >= 3} links={ctx.links} /></div></Card>
          <Card><CardHeader title="Activity" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
        </aside>
      </div>
    </div>
  );
}
