import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Waypoints, ArrowRight, MessagesSquare, ListChecks, History, Users, Target, Flag } from 'lucide-react';
import { requireUser, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { REQUEST_STATUS, REQUEST_TYPES } from '@/lib/labels';
import { getSettings } from '@/lib/settings';
import { ResourceToolbar, VisibilityBadge, LinksPanel, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed, DueLabel } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge, Avatar, DefList, LinkButton } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { NewTaskButton, TaskStatusDot } from '@/components/views/tasks-client';
import { TargetResponse, RequestWorkflow, AddRequestPeople } from '@/components/views/hub-client';
import { RichText } from '@/components/chat/rich';
import { fmtDay, fmtDateTime } from '@/lib/time';

const RESPONSE: Record<string, { label: string; tone: 'ochre' | 'primary' | 'success' | 'danger' }> = {
  pending: { label: 'Not answered yet', tone: 'ochre' }, accepted: { label: 'Accepted', tone: 'primary' }, responded: { label: 'Responded', tone: 'success' }, declined: { label: 'Declined', tone: 'danger' },
};
const FLOW: Record<string, string[]> = {
  open: ['in_progress', 'cancelled'], acknowledged: ['in_progress', 'awaiting_input', 'completed', 'cancelled'], in_progress: ['awaiting_input', 'completed', 'cancelled'],
  awaiting_input: ['in_progress', 'completed', 'cancelled'], responded: ['in_progress', 'completed'], completed: ['open'], declined: ['open'], cancelled: ['open'],
};

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'collab_request');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [x] = await tx<{ requestType: string; expectedContribution: string | null; priority: string; dueDate: string | null; requestStatus: string; outcome: string | null; channelId: string | null;
      closedAt: Date | null; requestingGroupId: string; requestingCode: string; requestingColor: string; requestingName: string; requestingSlug: string; channelVisible: boolean; messageCount: number }[]>`
      select c.request_type, c.expected_contribution, c.priority, c.due_date::text, c.request_status, c.outcome, c.channel_id, c.closed_at, c.requesting_group_id,
             g.code as requesting_code, g.color as requesting_color, g.name as requesting_name, g.slug as requesting_slug,
             (c.channel_id is not null and app.can_view(c.channel_id)) as channel_visible,
             (select count(*)::int from messages m where m.channel_id = c.channel_id and m.deleted_at is null) as message_count
        from collab_requests c join groups g on g.id = c.requesting_group_id where c.resource_id = ${id}`;
    const targets = await tx<{ groupId: string; code: string; name: string; color: string; responseStatus: string }[]>`
      select t.group_id, g.code, g.name, g.color, t.response_status from collab_request_targets t join groups g on g.id = t.group_id where t.request_id = ${id} order by g.sort_order`;
    const people = await tx<{ userId: string; name: string; side: string }[]>`
      select p.user_id, app.display_name(p.user_id) as name, p.side from collab_request_people p where p.request_id = ${id} order by p.side desc, 2`;
    const tasks = await tx<{ id: string; title: string; taskStatus: string; responsibleName: string | null; dueDate: string | null; level: number; groupCode: string | null; groupColor: string | null }[]>`
      select tr.id, tr.title, t.task_status, app.display_name(t.responsible_id) as responsible_name, t.due_date::text, app.resource_level(tr.id) as level, g.code as group_code, g.color as group_color
        from tasks t join resources tr on tr.id = t.resource_id left join groups g on g.id = tr.owner_group_id
       where tr.deleted_at is null and (t.origin_id = ${id} or exists (select 1 from resource_links l where l.from_id = ${id} and l.to_id = tr.id)) order by t.due_date nulls last`;
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, x, targets, people, tasks, ctx };
  });
  if (!d) notFound();
  const { r, x, ctx } = d;
  const st = REQUEST_STATUS[x.requestStatus];
  const coord = can(u, 'coordination.manage_requests');
  const requesterSide = coord || u.groups.some((g) => g.groupId === x.requestingGroupId && g.role !== 'observer');
  const myTargetIds = new Set(u.groups.filter((g) => g.role !== 'observer').map((g) => g.groupId));
  const closed = ['completed', 'declined', 'cancelled'].includes(x.requestStatus);
  const next = r.level >= 3 ? (FLOW[x.requestStatus] ?? []).filter((s) => requesterSide || !['completed', 'cancelled', 'open'].includes(s)) : [];
  const steps = ['open', 'acknowledged', 'in_progress', 'responded', 'completed'];
  const stepIdx = steps.indexOf(x.requestStatus === 'awaiting_input' ? 'in_progress' : x.requestStatus);
  const relatedOutput = ctx.links.find(l => l.direction === 'out' && l.kind === 'deliverable' && l.relation === 'Informs');
  const taskGroups = u.groups.filter((g) => g.role !== 'observer' && (g.groupId === x.requestingGroupId || d.targets.some((t) => t.groupId === g.groupId))).map((g) => ({ id: g.groupId, code: g.code, name: g.name }));

  return (
    <div className="mx-auto w-full">
      <GroupBand code={x.requestingCode} color={x.requestingColor} seed={id} />
      <nav className="mb-3 text-xs text-muted"><Link href="/hub" className="hover:text-ink"><Waypoints className="mr-1 inline h-3 w-3" />Cross-WG Hub</Link></nav>
      <header className="mb-6 animate-rise">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <Badge tone={st.tone}>{st.label}</Badge><Badge>{REQUEST_TYPES[x.requestType] ?? x.requestType}</Badge>
          {x.priority !== 'normal' && <Badge tone={x.priority === 'urgent' ? 'danger' : x.priority === 'high' ? 'ochre' : 'neutral'}><Flag className="h-3 w-3" />{x.priority}</Badge>}
          {x.dueDate && <DueLabel date={x.dueDate} done={closed} />}
          <VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
        </div>
        <h1 className="mt-2 font-display text-2xl leading-tight text-ink sm:text-3xl">{r.title}</h1>
        <div className="mt-3"><ResourceToolbar id={id} href={`/hub/requests/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="collab_request" sharing={ctx.sharing} /></div>
      </header>

      {/* Who asks whom */}
      <Card className="relative mb-5 overflow-hidden p-5 animate-rise" style={{ borderLeft: `3px solid ${x.requestingColor}` }}>
        <div className="relative grid grid-cols-1 items-center gap-4 md:grid-cols-[14rem_auto_1fr]">
          <div>
            <div className="text-[11px] font-medium text-muted">Asking</div>
            <div className="mt-1 flex items-center gap-2"><GroupTag code={x.requestingCode} color={x.requestingColor} href={`/wg/${x.requestingSlug}`} /><span className="truncate text-sm text-ink">{x.requestingName}</span></div>
          </div>
          <ArrowRight className="hidden h-6 w-6 text-muted md:block" aria-hidden />
          <ul className="space-y-2">
            {d.targets.map((t) => {
              const rs = RESPONSE[t.responseStatus];
              const mayAnswer = !closed && r.level >= 3 && (myTargetIds.has(t.groupId) || coord) && !u.isGuest;
              return (
                <li key={t.groupId} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface/80 px-3 py-2 backdrop-blur">
                  <GroupTag code={t.code} color={t.color} /><span className="min-w-0 flex-1 truncate text-sm text-ink">{t.name}</span>
                  <Badge tone={rs.tone}>{rs.label}</Badge>
                  {mayAnswer && <TargetResponse id={id} groupId={t.groupId} code={t.code} status={t.responseStatus} />}
                </li>
              );
            })}
          </ul>
        </div>
        {stepIdx >= 0 && (
          <ol className="relative mt-5 flex items-center gap-2" aria-label="Request progress">
            {steps.map((s, i) => (
              <li key={s} className="flex flex-1 items-center gap-2">
                <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-medium transition ${i <= stepIdx ? 'bg-primary text-primary-fg' : 'bg-surface-3 text-muted'}`}>{i + 1}</span>
                <span className={`hidden text-xs sm:inline ${i === stepIdx ? 'font-medium text-ink' : 'text-muted'}`}>{REQUEST_STATUS[s].label}</span>
                {i < steps.length - 1 && <span className={`h-px flex-1 origin-left animate-[grow-x_0.6s_ease-out] ${i < stepIdx ? 'bg-primary' : 'bg-line'}`} />}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          <Card className="p-6">
            {r.description && <><h2 className="mb-2 text-xs font-medium text-muted">Context</h2><div className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink"><RichText text={r.description} /></div></>}
            <h2 className={`mb-2 flex items-center gap-1.5 text-xs font-medium text-muted ${r.description ? 'mt-6' : ''}`}><Target className="h-3.5 w-3.5" />Expected contribution</h2>
            <div className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{x.expectedContribution ? <RichText text={x.expectedContribution} /> : <span className="text-muted">Not specified.</span>}</div>
            {x.outcome && <div className="mt-6 rounded-xl bg-success-soft p-4"><h2 className="mb-1 text-xs font-medium text-success">Outcome</h2><div className="whitespace-pre-wrap text-sm text-ink"><RichText text={x.outcome} /></div></div>}
          </Card>

          {next.length > 0 && <Card className="p-5"><h2 className="mb-3 text-sm font-medium text-ink">Next step</h2><RequestWorkflow id={id} next={next} />
            {!requesterSide && <p className="mt-3 text-xs text-muted">Only the requesting group or a coordinator can close or cancel this request.</p>}</Card>}

          {x.channelId && x.channelVisible && (
            <Link href={`/messages/${x.channelId}`} className="block">
              <Card hover className="flex items-center gap-4 p-4">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/15 text-accent"><MessagesSquare className="h-5 w-5" /></span>
                <div className="flex-1"><div className="font-medium text-ink">Request channel</div><div className="text-xs text-muted">{x.messageCount ? `${x.messageCount} message${x.messageCount === 1 ? '' : 's'} so far` : 'Start the conversation with the other group'}</div></div>
                <ArrowRight className="h-4 w-4 text-muted" />
              </Card>
            </Link>
          )}

          <Card>
            <CardHeader title="Follow-up tasks" icon={<ListChecks />} action={r.level >= 2 && !u.isGuest && taskGroups.length ? <NewTaskButton label="Add task" groups={taskGroups} defaultGroup={taskGroups.find((g) => g.id !== x.requestingGroupId)?.id ?? taskGroups[0].id} statuses={settings.task_statuses.items} priorities={settings.task_priorities.items} projects={[]} origin={{ id }} defaults={{ title: r.title.slice(0, 200), deliverableId: relatedOutput?.id }} /> : undefined} />
            <ul className="px-3 pb-3">
              {d.tasks.length === 0 && <li className="px-2 pb-2 text-sm text-muted">No tasks yet. Break the work down so each side knows who does what.</li>}
              {d.tasks.map((t) => <li key={t.id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2"><TaskStatusDot id={t.id} status={t.taskStatus} color={settings.task_statuses.items.find((s) => s.key === t.taskStatus)?.color ?? '#999'} canEdit={t.level >= 3} /><Link href={`/tasks/${t.id}`} className="flex-1 truncate text-sm text-ink hover:underline">{t.title}</Link><GroupTag code={t.groupCode} color={t.groupColor} /><span className="text-xs text-muted">{t.responsibleName}{t.dueDate && ` · ${fmtDay(t.dueDate)}`}</span></li>)}
            </ul>
          </Card>

          <Card><CardHeader title="Comments" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card>
            <CardHeader title="People" icon={<Users />} action={r.level >= 3 && !u.isGuest ? <AddRequestPeople id={id} /> : undefined} />
            <ul className="space-y-1 px-4 pb-4">
              {d.people.map((p) => <li key={`${p.userId}-${p.side}`} className="flex items-center gap-2 text-sm"><Avatar id={p.userId} name={p.name} size={24} /><Link href={`/people/${p.userId}`} className="flex-1 truncate text-ink hover:underline">{p.name}</Link><Badge tone={p.side === 'requester' ? 'accent' : 'info'}>{p.side === 'requester' ? 'asking' : 'helping'}</Badge></li>)}
            </ul>
          </Card>
          <Card className="p-4"><DefList items={[
            ['Requested by', d.people.find((p) => p.side === 'requester')?.name ?? '—'],
            ['Created', fmtDateTime(r.createdAt, u.timezone)],
            ['Needed by', x.dueDate ? fmtDay(x.dueDate) : '—'],
            ['Closed', x.closedAt ? fmtDateTime(x.closedAt, u.timezone) : '—'],
          ]} /></Card>
          <Card><CardHeader title="Linked items" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={r.level >= 3} links={ctx.links} /></div></Card>
          <Card><CardHeader title="History" icon={<History />} /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
          {!closed && requesterSide && <LinkButton href={`/hub?new=1`} variant="ghost" size="sm" className="w-full">Ask another group</LinkButton>}
        </aside>
      </div>
    </div>
  );
}
