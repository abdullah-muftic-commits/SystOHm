import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Target, CalendarDays, Flag, Activity, Pin, Megaphone, Waypoints, ListChecks, Users, FileText } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { groupBySlug, listMeetings, listActivity, listTasks, listAnnouncements, listRequests, REQUEST_STATUS } from '@/lib/queries';
import { Card, CardHeader, Progress, Stat, GroupTag, Avatar, EmptyState } from '@/components/ui';
import { MeetingItem, ActivityFeed, KindIcon, StatusBadge, TaskItem } from '@/components/items';
import { resourceHref } from '@/lib/utils';
import { fmtDay } from '@/lib/time';
import { deliverableProgress } from '@/lib/progress';

export default async function WgOverview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = await requireMember();
  const d = await asUser(u.id, async (tx) => {
    const g = await groupBySlug(tx, slug);
    if (!g) return null;
    const leaders = await tx<{ id: string; name: string; role: string; responsibilities: string | null }[]>`
      select m.user_id as id, app.display_name(m.user_id) as name, m.role::text, m.responsibilities from group_memberships m where m.group_id = ${g.id} and m.role in ('leader','co_leader') order by m.role`;
    const meetings = await listMeetings(tx, u.id, { groupId: g.id, from: new Date(), limit: 4 });
    const activity = await listActivity(tx, { groupId: g.id, limit: 10 });
    const tasks = await listTasks(tx, { groupId: g.id, limit: 200 });
    const pinned = await tx<{ id: string; kind: string; title: string }[]>`
      select id, kind::text, title from resources where pinned and deleted_at is null and (owner_group_id = ${g.id} or exists (select 1 from resource_groups rg where rg.resource_id = resources.id and rg.group_id = ${g.id})) order by updated_at desc limit 8`;
    const deliverables = await tx<{ id: string; code: string; title: string; dueDate: string | null; progressMethod: string; manualProgress: number | null; isOfficial: boolean }[]>`
      select r.id, d.code, r.title, d.due_date::text, d.progress_method, d.manual_progress, d.is_official
        from deliverables d join resources r on r.id = d.resource_id
       where r.deleted_at is null and (d.responsible_group_id = ${g.id} or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${g.id}))
       order by d.due_date nulls last`;
    const progress = await deliverableProgress(tx, deliverables.map((x) => x.id));
    const announcements = await listAnnouncements(tx, u.id, { groupId: g.id, limit: 2 });
    const requests = await listRequests(tx, u.id, { groupId: g.id, open: true, limit: 5 });
    const [counts] = await tx<{ docs: number; files: number; members: number; decisions: number }[]>`
      select (select count(*)::int from resources where owner_group_id = ${g.id} and kind = 'document' and deleted_at is null) as docs,
             (select count(*)::int from resources where owner_group_id = ${g.id} and kind = 'file' and deleted_at is null) as files,
             (select count(*)::int from group_memberships where group_id = ${g.id}) as members,
             (select count(*)::int from resources where owner_group_id = ${g.id} and kind = 'decision' and deleted_at is null) as decisions`;
    return { g, leaders, meetings, activity, tasks, pinned, deliverables, progress, announcements, requests, counts };
  });
  if (!d) notFound();
  const { g } = d;
  const open = d.tasks.filter((t) => t.taskStatus !== 'completed');
  const overdue = open.filter((t) => t.dueDate && t.dueDate < new Date().toISOString().slice(0, 10));
  const hiddenSet = new Set((g.settings as { hiddenSections?: string[] }).hiddenSections ?? []);
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        {(g.settings as { welcome?: string | null }).welcome && (
          <Card className="relative overflow-hidden p-5" style={{ borderLeft: `3px solid ${g.color}` }}>
            <div className="text-[11px] font-medium" style={{ color: `color-mix(in oklab, ${g.color} 45%, var(--text))` }}>From the group leaders</div>
            <p className="mt-1.5 whitespace-pre-wrap text-[15px] leading-relaxed text-ink">{(g.settings as { welcome?: string }).welcome}</p>
          </Card>
        )}
        <Card className="p-6">
          <h2 className="flex items-center gap-2 text-sm font-medium text-muted"><Target className="h-4 w-4" />Purpose</h2>
          <p className="mt-3 font-display text-lg leading-relaxed text-ink">{g.description ?? 'No description yet.'}</p>
          {g.objectives && <div className="mt-4 rounded-xl bg-surface-2/60 p-4 text-sm leading-relaxed text-ink-2 whitespace-pre-wrap"><b className="text-ink">Objectives. </b>{g.objectives}</div>}
          <div className="mt-5 grid grid-cols-2 overflow-hidden rounded-xl border border-line sm:grid-cols-4 [&>div]:rounded-none [&>div]:border-0 [&>div]:border-line [&>div:nth-child(odd)]:border-r sm:[&>div]:border-r sm:[&>div:last-child]:border-r-0 [&>div:nth-child(-n+2)]:border-b sm:[&>div:nth-child(-n+2)]:border-b-0">
            <Stat label="Open tasks" value={open.length} hint={overdue.length ? `${overdue.length} overdue` : 'none overdue'} tone={overdue.length ? 'danger' : undefined} />
            <Stat label="Documents" value={d.counts.docs} hint={`${d.counts.files} files`} />
            <Stat label="Members" value={d.counts.members} />
            <Stat label="Decisions" value={d.counts.decisions} />
          </div>
        </Card>
        {d.pinned.length > 0 && (
          <Card>
            <CardHeader title="Pinned" icon={<Pin />} />
            <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
              {d.pinned.map((p) => (
                <Link key={p.id} href={resourceHref(p.kind, p.id)} className="card-hover flex items-center gap-3 rounded-xl border border-line bg-surface p-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg" style={{ background: `color-mix(in oklab, ${g.color} 14%, transparent)`, color: g.color }}><KindIcon kind={p.kind} /></span>
                  <span className="truncate text-sm font-medium text-ink">{p.title}</span>
                </Link>
              ))}
            </div>
          </Card>
        )}
        {!hiddenSet.has('deliverables') && (<Card>
          <CardHeader title="Deliverables" icon={<Flag />} subtitle="Progress is calculated from linked tasks or milestones — see each deliverable for the method." action={<Link href={`/wg/${g.slug}/deliverables`} className="text-xs text-primary hover:underline">All</Link>} />
          <div className="space-y-3 px-5 pb-5">
            {d.deliverables.length === 0 && <p className="text-sm text-muted">No deliverables configured for this group yet.</p>}
            {d.deliverables.map((x) => (
              <Link key={x.id} href={`/deliverables/${x.id}`} className="block rounded-xl p-2 -mx-2 hover:bg-surface-2">
                <div className="flex items-center justify-between gap-3 text-sm"><span className="truncate"><b className="text-ink">{x.code}</b> <span className="text-ink-2">{x.title}</span></span><span className="shrink-0 text-xs text-muted">Due {fmtDay(x.dueDate)}</span></div>
                <div className="mt-2 flex items-center gap-3"><Progress value={d.progress[x.id]?.percent ?? 0} /><span className="w-10 text-right text-xs font-medium text-ink-2">{d.progress[x.id]?.percent ?? 0}%</span></div>
              </Link>
            ))}
          </div>
        </Card>)}
        {!hiddenSet.has('tasks') && (<Card>
          <CardHeader title="Open tasks" icon={<ListChecks />} action={<Link href={`/wg/${g.slug}/tasks`} className="text-xs text-primary hover:underline">Board</Link>} />
          <div className="px-2 pb-3">{open.length ? open.slice(0, 6).map((t) => <TaskItem key={t.id} t={t} showGroup={false} />) : <EmptyState className="mx-3 mb-2" title="No open tasks" />}</div>
        </Card>)}
        {!hiddenSet.has('activity') && (<Card>
          <CardHeader title="Recent developments" icon={<Activity />} action={<Link href={`/wg/${g.slug}/activity`} className="text-xs text-primary hover:underline">History</Link>} />
          <div className="px-2 pb-3"><ActivityFeed items={d.activity} tz={u.timezone} /></div>
        </Card>)}
      </div>
      <div className="min-w-0 space-y-5">
        <Card>
          <CardHeader title="Leadership" icon={<Users />} action={<Link href={`/wg/${g.slug}/members`} className="text-xs text-primary hover:underline">Members</Link>} />
          <ul className="space-y-1 px-3 pb-3">
            {d.leaders.map((l) => (
              <li key={l.id}><Link href={`/people/${l.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
                <Avatar id={l.id} name={l.name} size={36} /><span><span className="block text-sm font-medium text-ink">{l.name}</span><span className="text-xs text-muted">{l.role === 'leader' ? 'Working Group Leader' : 'Co-Leader'}</span></span>
              </Link></li>
            ))}
          </ul>
        </Card>
        {!hiddenSet.has('meetings') && (<Card>
          <CardHeader title="Upcoming" icon={<CalendarDays />} action={<Link href={`/wg/${g.slug}/meetings`} className="text-xs text-primary hover:underline">Meetings</Link>} />
          <div className="px-2 pb-3">{d.meetings.length ? d.meetings.map((m) => <MeetingItem key={m.id} m={m} tz={u.timezone} />) : <p className="px-3 pb-2 text-sm text-muted">No upcoming meetings.</p>}</div>
        </Card>)}
        {!hiddenSet.has('announcements') && (<Card>
          <CardHeader title="Announcements" icon={<Megaphone />} />
          <div className="space-y-2 px-4 pb-4">
            {d.announcements.length === 0 && <p className="text-sm text-muted">No announcements.</p>}
            {d.announcements.map((a) => <Link key={a.id} href={`/announcements/${a.id}`} className="block rounded-xl border border-line p-3 hover:bg-surface-2"><div className="text-sm font-medium text-ink">{a.title}</div><p className="mt-1 line-clamp-2 text-xs text-muted">{a.body}</p></Link>)}
          </div>
        </Card>)}
        <Card>
          <CardHeader title="Cross-WG requests" icon={<Waypoints />} action={<Link href={`/hub/requests/new?from=${g.id}`} className="text-xs text-primary hover:underline">New request</Link>} />
          <div className="px-2 pb-3">
            {d.requests.length === 0 && <p className="px-3 pb-2 text-sm text-muted">No open requests.</p>}
            {d.requests.map((r) => (
              <Link key={r.id} href={`/hub/requests/${r.id}`} className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-surface-2">
                <GroupTag code={r.requestingCode} color={r.requestingColor} /><span className="min-w-0 flex-1 truncate text-sm">{r.title}</span><StatusBadge status={r.requestStatus} map={REQUEST_STATUS} />
              </Link>
            ))}
          </div>
        </Card>
        <Card className="p-4">
          <Link href={`/wg/${g.slug}/documents`} className="flex items-center gap-2 text-sm text-primary hover:underline"><FileText className="h-4 w-4" />Browse group documents</Link>
        </Card>
      </div>
    </div>
  );
}
