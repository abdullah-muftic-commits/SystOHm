import Link from 'next/link';
import { Waypoints, ArrowRight, MessagesSquare, FolderKanban, CalendarDays, GitBranch, Inbox, Send, CircleCheck, Hourglass } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listRequests, listMeetings, type RequestRow } from '@/lib/queries';
import { REQUEST_STATUS, REQUEST_TYPES } from '@/lib/labels';
import { resourceHref } from '@/lib/utils';
import { PageHeader, Card, CardHeader, GroupTag, Badge, EmptyState, Tabs } from '@/components/ui';
import { MeetingItem, DueLabel, KindIcon } from '@/components/items';
import { NewRequestButton } from '@/components/views/hub-client';
import { fmtDay } from '@/lib/time';

export const metadata = { title: 'Cross-WG Hub' };

const CLOSED = ['completed', 'declined', 'cancelled'];
const PRIORITY_TONE: Record<string, 'neutral' | 'ochre' | 'danger' | 'info'> = { low: 'neutral', normal: 'info', high: 'ochre', urgent: 'danger' };

export default async function HubPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const mine = new Set(u.groups.map((g) => g.groupId));
  const data = await asUser(u.id, async (tx) => {
    const requests = await listRequests(tx, u.id, { limit: 300 });
    const groups = await tx<{ id: string; code: string; name: string; color: string }[]>`select id, code, name, color from groups where archived_at is null order by sort_order`;
    const [lounge] = await tx<{ id: string; title: string; topic: string | null; messages: number }[]>`
      select r.id, r.title, c.topic, (select count(*)::int from messages m where m.channel_id = r.id and m.deleted_at is null and m.created_at > now() - interval '7 days') as messages
        from channels c join resources r on r.id = c.resource_id where c.channel_type = 'hub' and r.deleted_at is null order by r.created_at limit 1`;
    const projects = await tx<{ id: string; title: string; codes: { code: string; color: string }[] }[]>`
      select r.id, r.title,
             coalesce((select json_agg(json_build_object('code', g.code, 'color', g.color) order by g.sort_order) from groups g
                        where g.id = r.owner_group_id or g.id in (select rg.group_id from resource_groups rg where rg.resource_id = r.id)), '[]') as codes
        from projects p join resources r on r.id = p.resource_id
       where r.deleted_at is null and r.archived_at is null and (p.is_cross_group or exists (select 1 from resource_groups rg where rg.resource_id = r.id))
       order by r.updated_at desc limit 8`;
    const meetings = (await listMeetings(tx, u.id, { from: new Date(Date.now() - 3600e3), limit: 60 })).filter((m) => m.meetingType === 'cross_wg' || m.meetingType === 'conference' || m.meetingType === 'workshop').slice(0, 5);
    const deps = await tx<{ id: string; note: string | null; status: string; fromId: string; fromTitle: string; fromKind: string; fromCode: string | null; fromColor: string | null; toId: string; toTitle: string; toKind: string; toCode: string | null; toColor: string | null }[]>`
      select d.id, d.note, d.status, a.id as from_id, a.title as from_title, a.kind::text as from_kind, ga.code as from_code, ga.color as from_color,
             b.id as to_id, b.title as to_title, b.kind::text as to_kind, gb.code as to_code, gb.color as to_color
        from resource_dependencies d join resources a on a.id = d.from_id join resources b on b.id = d.to_id
        left join groups ga on ga.id = a.owner_group_id left join groups gb on gb.id = b.owner_group_id
       where a.deleted_at is null and b.deleted_at is null and d.status <> 'resolved' and a.owner_group_id is distinct from b.owner_group_id
       order by d.created_at desc limit 8`;
    return { requests, groups, lounge, projects, meetings, deps };
  });

  const { requests, groups } = data;
  const open = requests.filter((r) => !CLOSED.includes(r.requestStatus));
  const incoming = open.filter((r) => r.targets.some((t) => mine.has(t.id)));
  const awaiting = incoming.filter((r) => r.targets.some((t) => mine.has(t.id) && t.status === 'pending'));
  const outgoing = open.filter((r) => mine.has(r.requestingGroupId));
  const closed = requests.filter((r) => CLOSED.includes(r.requestStatus));
  const tab = ['incoming', 'outgoing', 'all', 'closed'].includes(sp.tab ?? '') ? sp.tab! : incoming.length || !outgoing.length ? 'incoming' : 'outgoing';
  const shown = tab === 'incoming' ? incoming : tab === 'outgoing' ? outgoing : tab === 'closed' ? closed : open;

  // Flow between groups (only requests the viewer can already see are counted).
  const flow = new Map<string, number>();
  for (const r of requests) for (const t of r.targets) flow.set(`${r.requestingGroupId}>${t.id}`, (flow.get(`${r.requestingGroupId}>${t.id}`) ?? 0) + 1);
  const flowGroups = groups.filter((g) => requests.some((r) => r.requestingGroupId === g.id || r.targets.some((t) => t.id === g.id)));
  const maxFlow = Math.max(1, ...flow.values());

  const myGroups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name, color: g.color }));
  const canRequest = myGroups.length > 0 && !u.isGuest;

  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<Waypoints />} eyebrow="Working across groups" title="Cross-WG Hub"
        subtitle="Ask another Working Group for input, expertise or a review — and see what others need from yours. Every request has an owner, a deadline and a discussion."
        actions={canRequest ? <NewRequestButton myGroups={myGroups} allGroups={groups} openInitially={sp.new === '1'} defaultTarget={sp.to} /> : undefined} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Waiting for your groups', value: awaiting.length, icon: Hourglass, tone: 'from-accent/25', href: '/hub?tab=incoming' },
          { label: 'Asked of your groups', value: incoming.length, icon: Inbox, tone: 'from-ochre/25', href: '/hub?tab=incoming' },
          { label: 'Asked by your groups', value: outgoing.length, icon: Send, tone: 'from-primary/20', href: '/hub?tab=outgoing' },
          { label: 'Completed collaborations', value: requests.filter((r) => r.requestStatus === 'completed').length, icon: CircleCheck, tone: 'from-success/20', href: '/hub?tab=closed' },
        ].map((s, i) => (
          <Link key={s.label} href={s.href} className="animate-rise" style={{ animationDelay: `${i * 50}ms` }}>
            <Card hover className="relative overflow-hidden p-4">
              <div className="eyebrow flex items-center gap-1.5 text-[10px]"><s.icon className="h-3 w-3" aria-hidden />{s.label}</div>
              <div className="mt-2 font-mono text-3xl leading-none tabular-nums text-ink">{s.value}</div>
            </Card>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <Tabs active={tab} items={[
            { key: 'incoming', href: '/hub?tab=incoming', label: 'Asked of us', count: incoming.length },
            { key: 'outgoing', href: '/hub?tab=outgoing', label: 'Asked by us', count: outgoing.length },
            { key: 'all', href: '/hub?tab=all', label: 'All open', count: open.length },
            { key: 'closed', href: '/hub?tab=closed', label: 'Closed', count: closed.length },
          ]} />
          {shown.length === 0 ? (
            <EmptyState icon={<Waypoints />} title={tab === 'incoming' ? 'Nothing is waiting for your groups' : tab === 'outgoing' ? 'Your groups have no open requests' : 'No requests here'}>
              {canRequest ? 'Need input from another Working Group? Send a structured request — it is clearer than a long email thread and nothing gets lost.' : 'Requests between groups will appear here.'}
            </EmptyState>
          ) : (
            <ul className="space-y-3">{shown.map((r, i) => <RequestCard key={r.id} r={r} mine={mine} i={i} />)}</ul>
          )}
        </div>

        <aside className="space-y-5">
          {data.lounge && (
            <Link href={`/messages/${data.lounge.id}`} className="block animate-rise">
              <Card hover className="relative overflow-hidden p-5">
                <div className="relative flex items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent"><MessagesSquare className="h-5 w-5" /></span>
                  <div className="min-w-0">
                    <div className="font-medium text-ink">{data.lounge.title}</div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted">{data.lounge.topic ?? 'Open conversation across all Working Groups.'}</p>
                    <p className="mt-2 text-xs font-medium text-accent">{data.lounge.messages} message{data.lounge.messages === 1 ? '' : 's'} this week <ArrowRight className="inline h-3 w-3" /></p>
                  </div>
                </div>
              </Card>
            </Link>
          )}

          {flowGroups.length > 1 && (
            <Card>
              <CardHeader title="Who asks whom" icon={<GitBranch />} subtitle="Requests you can see, by asking group (rows) and asked group (columns)." />
              <div className="overflow-x-auto px-4 pb-4">
                <table className="w-full border-separate border-spacing-1 text-xs">
                  <thead><tr><th className="sr-only">From</th>{flowGroups.map((g) => <th key={g.id} scope="col" className="font-medium" style={{ color: `color-mix(in oklab, ${g.color} 45%, var(--text))` }}>{g.code}</th>)}</tr></thead>
                  <tbody>
                    {flowGroups.map((a) => (
                      <tr key={a.id}>
                        <th scope="row" className="pr-1 text-left font-medium" style={{ color: `color-mix(in oklab, ${a.color} 45%, var(--text))` }}>{a.code}</th>
                        {flowGroups.map((b) => {
                          const n = flow.get(`${a.id}>${b.id}`) ?? 0;
                          return <td key={b.id} title={`${a.code} → ${b.code}: ${n}`} className="h-8 rounded-md text-center tabular-nums transition"
                            style={{ background: a.id === b.id ? 'transparent' : n ? `color-mix(in oklab, ${a.color} ${20 + (n / maxFlow) * 60}%, transparent)` : 'var(--color-surface-2)', color: n / maxFlow > 0.6 ? 'white' : undefined }}>
                            {a.id === b.id ? '·' : n || ''}
                          </td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Dependencies between groups" icon={<GitBranch />} />
            <ul className="space-y-2 px-4 pb-4">
              {data.deps.length === 0 && <li className="text-sm text-muted">No open cross-group dependencies.</li>}
              {data.deps.map((d) => (
                <li key={d.id} className="rounded-xl border border-line p-3 text-xs">
                  <Link href={resourceHref(d.fromKind, d.fromId)} className="flex items-center gap-1.5 font-medium text-ink hover:underline"><KindIcon kind={d.fromKind} className="h-3.5 w-3.5" /><span className="truncate">{d.fromTitle}</span><GroupTag code={d.fromCode} color={d.fromColor} className="ml-auto" /></Link>
                  <div className="my-1 pl-1 text-muted">depends on ↓</div>
                  <Link href={resourceHref(d.toKind, d.toId)} className="flex items-center gap-1.5 font-medium text-ink hover:underline"><KindIcon kind={d.toKind} className="h-3.5 w-3.5" /><span className="truncate">{d.toTitle}</span><GroupTag code={d.toCode} color={d.toColor} className="ml-auto" /></Link>
                  {d.note && <p className="mt-1.5 text-muted">{d.note}</p>}
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Intergroup projects" icon={<FolderKanban />} action={<Link href="/projects" className="text-xs text-primary hover:underline">All projects</Link>} />
            <ul className="px-2 pb-3">
              {data.projects.length === 0 && <li className="px-2 pb-2 text-sm text-muted">No intergroup projects yet.</li>}
              {data.projects.map((p) => (
                <li key={p.id}><Link href={`/projects/${p.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                  <span className="flex-1 truncate text-ink">{p.title}</span><span className="flex gap-1">{p.codes.map((c) => <GroupTag key={c.code} code={c.code} color={c.color} />)}</span>
                </Link></li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Cross-WG meetings" icon={<CalendarDays />} action={<Link href="/calendar" className="text-xs text-primary hover:underline">Calendar</Link>} />
            <div className="px-2 pb-3">
              {data.meetings.length === 0 ? <p className="px-2 pb-2 text-sm text-muted">No upcoming cross-WG meetings.</p> : data.meetings.map((m) => <MeetingItem key={m.id} m={m} tz={u.timezone} />)}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function RequestCard({ r, mine, i }: { r: RequestRow; mine: Set<string>; i: number }) {
  const st = REQUEST_STATUS[r.requestStatus];
  const waitingOnMe = r.targets.some((t) => mine.has(t.id) && t.status === 'pending');
  return (
    <li className="animate-rise" style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
      <Link href={`/hub/requests/${r.id}`} className="group block">
        <Card hover className={`relative overflow-hidden p-4 ${waitingOnMe ? 'ring-1 ring-accent/40' : ''}`}>
          <span className="absolute inset-y-0 left-0 w-1" style={{ background: r.requestingColor }} aria-hidden />
          <div className="flex flex-wrap items-center gap-2 pl-1">
            <GroupTag code={r.requestingCode} color={r.requestingColor} />
            <ArrowRight className="h-3.5 w-3.5 text-muted transition group-hover:translate-x-0.5" aria-label="asks" />
            {r.targets.map((t) => (
              <span key={t.id} className="inline-flex items-center gap-1" title={`${t.code}: ${t.status}`}>
                <GroupTag code={t.code} color={t.color} />
                <span className={`h-1.5 w-1.5 rounded-full ${t.status === 'accepted' ? 'bg-primary' : t.status === 'responded' ? 'bg-success' : t.status === 'declined' ? 'bg-danger' : 'animate-pulse bg-ochre'}`} aria-hidden />
              </span>
            ))}
            <Badge tone={st.tone} className="ml-auto">{st.label}</Badge>
          </div>
          <h3 className="mt-2 pl-1 font-medium leading-snug text-ink group-hover:text-primary">{r.title}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-1 text-xs text-muted">
            <span>{REQUEST_TYPES[r.requestType] ?? r.requestType}</span>
            {r.priority !== 'normal' && <Badge tone={PRIORITY_TONE[r.priority]}>{r.priority}</Badge>}
            {r.dueDate && <DueLabel date={r.dueDate} done={CLOSED.includes(r.requestStatus)} />}
            <span>by {r.createdByName ?? '—'} · {fmtDay(r.createdAt)}</span>
            {r.messageCount > 0 && <span className="inline-flex items-center gap-1"><MessagesSquare className="h-3 w-3" />{r.messageCount}</span>}
            {waitingOnMe && <span className="font-medium text-accent">Waiting for your group</span>}
          </div>
        </Card>
      </Link>
    </li>
  );
}
