import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, ListChecks, Link2, GitBranch, MessageSquare, Repeat } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { getSettings } from '@/lib/settings';
import { ResourceToolbar, VisibilityBadge, LinksPanel, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed, KindIcon } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { resourceHref } from '@/lib/utils';
import { ago } from '@/lib/time';
import { TaskEditor, Checklist, Dependencies } from './task-client';
import { NewTaskButton, TaskStatusDot } from '@/components/views/tasks-client';

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'task');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [t] = await tx<{ taskStatus: string; priority: string; responsibleId: string | null; responsibleName: string | null; startDate: string | null; dueDate: string | null; recurrence: string | null;
      completedAt: Date | null; completedByName: string | null; checklist: { text: string; done: boolean }[]; parentTaskId: string | null; parentTitle: string | null; originId: string | null; originKind: string | null; originTitle: string | null;
      deliverableId: string | null; deliverableTitle: string | null; milestoneId: string | null; milestoneTitle: string | null; projectTitle: string | null }[]>`
      select t.task_status, t.priority, t.responsible_id, app.display_name(t.responsible_id) as responsible_name, t.start_date::text, t.due_date::text, t.recurrence, t.completed_at,
             app.display_name(t.completed_by) as completed_by_name, t.checklist, t.parent_task_id, pt.title as parent_title, t.origin_id, o.kind::text as origin_kind, o.title as origin_title,
             t.deliverable_id, dl.title as deliverable_title, t.milestone_id, ml.title as milestone_title, pr.title as project_title
        from tasks t left join resources pt on pt.id = t.parent_task_id left join resources o on o.id = t.origin_id
        left join resources dl on dl.id = t.deliverable_id left join resources ml on ml.id = t.milestone_id
        join resources r on r.id = t.resource_id left join resources pr on pr.id = r.project_id
       where t.resource_id = ${id}`;
    const assignees = await tx<{ id: string; name: string }[]>`select user_id as id, app.display_name(user_id) as name from task_assignees where task_id = ${id}`;
    const deps = await tx<{ id: string; title: string; taskStatus: string; dir: 'needs' | 'blocks' }[]>`
      select r.id, r.title, t.task_status, 'needs' as dir from task_dependencies d join resources r on r.id = d.depends_on_id join tasks t on t.resource_id = r.id where d.task_id = ${id} and r.deleted_at is null
      union all
      select r.id, r.title, t.task_status, 'blocks' from task_dependencies d join resources r on r.id = d.task_id join tasks t on t.resource_id = r.id where d.depends_on_id = ${id} and r.deleted_at is null`;
    const subtasks = await tx<{ id: string; title: string; taskStatus: string; level: number }[]>`
      select r.id, r.title, t.task_status, app.resource_level(r.id) as level from tasks t join resources r on r.id = t.resource_id where t.parent_task_id = ${id} and r.deleted_at is null order by t.sort_order`;
    const targets = await tx<{ id: string; kind: string; title: string }[]>`
      select r.id, r.kind::text, r.title from resources r where r.kind in ('deliverable','milestone') and r.deleted_at is null order by r.kind, r.title`;
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, t, assignees, deps, subtasks, targets, ctx };
  });
  if (!d) notFound();
  const { r, t, ctx } = d;
  const status = settings.task_statuses.items.find((s) => s.key === t.taskStatus);
  const canEdit = r.level >= 3;
  return (
    <div className="mx-auto w-full">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 flex items-center gap-1 text-xs text-muted">
        <Link href={r.groupSlug ? `/wg/${r.groupSlug}/tasks` : '/tasks'} className="hover:text-ink">{r.groupCode ? `${r.groupCode} tasks` : 'Tasks'}</Link>
        {t.parentTaskId && <><ChevronRight className="h-3 w-3" /><Link href={`/tasks/${t.parentTaskId}`} className="hover:text-ink">{t.parentTitle}</Link></>}
      </nav>
      <header className="mb-6 animate-rise">
        <div className="flex items-start gap-3">
          <span className="mt-2"><TaskStatusDot id={id} status={t.taskStatus} color={status?.color ?? '#999'} canEdit={canEdit} /></span>
          <h1 className={`font-display text-2xl leading-tight sm:text-3xl ${t.taskStatus === 'completed' ? 'text-muted line-through decoration-2' : 'text-ink'}`}>{r.title}</h1>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">
          <GroupTag code={r.groupCode} color={r.groupColor} />
          <VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
          {t.recurrence && <Badge tone="info"><Repeat className="h-3 w-3" />Repeats {t.recurrence}</Badge>}
          {t.completedAt && <span>Completed {ago(t.completedAt)} by {t.completedByName}</span>}
          <span>Created by {r.createdByName} {ago(r.createdAt)}</span>
        </div>
        <div className="mt-3"><ResourceToolbar id={id} href={`/tasks/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="task" sharing={ctx.sharing} /></div>
      </header>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <TaskEditor id={id} canEdit={canEdit} description={r.description} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items}
            values={{ status: t.taskStatus, priority: t.priority, start: t.startDate, due: t.dueDate, recurrence: t.recurrence, responsible: t.responsibleId ? { id: t.responsibleId, name: t.responsibleName ?? '' } : null,
              assignees: d.assignees, deliverableId: t.deliverableId, milestoneId: t.milestoneId }} targets={d.targets} />
          <Card>
            <CardHeader title="Checklist" icon={<ListChecks />} />
            <div className="px-5 pb-5"><Checklist id={id} items={t.checklist} canEdit={canEdit} /></div>
          </Card>
          <Card>
            <CardHeader title="Sub-tasks" icon={<GitBranch />} action={canEdit ? <NewTaskButton label="Add sub-task" groups={u.groups.map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={r.ownerGroupId} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items} projects={[]} parentId={id} /> : undefined} />
            <ul className="px-3 pb-3">
              {d.subtasks.length === 0 && <li className="px-2 pb-2 text-sm text-muted">No sub-tasks.</li>}
              {d.subtasks.map((s) => <li key={s.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2"><TaskStatusDot id={s.id} status={s.taskStatus} color={settings.task_statuses.items.find((x) => x.key === s.taskStatus)?.color ?? '#999'} canEdit={s.level >= 3} /><Link href={`/tasks/${s.id}`} className="text-sm text-ink hover:underline">{s.title}</Link></li>)}
            </ul>
          </Card>
          <Card><CardHeader title="Discussion" icon={<MessageSquare />} /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={canEdit} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card>
            <CardHeader title="Dependencies" icon={<Link2 />} subtitle="A task cannot be completed while work it depends on is unfinished." />
            <div className="px-4 pb-4"><Dependencies id={id} canEdit={canEdit} deps={d.deps} /></div>
          </Card>
          {(t.originId || t.deliverableId || t.milestoneId || t.projectTitle) && (
            <Card className="space-y-2 p-4 text-sm">
              {t.originId && t.originKind && <div className="flex items-center gap-2"><KindIcon kind={t.originKind} className="h-4 w-4 text-muted" /><span className="text-muted">From</span><Link href={resourceHref(t.originKind, t.originId)} className="truncate text-primary hover:underline">{t.originTitle}</Link></div>}
              {t.deliverableId && <div className="flex items-center gap-2"><KindIcon kind="deliverable" className="h-4 w-4 text-muted" /><span className="text-muted">Deliverable</span><Link href={`/deliverables/${t.deliverableId}`} className="truncate text-primary hover:underline">{t.deliverableTitle}</Link></div>}
              {t.milestoneId && <div className="flex items-center gap-2"><KindIcon kind="milestone" className="h-4 w-4 text-muted" /><span className="text-muted">Milestone</span><span className="truncate">{t.milestoneTitle}</span></div>}
              {t.projectTitle && <div className="flex items-center gap-2"><KindIcon kind="project" className="h-4 w-4 text-muted" /><span className="text-muted">Project</span><Link href={`/projects/${r.projectId}`} className="truncate text-primary hover:underline">{t.projectTitle}</Link></div>}
            </Card>
          )}
          <Card><CardHeader title="Related" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={canEdit} links={ctx.links} /></div></Card>
          <Card><CardHeader title="Activity" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
        </aside>
      </div>
    </div>
  );
}
