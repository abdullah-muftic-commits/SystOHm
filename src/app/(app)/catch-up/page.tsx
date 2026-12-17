import Link from 'next/link';
import { Sparkles, FileText, Gavel, Megaphone, MessagesSquare, CalendarCheck, ListChecks, CircleQuestionMark, UserPlus, ArrowRight } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listActivity, type ActivityRow } from '@/lib/queries';
import { PageHeader, Card, CardHeader, GroupTag, EmptyState, Badge } from '@/components/ui';
import { ActionButton } from '@/components/ui-client';
import { ActivityFeed, KindIcon } from '@/components/items';
import { fmtDateTime, ago } from '@/lib/time';
import { resourceHref, truncate } from '@/lib/utils';
import { plainMentions } from '@/components/chat/rich';
import { markCaughtUp } from './actions';

export const metadata = { title: 'Catch up' };

const RANGE_LIST: [string, { label: string; days?: number }][] = [['last', { label: 'Since my last visit' }], ['1', { label: 'Last 24 hours', days: 1 }], ['7', { label: 'Last 7 days', days: 7 }], ['30', { label: 'Last 30 days', days: 30 }]];
const RANGES = Object.fromEntries(RANGE_LIST);

export default async function CatchUpPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const range = RANGES[sp.range ?? ''] ? sp.range! : 'last';
  const since = RANGES[range].days ? new Date(Date.now() - RANGES[range].days! * 86400e3) : new Date(u.catchUpFrom ?? Date.now() - 7 * 86400e3);
  const myGroupIds = u.groups.map((g) => g.groupId);

  const expanded = sp.show === 'all';
  const d = await asUser(u.id, async (tx) => {
    const activity = await listActivity(tx, { since, limit: 400 });
    const changed = await tx<{ total: number; id: string; kind: string; title: string; groupCode: string | null; groupColor: string | null; isNew: boolean; updatedAt: Date; byName: string | null }[]>`
      select count(*) over()::int as total, r.id, r.kind::text, r.title, g.code as group_code, g.color as group_color, r.created_at > ${since} as is_new, r.updated_at, app.display_name(r.updated_by) as by_name
        from resources r left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and r.kind in ('document','file','map','page') and r.updated_at > ${since}
       order by (r.owner_group_id = any(${myGroupIds}::uuid[])) desc nulls last, r.updated_at desc limit ${expanded ? null : 12}`;
    const decisions = await tx<{ total: number; id: string; title: string; status: string; groupCode: string | null; groupColor: string | null }[]>`
      select count(*) over()::int as total, r.id, r.title, d.decision_status as status, g.code as group_code, g.color as group_color
        from decisions d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and r.updated_at > ${since} order by r.updated_at desc limit ${expanded ? null : 8}`;
    const announcements = await tx<{ total: number; id: string; title: string; importance: string; groupCode: string | null; groupColor: string | null; requiresAck: boolean; acked: boolean }[]>`
      select count(*) over()::int as total, r.id, r.title, a.importance, g.code as group_code, g.color as group_color, a.requires_ack,
             exists (select 1 from announcement_acks k where k.announcement_id = r.id and k.user_id = ${u.id}) as acked
        from announcements a join resources r on r.id = a.resource_id left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and a.published_at > ${since} and (cardinality(a.target_role_keys) = 0 or r.created_by = ${u.id} or exists (
         select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = ${u.id} and ro.key = any(a.target_role_keys)))
       order by a.published_at desc limit ${expanded ? null : 8}`;
    const channels = await tx<{ total: number; messages: number; id: string; title: string; channelType: string; n: number; people: number; lastBody: string | null; lastAt: Date; groupCode: string | null; groupColor: string | null }[]>`
      select count(*) over()::int as total, sum(count(m.id)) over()::int as messages, r.id, r.title, c.channel_type, count(m.id)::int as n, count(distinct m.author_id)::int as people, max(m.created_at) as last_at,
             (select m2.body from messages m2 where m2.channel_id = r.id and m2.deleted_at is null order by m2.created_at desc limit 1) as last_body,
             g.code as group_code, g.color as group_color
        from messages m join resources r on r.id = m.channel_id join channels c on c.resource_id = r.id left join groups g on g.id = r.owner_group_id
       where m.created_at > ${since} and m.deleted_at is null and r.deleted_at is null and c.channel_type not in ('dm','group_dm')
       group by r.id, r.title, c.channel_type, g.code, g.color order by n desc limit ${expanded ? null : 6}`;
    const questions = await tx<{ total: number; id: string; channelId: string; channel: string; body: string; authorName: string | null; createdAt: Date }[]>`
      select count(*) over()::int as total, m.id, m.channel_id, r.title as channel, m.body, app.display_name(m.author_id) as author_name, m.created_at
        from messages m join resources r on r.id = m.channel_id
       where m.is_question and m.answered_at is null and m.deleted_at is null and m.created_at > ${since} and r.deleted_at is null and m.author_id <> ${u.id}
       order by m.created_at desc limit ${expanded ? null : 5}`;
    const meetings = await tx<{ id: string; title: string; startsAt: Date; minutesId: string | null; groupCode: string | null; groupColor: string | null }[]>`
      select r.id, r.title, m.starts_at, m.minutes_doc_id as minutes_id, g.code as group_code, g.color as group_color
        from meetings m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and m.starts_at > ${since} and m.starts_at < now() and m.meeting_status <> 'cancelled' order by m.starts_at desc limit 6`;
    const [tasks] = await tx<{ done: number; assigned: number }[]>`
      select (select count(*)::int from tasks t join resources r on r.id = t.resource_id where r.deleted_at is null and t.completed_at > ${since} and r.owner_group_id = any(${myGroupIds}::uuid[])) as done,
             (select count(*)::int from tasks t join resources r on r.id = t.resource_id where r.deleted_at is null and r.created_at > ${since}
                and (t.responsible_id = ${u.id} or exists (select 1 from task_assignees a where a.task_id = t.resource_id and a.user_id = ${u.id}))) as assigned`;
    const joined = await tx<{ userId: string; name: string; code: string; color: string }[]>`
      select m.user_id, app.display_name(m.user_id) as name, g.code, g.color from group_memberships m join groups g on g.id = m.group_id
       where m.joined_at > ${since} and m.group_id = any(${myGroupIds}::uuid[]) and m.user_id <> ${u.id} order by m.joined_at desc limit 10`;
    return { activity, changed, decisions, announcements, channels, questions, meetings, tasks, joined };
  });

  const msgCount = d.channels[0]?.messages ?? 0;
  const total = (rows: { total: number }[]) => rows[0]?.total ?? 0;
  const more = [d.changed, d.decisions, d.channels, d.announcements, d.questions].some(rows => total(rows) > rows.length);
  const byGroup = new Map<string, { color: string | null; items: ActivityRow[] }>();
  for (const a of d.activity) {
    const k = a.groupCode ?? 'Across the Action';
    const e = byGroup.get(k) ?? { color: a.groupColor, items: [] };
    e.items.push(a); byGroup.set(k, e);
  }
  const groupOrder = [...byGroup.keys()].sort((a, b) => (u.groups.some((g) => g.code === b) ? 1 : 0) - (u.groups.some((g) => g.code === a) ? 1 : 0) || byGroup.get(b)!.items.length - byGroup.get(a)!.items.length);
  const parts = [
    total(d.changed) && `${total(d.changed)} document${total(d.changed) === 1 ? '' : 's'} or file${total(d.changed) === 1 ? '' : 's'} changed`,
    total(d.decisions) && `${total(d.decisions)} decision${total(d.decisions) === 1 ? '' : 's'} moved forward`,
    total(d.announcements) && `${total(d.announcements)} announcement${total(d.announcements) === 1 ? '' : 's'}`,
    msgCount && `${msgCount} message${msgCount === 1 ? '' : 's'} in ${total(d.channels)} discussion${total(d.channels) === 1 ? '' : 's'}`,
    d.tasks.done && `${d.tasks.done} task${d.tasks.done === 1 ? '' : 's'} completed in your groups`,
  ].filter(Boolean) as string[];
  const nothing = parts.length === 0 && !d.activity.length && !d.joined.length && !d.meetings.length && !d.questions.length && !d.tasks.assigned;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon={<Sparkles />} eyebrow="While you were away" title="Catch up"
        subtitle={<>Showing changes since <b className="font-medium text-ink">{fmtDateTime(since, u.timezone, 'EEEE d MMMM, HH:mm')}</b> ({ago(since)}). Only items you are allowed to see are included.</>}
        actions={range === 'last' && !nothing ? <ActionButton action={markCaughtUp} variant="secondary" size="sm" success="Marked as caught up">Mark as caught up</ActionButton> : undefined} />

      <div className="mb-6 flex flex-wrap gap-1.5" role="tablist" aria-label="Time range">
        {RANGE_LIST.map(([k, r]) => (
          <Link key={k} href={k === 'last' ? '/catch-up' : `/catch-up?range=${k}`} role="tab" aria-selected={k === range}
            className={`rounded-sm border px-3 py-1 text-xs font-medium transition ${k === range ? 'border-transparent bg-ink text-surface shadow-sm' : 'border-line text-ink-2 hover:border-line-strong hover:text-ink'}`}>{r.label}</Link>
        ))}
      </div>

      {nothing ? (
        <EmptyState icon={<Sparkles />} title="Nothing new">You have not missed anything in this period. Try a longer range above.</EmptyState>
      ) : (
        <>
          <Card className="relative mb-6 overflow-hidden p-6 animate-rise">
            <div className="relative">
              <h2 className="font-display text-xl font-semibold text-ink">In short</h2>
              <p className="mt-1 max-w-3xl text-[15px] leading-relaxed text-ink-2">{parts.length ? `${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : 'A few small changes.'}
                {d.tasks.assigned > 0 && <> <Link href="/tasks" className="font-medium text-accent hover:underline">{d.tasks.assigned} new task{d.tasks.assigned === 1 ? ' was' : 's were'} assigned to you.</Link></>}
                {total(d.questions) > 0 && <> {total(d.questions)} question{total(d.questions) === 1 ? ' is' : 's are'} still waiting for an answer.</>}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[[FileText, total(d.changed), 'documents & files'], [Gavel, total(d.decisions), 'decisions'], [Megaphone, total(d.announcements), 'announcements'], [MessagesSquare, msgCount, 'messages'], [ListChecks, d.tasks.done, 'tasks done']].map(([Icon, n, l], i) => {
                  const I = Icon as typeof FileText;
                  return <div key={i} className="rounded-xl bg-surface/70 p-3 backdrop-blur animate-rise" style={{ animationDelay: `${80 + i * 50}ms` }}><I className="h-4 w-4 text-accent" /><div className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">{n as number}</div><div className="text-[11px] text-muted">{l as string}</div></div>;
                })}
              </div>
            </div>
            {(more || expanded) && <Link className="mt-4 inline-block text-sm font-semibold text-primary underline" href={'/catch-up?range=' + range + (expanded ? '' : '&show=all')}>{expanded ? 'Show highlights' : 'View all documents, discussions, decisions, questions and announcements →'}</Link>}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            {d.announcements.length > 0 && (
              <Card><CardHeader title="Announcements" icon={<Megaphone />} />
                <ul className="px-3 pb-3">{d.announcements.map((a) => (
                  <li key={a.id}><Link href={`/announcements/${a.id}`} className="flex items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-surface-2">
                    <GroupTag code={a.groupCode} color={a.groupColor} /><span className="flex-1 truncate text-ink">{a.title}</span>
                    {a.importance !== 'normal' && <Badge tone={a.importance === 'urgent' ? 'danger' : 'ochre'}>{a.importance}</Badge>}
                    {a.requiresAck && !a.acked && <Badge tone="accent">Please acknowledge</Badge>}
                  </Link></li>))}</ul>
              </Card>
            )}
            {d.channels.length > 0 && (
              <Card><CardHeader title="Busiest discussions" icon={<MessagesSquare />} />
                <ul className="px-3 pb-3">{d.channels.map((c) => (
                  <li key={c.id}><Link href={`/messages/${c.id}`} className="block rounded-lg px-2 py-2 hover:bg-surface-2">
                    <div className="flex items-center gap-2 text-sm"><GroupTag code={c.groupCode} color={c.groupColor} /><span className="flex-1 truncate font-medium text-ink">#{c.title}</span><span className="text-xs text-muted">{c.n} msg · {c.people} {c.people === 1 ? 'person' : 'people'}</span></div>
                    {c.lastBody && <p className="mt-0.5 truncate pl-1 text-xs text-muted">{truncate(plainMentions(c.lastBody), 140)}</p>}
                  </Link></li>))}</ul>
              </Card>
            )}
            {d.changed.length > 0 && (
              <Card><CardHeader title="Documents & files" icon={<FileText />} action={<Link href="/repository?sort=updated" className="text-xs text-primary hover:underline">Repository</Link>} />
                <ul className="px-3 pb-3">{d.changed.map((r) => (
                  <li key={r.id}><Link href={resourceHref(r.kind, r.id)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2">
                    <KindIcon kind={r.kind} className="h-4 w-4 text-muted" /><span className="flex-1 truncate text-ink">{r.title}</span>
                    {r.isNew ? <Badge tone="success">new</Badge> : <span className="text-xs text-muted">edited</span>}<GroupTag code={r.groupCode} color={r.groupColor} />
                  </Link></li>))}</ul>
              </Card>
            )}
            {(d.decisions.length > 0 || d.meetings.length > 0) && (
              <Card><CardHeader title="Decisions & meetings" icon={<Gavel />} />
                <ul className="px-3 pb-3">
                  {d.decisions.map((x) => <li key={x.id}><Link href={`/decisions/${x.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"><Gavel className="h-4 w-4 text-muted" /><span className="flex-1 truncate text-ink">{x.title}</span><Badge tone={x.status === 'approved' ? 'success' : 'neutral'}>{x.status}</Badge><GroupTag code={x.groupCode} color={x.groupColor} /></Link></li>)}
                  {d.meetings.map((m) => <li key={m.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-surface-2"><CalendarCheck className="h-4 w-4 text-muted" /><Link href={`/meetings/${m.id}`} className="flex-1 truncate text-ink hover:underline">{m.title}</Link>{m.minutesId ? <Link href={`/docs/${m.minutesId}`} className="text-xs font-medium text-primary hover:underline">Minutes</Link> : <span className="text-xs text-muted">no minutes yet</span>}<GroupTag code={m.groupCode} color={m.groupColor} /></li>)}
                </ul>
              </Card>
            )}
            {d.questions.length > 0 && (
              <Card><CardHeader title="Open questions" icon={<CircleQuestionMark />} subtitle="Questions asked in discussions that nobody has answered yet." />
                <ul className="px-3 pb-3">{d.questions.map((q) => (
                  <li key={q.id}><Link href={`/messages/${q.channelId}?thread=${q.id}`} className="block rounded-lg px-2 py-2 hover:bg-surface-2">
                    <p className="line-clamp-2 text-sm text-ink">{truncate(plainMentions(q.body), 200)}</p>
                    <p className="mt-0.5 text-xs text-muted">{q.authorName} in #{q.channel} · {ago(q.createdAt)}</p>
                  </Link></li>))}</ul>
              </Card>
            )}
            {d.joined.length > 0 && (
              <Card><CardHeader title="New in your groups" icon={<UserPlus />} />
                <ul className="flex flex-wrap gap-2 px-5 pb-5">{d.joined.map((p) => <li key={`${p.userId}-${p.code}`}><Link href={`/people/${p.userId}`} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs hover:border-line-strong"><span className="text-ink">{p.name}</span><span className="font-medium" style={{ color: `color-mix(in oklab, ${p.color} 45%, var(--text))` }}>{p.code}</span></Link></li>)}</ul>
              </Card>
            )}
          </div>

          {groupOrder.length > 0 && (
            <section className="mt-8">
              <h2 className="mb-3 font-display text-lg font-semibold text-ink">By group</h2>
              <div className="grid gap-5 lg:grid-cols-2">
                {groupOrder.map((k) => {
                  const g = byGroup.get(k)!;
                  const slug = u.groups.find((x) => x.code === k)?.slug;
                  return (
                    <Card key={k} className="overflow-hidden">
                      <div className="h-1" style={{ background: g.color ?? 'var(--color-line)' }} />
                      <CardHeader title={<span className="flex items-center gap-2">{g.color ? <GroupTag code={k} color={g.color} /> : k}<span className="text-xs font-normal text-muted">{g.items.length} update{g.items.length === 1 ? '' : 's'}</span></span>}
                        action={slug ? <Link href={`/wg/${slug}`} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Open <ArrowRight className="h-3 w-3" /></Link> : undefined} />
                      <div className="px-2 pb-3"><ActivityFeed items={g.items.slice(0, 8)} tz={u.timezone} /></div>
                    </Card>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
