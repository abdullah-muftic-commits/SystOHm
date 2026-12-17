import Link from 'next/link';
import {
  Radar, AlertTriangle, Clock, CalendarDays, Gavel, FileClock, Flag, GitPullRequestArrow, Megaphone, MessageSquare, FileBarChart, Network, Activity,
  ShieldCheck, Eye, ArrowRight, Link2, Users, Copy, Timer, CircleSlash, Filter,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadGroupStatus, loadDeadlines, loadSignals, loadFeed, loadDependencyMap, type Signal, type Dated, type GroupStatus } from '@/lib/coordination';
import { listRequests } from '@/lib/queries';
import { REQUEST_STATUS } from '@/lib/labels';
import { resourceHref, cn } from '@/lib/utils';
import { ago, fmtDateTime } from '@/lib/time';
import { getSettings } from '@/lib/settings';
import { Card, CardHeader, PageHeader, GroupTag, Badge, Notice, Tabs, Progress, EmptyState, Select, Input, LinkButton, btn } from '@/components/ui';
import { ActivityFeed, KindIcon } from '@/components/items';
import { DependencyMap } from '@/components/views/dependency-map';
import { openDirect } from '@/app/(app)/messages/actions';
import { ActionForm, SubmitButton } from '@/components/ui-client';

export const metadata = { title: 'Coordination centre' };

const SIGNAL_ICON: Record<Signal['kind'], LucideIcon> = { overdue: Clock, request: GitPullRequestArrow, dependency: Link2, quiet: MessageSquare, deliverable: Flag, review: FileClock, duplicate: Copy };
const SEV: Record<Signal['severity'], string> = { high: 'bg-danger', medium: 'bg-accent', low: 'bg-ochre' };
const UUID = /^[0-9a-f-]{36}$/;

export default async function CoordinationPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  if (!can(u, 'coordination.dashboard')) {
    return (
      <div className="mx-auto max-w-2xl pt-10">
        <EmptyState icon={<ShieldCheck className="h-8 w-8" />} title="The coordination centre is for authorised coordinators">
          It is available to the Chair, Vice-Chair and Action-wide Coordinators. If you need it for your role, ask a platform administrator.
        </EmptyState>
      </div>
    );
  }
  const tab = ['activity', 'map'].includes(sp.tab ?? '') ? sp.tab! : 'overview';
  const tabs = [
    { key: 'overview', href: '/coordination', label: <><Radar className="h-4 w-4" />Overview</> },
    { key: 'activity', href: '/coordination?tab=activity', label: <><Activity className="h-4 w-4" />Activity feed</> },
    { key: 'map', href: '/coordination?tab=map', label: <><Network className="h-4 w-4" />Dependency map</> },
  ];

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader eyebrow="Action-wide" icon={<Radar className="h-7 w-7 text-accent" />} title="Coordination centre"
        subtitle="Where the four Working Groups stand, what is due, and where work or conversation is getting stuck."
        actions={<div className="flex gap-2">
          {can(u, 'coordination.manage_requests') && <LinkButton href="/hub?new=1"><GitPullRequestArrow className="h-4 w-4" />New request</LinkButton>}
          {can(u, 'coordination.reports') && <LinkButton href="/coordination/report" variant="primary"><FileBarChart className="h-4 w-4" />Reports</LinkButton>}
        </div>} />
      <AccessNote u={u} />
      <Tabs items={tabs} active={tab} />
      {tab === 'overview' && <Overview userId={u.id} tz={u.timezone} expanded={sp.show === 'all'} />}
      {tab === 'activity' && <Feed userId={u.id} tz={u.timezone} sp={sp} />}
      {tab === 'map' && <MapTab userId={u.id} />}
    </div>
  );
}

async function AccessNote({ u }: { u: Awaited<ReturnType<typeof requireMember>> }) {
  const coord = u.coordinatorAccess;
  const codes = coord.length ? new Map((await asUser(u.id, (tx) => tx<{ id: string; code: string; color: string }[]>`select id, code, color from groups where id = any(${coord.map((c) => c.groupId)}::uuid[])`)).map((g) => [g.id, g])) : new Map();
  return (
    <div className="mb-5 flex flex-col gap-1.5 rounded-xl border border-line bg-surface-2/50 px-4 py-3 text-xs text-muted animate-fade-in sm:flex-row sm:items-center sm:gap-4">
      <div className="flex flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
        <Eye className="h-3.5 w-3.5 shrink-0" />
        {coord.length > 0 ? (
          <>
            <span>Your coordinator access:</span>
            {coord.map((c) => {
              const g = codes.get(c.groupId);
              return <span key={c.groupId} className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5"><GroupTag code={g?.code} color={g?.color} />
                <span className={c.level === 'full' ? 'text-success' : ''}>{c.level === 'full' ? 'full' : 'read-only'}</span>{c.includeInternal && <span>· internal</span>}</span>;
            })}
          </>
        ) : (
          <span>You see operational records (tasks, meetings, deliverables, decisions, requests) of every group. Documents and conversations remain private to their groups.</span>
        )}
      </div>
      <span className="shrink-0">Communication shows message volumes only, never content.</span>
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------- Overview */
async function Overview({ userId, tz, expanded }: { userId: string; tz: string; expanded: boolean }) {
  const d = await asUser(userId, async (tx) => {
    const groups = await loadGroupStatus(tx);
    const [deadlines, signals, requests, decisions, meetings, awaiting, review, updates] = await Promise.all([
      loadDeadlines(tx, 30),
      loadSignals(tx, groups),
      listRequests(tx, userId, { open: true, limit: 8 }),
      tx<{ id: string; title: string; decidedOn: Date | null; code: string | null; color: string | null; type: string }[]>`
        select r.id, r.title, d.decided_on, g.code, g.color, d.decision_type as type from decisions d join resources r on r.id = d.resource_id and r.deleted_at is null
          left join groups g on g.id = coalesce(d.proposed_by_group, r.owner_group_id)
         where d.decision_status = 'approved' order by d.decided_on desc nulls last limit 6`,
      tx<{ id: string; title: string; startsAt: Date; code: string | null; color: string | null; type: string; location: string | null }[]>`
        select r.id, r.title, m.starts_at, g.code, g.color, m.meeting_type as type, m.location from meetings m join resources r on r.id = m.resource_id and r.deleted_at is null
          left join groups g on g.id = r.owner_group_id where m.starts_at > now() and m.meeting_status <> 'cancelled' order by m.starts_at limit 6`,
      tx<{ id: string; kind: string; title: string; status: string; since: Date; code: string | null; color: string | null; who: string | null }[]>`
        select * from (
          select r.id, r.kind::text, r.title, r.status, coalesce(dc.review_requested_at, r.updated_at) as since, g.code, g.color, app.display_name(dc.review_requested_by) as who
            from resources r left join documents dc on dc.resource_id = r.id left join groups g on g.id = r.owner_group_id
           where r.deleted_at is null and r.kind in ('document','file','map') and r.status = 'under_review'
          union all
          select r.id, 'task', r.title, t.task_status, r.updated_at, g.code, g.color, app.display_name(t.responsible_id)
            from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
           where t.task_status = 'awaiting_input'
        ) x order by since limit 8`,
      tx<{ id: string; code: string; title: string; status: string; gcode: string | null; gcolor: string | null; due: Date | null; tasksInReview: number }[]>`
        select r.id, d.code, r.title, r.status, g.code as gcode, g.color as gcolor, d.due_date::timestamptz as due,
               (select count(*)::int from tasks t join resources tr on tr.id = t.resource_id and tr.deleted_at is null where t.deliverable_id = d.resource_id and t.task_status = 'under_review') as tasks_in_review
          from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null left join groups g on g.id = d.responsible_group_id
         where r.status in ('under_review','submitted') or exists (select 1 from tasks t where t.deliverable_id = d.resource_id and t.task_status = 'under_review')
         order by d.due_date nulls last limit 6`,
      tx<{ id: string; title: string; publishedAt: Date; code: string | null; color: string | null }[]>`
        select r.id, r.title, a.published_at, g.code, g.color from announcements a join resources r on r.id = a.resource_id and r.deleted_at is null
          left join groups g on g.id = r.owner_group_id where a.published_at is not null and a.published_at > now() - interval '45 days'
         order by a.published_at desc limit 6`,
    ]);
    return { groups, deadlines, signals, requests, decisions, meetings, awaiting, review, updates };
  });
  const wgs = d.groups.filter((g) => g.kind === 'wg');
  const others = d.groups.filter((g) => g.kind !== 'wg');
  const maxWeek = Math.max(1, ...d.groups.flatMap((g) => g.weekly));
  // Administrators choose which panels appear (Admin → Appearance → Dashboards).
  const widgets = (await getSettings()).dashboards.coordinationWidgets;
  const on = (k: string) => widgets.includes(k);

  return (
    <div className="space-y-6">
      {(on('stuck') || on('deadlines')) && <div className={on('stuck') && on('deadlines') ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]' : 'grid items-start gap-6'}>
        {on('stuck') && <Card className="overflow-hidden">
          <CardHeader icon={<AlertTriangle className="text-accent" />} title="Needs follow-up" subtitle="Blocked dependencies, unanswered requests, overdue work and quiet discussions — with the people to contact." />
          {d.signals.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Nothing looks stuck right now.</p> : (
            <ul className="divide-y divide-line">
              {d.signals.slice(0, 10).map((s) => <SignalRow key={s.key} s={s} />)}
            </ul>
          )}
        </Card>}
        {on('deadlines') && <div className="space-y-6">
          <Card id="overdue" className="scroll-mt-20">
            <CardHeader icon={<Clock className="text-danger" />} title="Overdue" subtitle="Past their due date and not finished." action={<Badge tone={d.deadlines.overdue.length ? 'danger' : 'success'}>{d.deadlines.overdue.length}</Badge>} />
            <DatedList items={expanded ? d.deadlines.overdue : d.deadlines.overdue.slice(0, 6)} empty="Nothing is overdue." overdue />
            {d.deadlines.overdue.length > 6 && <Link className="block px-5 pb-4 text-sm font-semibold text-primary" href={expanded ? "/coordination#overdue" : "/coordination?show=all#overdue"}>{expanded ? "Show fewer" : "View all overdue items →"}</Link>}
          </Card>
          <Card>
            <CardHeader icon={<Timer className="text-ochre" />} title="Due in the next 30 days" />
            <DatedList items={d.deadlines.upcoming.slice(0, 7)} empty="No deadlines in the next 30 days." />
          </Card>
        </div>}
      </div>}

      {on('groups') && <section aria-label="Working Group status" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {wgs.map((g, i) => <GroupCard key={g.id} g={g} max={maxWeek} delay={i * 60} tz={tz} />)}
      </section>}
      {on('groups') && others.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {others.map((g) => (
            <Link key={g.id} href={`/wg/${g.slug}`} className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-muted transition hover:border-line-strong">
              <GroupTag code={g.code} color={g.color} /><span>{g.openTasks} open tasks</span>{g.overdueTasks > 0 && <span className="text-danger">{g.overdueTasks} overdue</span>}
              {g.nextMeeting && <span>Next meeting {ago(g.nextMeeting.startsAt)}</span>}
            </Link>
          ))}
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        {on('requests') && <Card>
          <CardHeader icon={<GitPullRequestArrow className="text-accent" />} title="Pending cross-WG requests" action={<Link href="/hub?tab=all" className="text-xs text-primary hover:underline">Hub</Link>} />
          {d.requests.length === 0 ? <Empty>No open requests.</Empty> : (
            <ul className="space-y-1 px-3 pb-3">
              {d.requests.map((r) => (
                <li key={r.id}><Link href={`/hub/requests/${r.id}`} className="block rounded-lg px-2 py-2 transition hover:bg-surface-2">
                  <div className="flex items-center gap-1.5 text-xs"><GroupTag code={r.requestingCode} color={r.requestingColor} /><ArrowRight className="h-3 w-3 text-muted" />
                    {r.targets.map((t) => <GroupTag key={t.id} code={t.code} color={t.color} className={t.status === 'pending' ? 'opacity-60' : ''} />)}
                    <Badge tone={REQUEST_STATUS[r.requestStatus]?.tone} className="ml-auto">{REQUEST_STATUS[r.requestStatus]?.label}</Badge></div>
                  <div className="mt-1 truncate text-sm text-ink">{r.title}</div>
                  <div className="text-xs text-muted">opened {ago(r.createdAt)}{r.dueDate ? ` · due ${r.dueDate}` : ''}</div>
                </Link></li>
              ))}
            </ul>
          )}
        </Card>}
        {on('reviews') && <Card>
          <CardHeader icon={<Flag className="text-[#B4536B]" />} title="Deliverables requiring review" />
          {d.review.length === 0 ? <Empty>No deliverables are waiting for review.</Empty> : (
            <ul className="space-y-1 px-3 pb-3">{d.review.map((r) => (
              <li key={r.id}><Link href={`/deliverables/${r.id}`} className="flex items-start gap-2 rounded-lg px-2 py-2 hover:bg-surface-2">
                <GroupTag code={r.gcode} color={r.gcolor} /><span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{r.code} · {r.title}</span>
                  <span className="text-xs text-muted">{r.status === 'under_review' ? 'Under review' : r.status === 'submitted' ? 'Submitted' : ''}{r.tasksInReview ? `${r.status === 'working' ? '' : ' · '}${r.tasksInReview} task${r.tasksInReview === 1 ? '' : 's'} in review` : ''}</span></span>
              </Link></li>
            ))}</ul>
          )}
          <div className="border-t border-line">
            <CardHeader icon={<FileClock className="text-primary" />} title="Documents awaiting input" />
            {d.awaiting.length === 0 ? <Empty>Nothing is waiting for input.</Empty> : (
              <ul className="space-y-1 px-3 pb-3">{d.awaiting.map((r) => (
                <li key={r.id}><Link href={resourceHref(r.kind, r.id)} className="flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  <KindIcon kind={r.kind} className="mt-0.5 h-4 w-4 text-muted" /><span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{r.title}</span>
                    <span className="text-xs text-muted">{r.status === 'awaiting_input' ? 'Task awaiting input' : 'Under review'} · {ago(r.since)}{r.who ? ` · ${r.who}` : ''}</span></span>
                  <GroupTag code={r.code} color={r.color} />
                </Link></li>
              ))}</ul>
            )}
          </div>
        </Card>}
        {(on('meetings') || on('decisions')) && <div className="space-y-6">
          {on('meetings') && <Card>
            <CardHeader icon={<CalendarDays className="text-primary" />} title="Upcoming meetings" action={<Link href="/calendar" className="text-xs text-primary hover:underline">Calendar</Link>} />
            {d.meetings.length === 0 ? <Empty>No meetings scheduled.</Empty> : (
              <ul className="space-y-0.5 px-3 pb-3">{d.meetings.map((m) => (
                <li key={m.id}><Link href={`/meetings/${m.id}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  <span className="grid w-11 shrink-0 place-items-center rounded-lg border border-line bg-surface-2/60 py-1 text-center leading-none">
                    <span className="text-[10px] uppercase text-muted">{fmtDateTime(m.startsAt, tz, 'MMM')}</span><span className="font-display text-base font-semibold text-ink">{fmtDateTime(m.startsAt, tz, 'd')}</span></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{m.title}</span><span className="text-xs text-muted">{fmtDateTime(m.startsAt, tz, 'EEE HH:mm')}{m.location ? ` · ${m.location}` : ''}</span></span>
                  <GroupTag code={m.code} color={m.color} />
                </Link></li>
              ))}</ul>
            )}
          </Card>}
          {on('decisions') && <Card>
            <CardHeader icon={<Gavel className="text-success" />} title="Recently approved decisions" action={<Link href="/decisions" className="text-xs text-primary hover:underline">Register</Link>} />
            {d.decisions.length === 0 ? <Empty>No approved decisions yet.</Empty> : (
              <ul className="space-y-0.5 px-3 pb-3">{d.decisions.map((x) => (
                <li key={x.id}><Link href={`/decisions/${x.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
                  <GroupTag code={x.code} color={x.color} /><span className="min-w-0 flex-1 truncate text-sm text-ink">{x.title}</span>
                  <span className="text-xs text-muted">{x.decidedOn ? new Date(x.decidedOn).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''}</span>
                </Link></li>
              ))}</ul>
            )}
          </Card>}
        </div>}
      </div>

      {on('updates') && <Card>
        <CardHeader icon={<Megaphone className="text-accent" />} title="Recent Working Group updates" subtitle="Announcements from the last six weeks." />
        {d.updates.length === 0 ? <Empty>No recent updates.</Empty> : (
          <ul className="grid gap-2 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">{d.updates.map((a) => (
            <li key={a.id}><Link href={`/announcements/${a.id}`} className="block h-full rounded-xl border border-line p-3 transition hover:border-line-strong hover:shadow-sm">
              <div className="mb-1 flex items-center gap-2 text-xs text-muted"><GroupTag code={a.code ?? 'Action'} color={a.color} />{ago(a.publishedAt)}</div>
              <div className="line-clamp-2 text-sm font-medium text-ink">{a.title}</div>
            </Link></li>
          ))}</ul>
        )}
      </Card>}
    </div>
  );
}

function GroupCard({ g, max, delay, tz }: { g: GroupStatus; max: number; delay: number; tz: string }) {
  const health = g.overdueTasks >= 3 ? 'danger' : g.overdueTasks > 0 || (g.incomingOpen > 2) ? 'ochre' : 'success';
  const healthLabel = { danger: 'Needs attention', ochre: 'Watch', success: 'On track' }[health];
  const w = 96, h = 30, n = Math.max(1, g.weekly.length - 1);
  const pts = g.weekly.map((v, i) => `${(i / n) * w},${h - 3 - (v / max) * (h - 8)}`).join(' ');
  return (
    <Card hover className="relative overflow-hidden animate-rise" style={{ animationDelay: `${delay}ms` }}>
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: g.color }} />
      <div className="p-5">
        <div className="mb-3 flex items-start justify-between gap-2">
          <Link href={`/wg/${g.slug}`} className="group min-w-0">
            <GroupTag code={g.code} color={g.color} />
            <div className="mt-1.5 line-clamp-2 text-sm font-semibold leading-snug text-ink group-hover:text-primary">{g.name}</div>
          </Link>
          <Badge tone={health} className="shrink-0">{healthLabel}</Badge>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          <Metric label="Open tasks" value={g.openTasks} />
          <Metric label="Overdue" value={g.overdueTasks} tone={g.overdueTasks ? 'text-danger' : undefined} />
          <Metric label="Done · 30d" value={g.completedTasks30} tone={g.completedTasks30 ? 'text-success' : undefined} />
        </dl>
        <div className="mt-4">
          <div className="mb-1 flex justify-between text-xs text-muted"><span>{g.deliverables} deliverable{g.deliverables === 1 ? '' : 's'}</span><span>{g.avgProgress == null ? '—' : `${g.avgProgress}% average`}</span></div>
          <Progress value={g.avgProgress ?? 0} tone="accent" />
        </div>
        <div className="mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0 text-xs text-muted">
            <div className="flex items-center gap-1 whitespace-nowrap font-medium text-ink-2"><MessageSquare className="h-3 w-3" />Discussion</div>
            <div className="mt-0.5 whitespace-nowrap">{g.lastMessageAt ? `last ${ago(g.lastMessageAt)}` : 'no messages yet'}</div>
          </div>
          <svg width={w} height={h} className="shrink-0 overflow-visible" role="img" aria-label={`Messages per week over 8 weeks: ${g.weekly.join(', ')}`}>
            <polyline points={`0,${h} ${pts} ${w},${h}`} fill={`color-mix(in oklab, ${g.color} 16%, transparent)`} stroke="none" />
            <polyline points={pts} fill="none" stroke={g.color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" className="animate-[draw_1.2s_ease-out]" pathLength={1} strokeDasharray="1" />
          </svg>
        </div>
        <div className="mt-4 flex flex-wrap justify-between gap-2 border-t border-line pt-3 text-xs">
          <div className="whitespace-nowrap text-muted" title="Open cross-WG requests to and from this group">Requests <strong className="text-ink">{g.incomingOpen}</strong> in · <strong className="text-ink">{g.outgoingOpen}</strong> out</div>
          <div className="truncate text-right text-muted" title={g.nextMeeting?.title}>{g.nextMeeting ? <>Meets {fmtDateTime(g.nextMeeting.startsAt, tz, 'd MMM')}</> : 'No meeting planned'}</div>
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px] text-muted">
          <span className="flex items-center gap-1"><Users className="h-3 w-3" />{g.leaders.map((l) => l.name.split(' ').slice(-1)[0]).join(', ') || 'No leader'}</span>
          <span>{g.lastActivity ? `active ${ago(g.lastActivity)}` : ''}</span>
        </div>
      </div>
    </Card>
  );
}

function Metric({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <div className="rounded-lg bg-surface-2/60 py-2"><dd className={cn('font-display text-xl font-semibold tabular-nums text-ink', tone)}>{value}</dd><dt className="text-[10.5px] text-muted">{label}</dt></div>;
}

function SignalRow({ s }: { s: Signal }) {
  const Icon = SIGNAL_ICON[s.kind];
  return (
    <li className="flex items-start gap-3 px-5 py-3 transition hover:bg-surface-2/40">
      <span className="relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2"><Icon className="h-4 w-4 text-ink-2" />
        <span className={cn('absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface', SEV[s.severity])} title={`${s.severity} priority`} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {s.href ? <Link href={s.href} className="font-medium text-ink hover:text-primary hover:underline">{s.title}</Link> : <span className="font-medium text-ink">{s.title}</span>}
          {s.groupCode && <GroupTag code={s.groupCode} color={s.groupColor} />}
        </div>
        <p className="mt-0.5 text-xs text-muted">{s.detail}</p>
      </div>
      {s.contacts.length > 0 && (
        <ActionForm action={openDirect} className="shrink-0" refresh={false}>
          {s.contacts.map((c) => <input key={c.id} type="hidden" name="people" value={c.id} />)}
          <SubmitButton variant="secondary" size="xs"><MessageSquare className="h-3.5 w-3.5" /><span className="max-w-32 truncate" title={s.contacts.map((c) => c.name).join(', ')}>{s.contacts.length === 1 ? s.contacts[0].name.split(' ').slice(-1)[0] : `${s.contacts.length} people`}</span></SubmitButton>
        </ActionForm>
      )}
    </li>
  );
}

function DatedList({ items, empty, overdue }: { items: Dated[]; empty: string; overdue?: boolean }) {
  if (!items.length) return <Empty>{empty}</Empty>;
  const today = Date.now();
  return (
    <ul className="space-y-0.5 px-3 pb-3">
      {items.map((x) => {
        const days = Math.round((new Date(x.date).getTime() - today) / 86_400_000);
        return (
          <li key={x.kind + x.id}><Link href={resourceHref(x.kind, x.id)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2">
            <KindIcon kind={x.kind} className="h-4 w-4 shrink-0 text-muted" />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{x.title}</span>{x.who && <span className="text-xs text-muted">{x.who}</span>}</span>
            <GroupTag code={x.groupCode} color={x.groupColor} />
            <span className={cn('w-16 shrink-0 text-right text-xs tabular-nums', overdue ? 'font-medium text-danger' : days <= 7 ? 'text-accent' : 'text-muted')}>
              {overdue ? `${-days}d late` : days === 0 ? 'today' : `in ${days}d`}</span>
          </Link></li>
        );
      })}
    </ul>
  );
}

function Empty({ children }: { children: React.ReactNode }) { return <p className="px-5 pb-5 text-sm text-muted">{children}</p>; }

/* ----------------------------------------------------------------------------------------------- Activity feed */
const KINDS: [string, string][] = [['document', 'Documents'], ['file', 'Files'], ['task', 'Tasks'], ['meeting', 'Meetings'], ['decision', 'Decisions'], ['deliverable', 'Deliverables'],
  ['milestone', 'Milestones'], ['project', 'Projects'], ['collab_request', 'Cross-WG requests'], ['announcement', 'Announcements'], ['map', 'Systems maps'], ['channel', 'Channels']];

async function Feed({ userId, tz, sp }: { userId: string; tz: string; sp: Record<string, string | undefined> }) {
  const f = {
    groupId: UUID.test(sp.group ?? '') ? sp.group! : null, kind: KINDS.some(([k]) => k === sp.kind) ? sp.kind! : null,
    from: /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? new Date(sp.from!) : null, to: /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? '') ? new Date(new Date(sp.to!).getTime() + 86_400_000) : null,
    personId: UUID.test(sp.person ?? '') ? sp.person! : null, projectId: UUID.test(sp.project ?? '') ? sp.project! : null, deliverableId: UUID.test(sp.deliverable ?? '') ? sp.deliverable! : null,
    before: /^\d+$/.test(sp.before ?? '') ? Number(sp.before) : null, limit: 60,
  };
  const d = await asUser(userId, async (tx) => ({
    feed: await loadFeed(tx, f),
    groups: await tx<{ id: string; code: string; name: string }[]>`select id, code, name from groups where archived_at is null order by sort_order`,
    people: await tx<{ id: string; fullName: string }[]>`select id, full_name from member_directory where not is_guest order by full_name`,
    projects: await tx<{ id: string; title: string }[]>`select id, title from resources where kind = 'project' and deleted_at is null order by title`,
    deliverables: await tx<{ id: string; title: string; code: string }[]>`select r.id, r.title, d.code from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null order by d.code`,
  }));
  const days = new Map<string, typeof d.feed>();
  for (const a of d.feed) { const k = fmtDateTime(a.createdAt, tz, 'EEEE d MMMM yyyy'); (days.get(k) ?? days.set(k, []).get(k)!).push(a); }
  const active = Object.entries(f).filter(([k, v]) => v && !['limit', 'before'].includes(k)).length;
  const keep = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && k !== 'before') as [string, string][]);
  return (
    <div className="grid gap-6 lg:grid-cols-[17rem_1fr]">
      <form className="space-y-3 self-start rounded-2xl border border-line bg-surface p-4 lg:sticky lg:top-20" method="get">
        <input type="hidden" name="tab" value="activity" />
        <div className="flex items-center gap-2 text-sm font-semibold text-ink"><Filter className="h-4 w-4" />Filters{active > 0 && <Badge tone="accent">{active}</Badge>}</div>
        <Lbl t="Working group"><Select name="group" defaultValue={f.groupId ?? ''}><option value="">All groups</option>{d.groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Lbl>
        <Lbl t="Type"><Select name="kind" defaultValue={f.kind ?? ''}><option value="">All types</option>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Lbl>
        <div className="grid grid-cols-2 gap-2"><Lbl t="From"><Input type="date" name="from" defaultValue={sp.from ?? ''} /></Lbl><Lbl t="To"><Input type="date" name="to" defaultValue={sp.to ?? ''} /></Lbl></div>
        <Lbl t="Responsible person"><Select name="person" defaultValue={f.personId ?? ''}><option value="">Anyone</option>{d.people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}</Select></Lbl>
        <Lbl t="Project"><Select name="project" defaultValue={f.projectId ?? ''}><option value="">Any project</option>{d.projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Lbl>
        <Lbl t="Deliverable"><Select name="deliverable" defaultValue={f.deliverableId ?? ''}><option value="">Any deliverable</option>{d.deliverables.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.title}</option>)}</Select></Lbl>
        <div className="flex gap-2 pt-1"><button className={btn('primary', 'sm', 'flex-1')}>Apply</button>{active > 0 && <Link href="/coordination?tab=activity" className={btn('ghost', 'sm')}>Clear</Link>}</div>
      </form>
      <div className="min-w-0">
        {d.feed.length === 0 ? <EmptyState icon={<CircleSlash className="h-8 w-8" />} title="No activity matches these filters" /> : (
          <div className="space-y-5">
            {[...days.entries()].map(([day, list]) => (
              <section key={day}>
                <h3 className="sticky top-14 z-[1] mb-1 bg-[var(--bg)]/90 py-1.5 text-xs font-semibold uppercase tracking-wider text-muted backdrop-blur">{day}</h3>
                <Card className="p-1.5"><ActivityFeed items={list} tz={tz} /></Card>
              </section>
            ))}
            {d.feed.length === f.limit && (
              <div className="text-center"><Link href={`/coordination?${keep.toString()}&before=${d.feed[d.feed.length - 1].id}`} className={btn('secondary')}>Older activity</Link></div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
function Lbl({ t, children }: { t: string; children: React.ReactNode }) { return <label className="block"><span className="mb-1 block text-xs font-medium text-muted">{t}</span>{children}</label>; }

/* ----------------------------------------------------------------------------------------------- Dependency map */
async function MapTab({ userId }: { userId: string }) {
  const d = await asUser(userId, async (tx) => ({
    groups: await tx<{ id: string; code: string; name: string; color: string; slug: string }[]>`select id, code, name, color, slug from groups where archived_at is null and kind <> 'network' order by sort_order`,
    ...(await loadDependencyMap(tx)),
    deps: await tx<{ id: string; status: string; note: string | null; fromId: string; fromKind: string; fromTitle: string; toId: string; toKind: string; toTitle: string; fromCode: string | null; fromColor: string | null; toCode: string | null; toColor: string | null; createdAt: Date }[]>`
      select d.id, d.status, d.note, f.id as from_id, f.kind::text as from_kind, f.title as from_title, t.id as to_id, t.kind::text as to_kind, t.title as to_title,
             gf.code as from_code, gf.color as from_color, gt.code as to_code, gt.color as to_color, d.created_at
        from resource_dependencies d join resources f on f.id = d.from_id and f.deleted_at is null join resources t on t.id = d.to_id and t.deleted_at is null
        left join groups gf on gf.id = f.owner_group_id left join groups gt on gt.id = t.owner_group_id
       order by (d.status = 'resolved'), d.created_at desc`,
  }));
  const items = d.items.map((i) => ({ ...i, kind: i.kind as 'project' | 'deliverable', due: i.due ? new Date(i.due).toISOString() : null }));
  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="mb-3"><h2 className="font-display text-lg font-semibold text-ink">How the work connects</h2>
          <p className="text-sm text-muted">Hover or tab to a group, project or deliverable to highlight what it is connected to. Click to open it.</p></div>
        {items.length === 0 ? <EmptyState icon={<Network className="h-8 w-8" />} title="No projects or deliverables yet" /> :
          <DependencyMap groups={d.groups} items={items} links={d.links} requests={d.requests} />}
      </Card>
      <Card>
        <CardHeader icon={<Link2 className="text-accent" />} title="Dependencies" subtitle="Recorded on projects, tasks and deliverables. Resolve them where they were created." />
        {d.deps.length === 0 ? <Empty>No dependencies recorded.</Empty> : (
          <ul className="divide-y divide-line">{d.deps.map((x) => (
            <li key={x.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 text-sm', x.status === 'resolved' && 'opacity-60')}>
              <Badge tone={x.status === 'blocked' ? 'danger' : x.status === 'resolved' ? 'success' : 'accent'}>{x.status === 'open' ? 'Open' : x.status === 'blocked' ? 'Blocked' : 'Resolved'}</Badge>
              <GroupTag code={x.fromCode} color={x.fromColor} /><Link href={resourceHref(x.fromKind, x.fromId)} className="font-medium text-ink hover:text-primary">{x.fromTitle}</Link>
              <span className="text-muted">depends on</span>
              <GroupTag code={x.toCode} color={x.toColor} /><Link href={resourceHref(x.toKind, x.toId)} className="font-medium text-ink hover:text-primary">{x.toTitle}</Link>
              {x.note && <span className="basis-full pl-1 text-xs text-muted">{x.note}</span>}
            </li>
          ))}</ul>
        )}
      </Card>
    </div>
  );
}
