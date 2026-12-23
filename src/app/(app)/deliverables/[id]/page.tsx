import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Flag, ShieldCheck, ListChecks, Award, Milestone as MilestoneIcon } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadItemDependencies } from '@/lib/coordination';
import { DependenciesPanel } from '@/components/dependencies-panel';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { deliverableProgress } from '@/lib/progress';
import { listTasks } from '@/lib/queries';
import { getSettings } from '@/lib/settings';
import { ResourceToolbar, LinksPanel, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed, TaskItem } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge, Avatar, Progress, DefList, Notice } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { NewTaskButton } from '@/components/views/tasks-client';
import { DeliverableEditor, ContributorEditor } from './client';
import { fmtDay, daysUntil } from '@/lib/time';

export default async function DeliverablePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'deliverable');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [x] = await tx<{ code: string; dueDate: string | null; progressMethod: string; manualProgress: number | null; isOfficial: boolean; officialSource: string | null; responsibleId: string | null; responsibleName: string | null;
      periodId: string | null; periodCode: string | null; periodName: string | null; finalOutputId: string | null; finalOutputTitle: string | null; finalOutputKind: string | null }[]>`
      select d.code, d.due_date::text, d.progress_method, d.manual_progress, d.is_official, d.official_source, d.responsible_user_id as responsible_id, app.display_name(d.responsible_user_id) as responsible_name,
             d.grant_period_id as period_id, gp.code as period_code, gp.name as period_name,
             case when app.can_view(d.final_output_id) then d.final_output_id end as final_output_id, case when app.can_view(d.final_output_id) then fo.title end as final_output_title, fo.kind::text as final_output_kind
        from deliverables d left join grant_periods gp on gp.id = d.grant_period_id left join resources fo on fo.id = d.final_output_id where d.resource_id = ${id}`;
    const progress = (await deliverableProgress(tx, [id]))[id];
    const tasks = await listTasks(tx, { deliverableId: id, includeDone: true });
    const milestones = await tx<{ id: string; title: string; dueDate: string; achievedAt: Date | null }[]>`select r.id, r.title, m.due_date::text, m.achieved_at from milestones m join resources r on r.id = m.resource_id where m.deliverable_id = ${id} and r.deleted_at is null order by m.due_date`;
    const contributors = await tx<{ userId: string; name: string; creditRoles: string[] }[]>`select user_id, app.display_name(user_id) as name, credit_roles from deliverable_contributors where deliverable_id = ${id} order by 2`;
    const periods = await tx<{ id: string; code: string }[]>`select id, code from grant_periods order by starts_on`;
    const outputs = await tx<{ id: string; title: string }[]>`select id, title from resources where kind in ('document','file') and deleted_at is null and (owner_group_id = ${r.ownerGroupId} or ${r.ownerGroupId}::uuid is null) order by updated_at desc limit 100`;
    const ctx = await loadResourceContext(tx, u.id, r);
    // Each resource is joined under the viewer's own row-level permissions.
    const outcomes = await tx<{ id: string; title: string; outcome: string; sources: { id: string; title: string; version: string | null; relation: string }[] }[]>`
      select r.id, r.title, c.outcome, coalesce((
        select json_agg(json_build_object('id', src.id, 'title', src.title, 'version', dv.id, 'relation', ref.relation))
        from resource_links ref join resources src on src.id = ref.to_id and src.deleted_at is null
        left join document_versions dv on dv.resource_id = src.id and ref.relation = 'Evidence v' || dv.version_number
        where ref.from_id = r.id and ((ref.relation = 'Decision' and src.kind = 'decision') or dv.id is not null)
      ), '[]') as sources
      from resource_links l join collab_requests c on c.resource_id = l.from_id
      join resources r on r.id = l.from_id and r.deleted_at is null
      where l.to_id = ${id} and l.relation = 'Informs' and c.request_status = 'completed' and c.outcome is not null
      order by c.closed_at desc`;
    const deps = await loadItemDependencies(tx, id);
    return { r, x, progress, tasks, milestones, contributors, periods, outputs, ctx, outcomes, deps };
  });
  if (!d) notFound();
  const { r, x, ctx, progress } = d;
  const days = daysUntil(x.dueDate);
  const canEdit = r.level >= 3;
  return (
    <div className="mx-auto w-full">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 text-xs text-muted"><Link href="/deliverables" className="hover:text-ink">Work plan</Link></nav>
      <header className="mb-6 animate-rise">
        <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-mono font-medium text-muted">{x.code}</span><GroupTag code={r.groupCode} color={r.groupColor} />
          {x.isOfficial ? <Badge tone="primary"><ShieldCheck className="h-3 w-3" />Official deliverable</Badge> : <Badge tone="ochre">Internal output — not an official COST deliverable</Badge>}
          {x.periodCode && <Badge>{x.periodCode}</Badge>}<Badge tone={r.status === 'approved' ? 'success' : r.status === 'submitted' ? 'info' : 'neutral'}>{r.status}</Badge></div>
        <h1 className="mt-2 flex items-start gap-3 font-display text-2xl leading-tight text-ink sm:text-3xl">{r.title}</h1>
        <div className="mt-3"><ResourceToolbar id={id} href={`/deliverables/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="deliverable" sharing={ctx.sharing} /></div>
      </header>
      {x.isOfficial && x.officialSource && <Notice className="mb-4" title="Official source">{x.officialSource}</Notice>}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <Card className="p-6">
            <div className="flex flex-wrap items-end gap-6">
              <div><p className="text-xs text-muted">Progress</p><p className="font-display text-4xl text-ink">{progress.percent}%</p></div>
              <div className="min-w-48 flex-1"><Progress value={progress.percent} tone={progress.percent >= 100 ? 'success' : 'accent'} /><p className="mt-1.5 text-xs text-muted">Basis: {progress.basis}</p></div>
              <div className="text-right"><p className="text-xs text-muted">Due</p><p className="font-medium text-ink">{x.dueDate ? fmtDay(x.dueDate) : '—'}</p>{days !== null && r.status !== 'approved' && <p className={days < 0 ? 'text-xs text-danger' : 'text-xs text-muted'}>{days < 0 ? `${-days} days overdue` : `${days} days left`}</p>}</div>
            </div>
            {r.description && <p className="mt-5 whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{r.description}</p>}
          </Card>
          {canEdit && <DeliverableEditor id={id} values={{ description: r.description, dueDate: x.dueDate, method: x.progressMethod, manual: x.manualProgress, periodId: x.periodId, status: r.status, finalOutputId: x.finalOutputId, responsible: x.responsibleId ? { id: x.responsibleId, name: x.responsibleName ?? '' } : null }} periods={d.periods} outputs={d.outputs} />}
          <Card>
            <CardHeader title="Contributing tasks" icon={<ListChecks />} action={r.level >= 2 && !u.isGuest ? <NewTaskButton label="Add task" groups={u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={r.ownerGroupId} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items} projects={[]} defaults={{ deliverableId: id }} /> : undefined} />
            <div className="px-2 pb-3">{d.tasks.length === 0 ? <p className="px-3 pb-2 text-sm text-muted">No tasks linked yet. Progress by tasks needs at least one.</p> : d.tasks.map((t) => <TaskItem key={t.id} t={t} />)}</div>
          </Card>
          <Card>
            <CardHeader title="Milestones" icon={<MilestoneIcon />} />
            <ul className="px-3 pb-3">{d.milestones.length === 0 ? <li className="px-2 pb-2 text-sm text-muted">No milestones linked.</li> : d.milestones.map((m) => <li key={m.id}><Link href={`/deliverables/milestones/${m.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"><span className={`h-3 w-3 rotate-45 border-2 border-primary ${m.achievedAt ? 'bg-primary' : ''}`} /><span className="flex-1">{m.title}</span><span className="text-xs text-muted">{fmtDay(m.dueDate)}</span></Link></li>)}</ul>
          </Card>
          {d.outcomes.length > 0 && <Card><CardHeader title="Collaboration outcomes" />
            <ul className="divide-y divide-line px-5 pb-4">{d.outcomes.map(o => <li key={o.id} className="space-y-2 py-3 text-sm">
              <Link href={'/hub/requests/' + o.id} className="font-medium text-primary hover:underline">{o.title}</Link>
              <p className="whitespace-pre-wrap">{o.outcome}</p>
              {o.sources.map(src => <Link key={src.id + src.relation} className="block text-primary underline"
                href={src.version ? '/docs/' + src.id + '/versions?view=' + src.version : '/decisions/' + src.id}>
                {src.relation} · {src.title}
              </Link>)}
            </li>)}</ul>
          </Card>}
          <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={canEdit} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card className="p-4"><DefList items={[['Responsible group', r.groupName ?? '—'], ['Responsible person', x.responsibleName ?? '—'], ['Grant period', x.periodName ?? '—'],
            ['Final output', x.finalOutputId ? <Link key="o" href={`/r/${x.finalOutputId}`} className="text-primary hover:underline">{x.finalOutputTitle}</Link> : 'Not yet linked']]} /></Card>
          <Card>
            <CardHeader title="Contributors" icon={<Award />} subtitle="Recorded with CRediT roles. No rankings." />
            <ul className="space-y-1.5 px-4 pb-3">{d.contributors.map((c) => <li key={c.userId} className="flex items-start gap-2 text-sm"><Avatar id={c.userId} name={c.name} size={24} /><span><Link href={`/people/${c.userId}`} className="text-ink hover:underline">{c.name}</Link><span className="block text-[11px] text-muted">{c.creditRoles.join(' · ')}</span></span></li>)}
              {d.contributors.length === 0 && <li className="text-sm text-muted">No contributors recorded.</li>}</ul>
            {canEdit && <div className="px-4 pb-4"><ContributorEditor id={id} /></div>}
          </Card>
          <Card><CardHeader title="Dependencies" subtitle="What this waits on, and what waits on it." /><div className="px-3 pb-4"><DependenciesPanel id={id} canEdit={canEdit} deps={d.deps} /></div></Card>
          <Card><CardHeader title="Related" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={canEdit} links={ctx.links} /></div></Card>
          <Card><CardHeader title="History" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
        </aside>
      </div>
    </div>
  );
}
