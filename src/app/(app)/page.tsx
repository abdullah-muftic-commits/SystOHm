import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Sparkles, AtSign, Waypoints, Megaphone, ListChecks, CalendarDays, FileText, Bookmark, Users, Activity, CircleQuestionMark, Clock, ArrowRight, BadgeCheck, CalendarCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listTasks, listMeetings, listResources, listActivity, listRequests, listAnnouncements } from '@/lib/queries';
import { Card, CardHeader, EmptyState, GroupTag, Badge, LinkButton } from '@/components/ui';
import { TaskItem, MeetingItem, ResourceItem, ActivityFeed, KindIcon, StatusBadge } from '@/components/items';
import { REQUEST_STATUS } from '@/lib/queries';
import { fmtDateTime, ago } from '@/lib/time';
import { resourceHref, truncate } from '@/lib/utils';
import { HomeCustomise } from './home-customise';
import { AckButton } from './announcements/ack-button';

import { HOME_WIDGETS } from '@/lib/home-widgets';
import { getSettings } from '@/lib/settings';

export const metadata = { title: 'Home' };


function greeting(tz: string) {
  const h = Number(fmtDateTime(new Date(), tz, 'H'));
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default async function Home({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const user = await requireUser();
  if (user.isGuest) redirect('/guest');
  const sp = await searchParams;
  const tz = user.timezone;
  const data = await asUser(user.id, async (tx) => {
    const [prefs] = await tx<{ homeLayout: { hidden?: string[]; order?: string[] } | null }[]>`select home_layout from user_preferences where user_id = ${user.id}`;
    const tasks = await listTasks(tx, { userId: user.id, limit: 8 });
    const meetings = await listMeetings(tx, user.id, { from: new Date(), to: new Date(Date.now() + 21 * 86400_000), limit: 6 });
    const docs = await listResources(tx, { kinds: ['document', 'file', 'map'], limit: 6 });
    const recent = await tx<{ id: string; kind: string; title: string; viewedAt: Date; groupCode: string | null; groupColor: string | null }[]>`
      select r.id, r.kind::text, r.title, v.viewed_at, g.code as group_code, g.color as group_color
        from recent_views v join resources r on r.id = v.resource_id left join groups g on g.id = r.owner_group_id
       where v.user_id = ${user.id} and r.deleted_at is null order by v.viewed_at desc limit 6`;
    const bookmarks = await tx<{ id: string; kind: string; title: string; groupCode: string | null; groupColor: string | null }[]>`
      select r.id, r.kind::text, r.title, g.code as group_code, g.color as group_color
        from bookmarks b join resources r on r.id = b.resource_id left join groups g on g.id = r.owner_group_id
       where b.user_id = ${user.id} and r.deleted_at is null order by b.created_at desc limit 8`;
    const mentions = await tx<{ id: string; byName: string | null; excerpt: string | null; resourceId: string | null; kind: string | null; title: string | null; createdAt: Date; messageId: string | null }[]>`
      select m.id, app.display_name(m.mentioned_by) as by_name, m.excerpt, m.resource_id, r.kind::text, r.title, m.created_at, m.message_id
        from mentions m left join resources r on r.id = m.resource_id
       where m.mentioned_user_id = ${user.id} and m.read_at is null order by m.created_at desc limit 5`;
    const requests = await listRequests(tx, user.id, { open: true, limit: 6 });
    const announcements = await listAnnouncements(tx, user.id, { limit: 4 });
    const reviews = await tx<{ id: string; title: string; groupCode: string | null; groupColor: string | null; requestedAt: Date | null }[]>`
      select r.id, r.title, g.code as group_code, g.color as group_color, d.review_requested_at as requested_at
        from documents d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id
       where r.status = 'under_review' and r.deleted_at is null and (r.created_by <> ${user.id} or r.created_by is null)
         and (app.is_group_leader(r.owner_group_id) or exists (select 1 from notifications n where n.user_id = ${user.id} and n.resource_id = r.id and n.type = 'review_request'))
       order by d.review_requested_at desc nulls last limit 5`;
    const questions = await tx<{ id: string; channelId: string; channel: string; body: string; authorName: string | null; createdAt: Date }[]>`
      select m.id, m.channel_id, r.title as channel, m.body, app.display_name(m.author_id) as author_name, m.created_at
        from messages m join resources r on r.id = m.channel_id
       where m.is_question and m.answered_at is null and m.deleted_at is null and m.thread_root_id is null and m.author_id <> ${user.id}
         and r.owner_group_id = any(${user.groups.map((g) => g.groupId)}::uuid[])
         and not exists (select 1 from messages x where x.thread_root_id = m.id)
       order by m.created_at desc limit 4`;
    const rsvp = await tx<{ id: string; title: string; startsAt: Date }[]>`
      select r.id, r.title, m.starts_at from meeting_participants p join meetings m on m.resource_id = p.meeting_id join resources r on r.id = p.meeting_id
       where p.user_id = ${user.id} and p.rsvp = 'invited' and m.starts_at > now() and m.meeting_status <> 'cancelled' order by m.starts_at limit 4`;
    const since = user.catchUpFrom ?? new Date(Date.now() - 7 * 86400_000);
    const [{ n: newCount }] = await tx<{ n: number }[]>`select count(*)::int as n from activity_events where created_at > ${since} and actor_id is distinct from ${user.id}`;
    const activity = await listActivity(tx, { groupIds: user.groups.map((g) => g.groupId), limit: 12 });
    return { prefs: prefs?.homeLayout ?? null, tasks, meetings, docs, recent, bookmarks, mentions, requests, announcements, reviews, questions, rsvp, newCount, activity };
  });

  // A member's own choice wins; otherwise the administrator's default set applies (empty = everything shown).
  const homeDefault = (await getSettings()).dashboards.homeDefault;
  const hidden = new Set(data.prefs?.hidden ?? (homeDefault.length ? HOME_WIDGETS.map((w) => w.key).filter((k) => !homeDefault.includes(k)) : []));
  const show = (k: string) => !hidden.has(k);
  const pendingAcks = data.announcements.filter((a) => a.requiresAck && !a.acked);
  const awaitingMe = data.requests.filter((r) => r.myRole?.includes('responder') && ['open', 'acknowledged', 'awaiting_input'].includes(r.requestStatus));
  const overdue = data.tasks.filter((t) => t.dueDate && t.dueDate < new Date().toISOString().slice(0, 10));
  const attentionCount = data.mentions.length + data.reviews.length + awaitingMe.length + pendingAcks.length + overdue.length + data.questions.length + data.rsvp.length;
  const firstName = user.fullName.split(' ')[0];

  const widgets: Record<string, React.ReactNode> = {
    attention: (
      <Card key="attention" className="overflow-hidden">
        <CardHeader title="Needs your attention" icon={<BadgeCheck />} subtitle={attentionCount ? `${attentionCount} item${attentionCount === 1 ? '' : 's'}` : undefined} />
        <div className="px-2 pb-3">
          {attentionCount === 0 ? (
            <EmptyState className="mx-3 mb-2 border-none bg-success-soft/50 py-6" icon={<BadgeCheck />} title="You're all caught up">Nothing is waiting for you right now.</EmptyState>
          ) : (
            <ul className="space-y-0.5 stagger">
              {data.mentions.map((m) => (
                <AttentionRow key={m.id} icon={<AtSign />} tone="accent" href={m.resourceId && m.kind ? resourceHref(m.kind, m.resourceId) + (m.messageId ? `?m=${m.messageId}` : '') : '/inbox'}
                  title={<><b>{m.byName}</b> mentioned you{m.title ? <> in <b>{m.title}</b></> : null}</>} meta={<>{truncate(m.excerpt, 90)} · {ago(m.createdAt)}</>} />
              ))}
              {data.reviews.map((r) => (
                <AttentionRow key={r.id} icon={<FileText />} tone="ochre" href={`/docs/${r.id}`} title={<>Review requested: <b>{r.title}</b></>} meta={<><GroupTag code={r.groupCode} color={r.groupColor} /> {r.requestedAt ? ago(r.requestedAt) : ''}</>} />
              ))}
              {awaitingMe.map((r) => (
                <AttentionRow key={r.id} icon={<Waypoints />} tone="primary" href={`/hub/requests/${r.id}`} title={<>{r.requestingCode} asks for your input: <b>{r.title}</b></>} meta={<><StatusBadge status={r.requestStatus} map={REQUEST_STATUS} /> {r.dueDate ? `Due ${r.dueDate}` : ''}</>} />
              ))}
              {pendingAcks.map((a) => (
                <li key={a.id} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
                  <IconBubble tone="accent"><Megaphone /></IconBubble>
                  <Link href={`/announcements/${a.id}`} className="min-w-0 flex-1 text-sm"><span className="text-ink">Please acknowledge: <b>{a.title}</b></span></Link>
                  <AckButton id={a.id} />
                </li>
              ))}
              {data.rsvp.map((m) => (
                <AttentionRow key={m.id} icon={<CalendarCheck />} tone="info" href={`/meetings/${m.id}`} title={<>Reply to invitation: <b>{m.title}</b></>} meta={fmtDateTime(m.startsAt, tz, 'EEE d MMM, HH:mm')} />
              ))}
              {overdue.map((t) => (
                <AttentionRow key={t.id} icon={<ListChecks />} tone="danger" href={`/tasks/${t.id}`} title={<>Overdue: <b>{t.title}</b></>} meta={`Was due ${t.dueDate}`} />
              ))}
              {data.questions.map((q) => (
                <AttentionRow key={q.id} icon={<CircleQuestionMark />} tone="ochre" href={`/messages/${q.channelId}?m=${q.id}`} title={<>Unanswered question in <b>#{q.channel}</b></>} meta={<>{q.authorName}: “{truncate(q.body.replace(/@\[([^\]]+)\]\([^)]+\)/g, '@$1'), 80)}”</>} />
              ))}
            </ul>
          )}
        </div>
      </Card>
    ),
    tasks: (
      <Card key="tasks">
        <CardHeader title="My tasks" icon={<ListChecks />} action={<Link href="/tasks" className="text-xs text-primary hover:underline">All tasks →</Link>} />
        <div className="px-2 pb-3">{data.tasks.length ? data.tasks.slice(0, 6).map((t) => <TaskItem key={t.id} t={t} />) : <EmptyState className="mx-3 mb-2" title="No open tasks">Tasks assigned to you appear here.</EmptyState>}</div>
      </Card>
    ),
    meetings: (
      <Card key="meetings">
        <CardHeader title="Upcoming meetings" icon={<CalendarDays />} subtitle={`Shown in your time zone (${tz})`} action={<Link href="/calendar" className="text-xs text-primary hover:underline">Calendar →</Link>} />
        <div className="px-2 pb-3">{data.meetings.length ? data.meetings.map((m) => <MeetingItem key={m.id} m={m} tz={tz} />) : <EmptyState className="mx-3 mb-2" title="No meetings in the next three weeks" />}</div>
      </Card>
    ),
    announcements: (
      <Card key="announcements">
        <CardHeader title="Announcements" icon={<Megaphone />} action={<Link href="/announcements" className="text-xs text-primary hover:underline">All →</Link>} />
        <div className="space-y-2 px-4 pb-4">
          {data.announcements.length === 0 && <p className="text-sm text-muted">No announcements.</p>}
          {data.announcements.slice(0, 3).map((a) => (
            <Link key={a.id} href={`/announcements/${a.id}`} className="block rounded-xl border border-line bg-surface-2/40 p-3 transition hover:border-accent/40 hover:bg-surface-2">
              <div className="flex items-center gap-2">
                {a.importance !== 'normal' && <Badge tone={a.importance === 'urgent' ? 'danger' : 'accent'}>{a.importance === 'urgent' ? 'Urgent' : 'Important'}</Badge>}
                <GroupTag code={a.groupCode ?? 'Action'} color={a.groupColor ?? '#163020'} />
                <span className="ml-auto text-xs text-muted">{ago(a.publishedAt)}</span>
              </div>
              <div className="mt-1.5 font-medium text-ink">{a.title}</div>
              <p className="mt-0.5 line-clamp-2 text-sm text-muted">{a.body}</p>
            </Link>
          ))}
        </div>
      </Card>
    ),
    requests: (
      <Card key="requests">
        <CardHeader title="Collaboration requests" icon={<Waypoints />} action={<Link href="/hub" className="text-xs text-primary hover:underline">Hub →</Link>} />
        <div className="px-2 pb-3">
          {data.requests.length === 0 && <p className="px-3 pb-2 text-sm text-muted">No open requests involving your groups.</p>}
          {data.requests.map((r) => (
            <Link key={r.id} href={`/hub/requests/${r.id}`} className="flex items-center gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
              <span className="flex items-center gap-1"><GroupTag code={r.requestingCode} color={r.requestingColor} /><ArrowRight className="h-3 w-3 text-muted" />{r.targets.map((t) => <GroupTag key={t.code} code={t.code} color={t.color} />)}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink">{r.title}</span>
              <StatusBadge status={r.requestStatus} map={REQUEST_STATUS} />
            </Link>
          ))}
        </div>
      </Card>
    ),
    documents: (
      <Card key="documents">
        <CardHeader title="Recently modified" icon={<FileText />} action={<Link href="/repository" className="text-xs text-primary hover:underline">Repository →</Link>} />
        <div className="px-2 pb-3">{data.docs.map((d) => <ResourceItem key={d.id} r={d} compact />)}</div>
      </Card>
    ),
    recent: (
      <Card key="recent">
        <CardHeader title="Recently opened" icon={<Clock />} />
        <SimpleList items={data.recent} empty="Items you open appear here." />
      </Card>
    ),
    bookmarks: (
      <Card key="bookmarks">
        <CardHeader title="Saved items" icon={<Bookmark />} />
        <SimpleList items={data.bookmarks} empty="Use the bookmark button on any document, file or page to save it here." />
      </Card>
    ),
    groups: (
      <Card key="groups">
        <CardHeader title="My Working Groups" icon={<Users />} />
        <div className="grid gap-2 px-4 pb-4 sm:grid-cols-2">
          {user.groups.map((g) => (
            <Link key={g.groupId} href={`/wg/${g.slug}`} className="card-hover group rounded-sm border border-line bg-surface p-3" style={{ borderLeft: `3px solid ${g.color}` }}>
              <div className="flex items-center justify-between"><GroupTag code={g.code} color={g.color} /><span className="text-[11px] text-muted">{g.role === 'leader' ? 'Leader' : g.role === 'co_leader' ? 'Co-leader' : g.role === 'observer' ? 'Observer' : 'Member'}</span></div>
              <div className="mt-2 line-clamp-2 text-sm font-medium text-ink">{g.name}</div>
            </Link>
          ))}
          {user.groups.length === 0 && <p className="text-sm text-muted">You are not a member of a group yet.</p>}
        </div>
      </Card>
    ),
    activity: (
      <Card key="activity">
        <CardHeader title="Activity in my groups" icon={<Activity />} />
        <div className="px-2 pb-3"><ActivityFeed items={data.activity} tz={tz} /></div>
      </Card>
    ),
  };

  const order = [...(data.prefs?.order ?? []), ...HOME_WIDGETS.map((w) => w.key)].filter((k, i, a) => a.indexOf(k) === i && k in widgets);
  const visible = order.filter(show);
  const main = visible.filter((k) => ['attention', 'tasks', 'documents', 'activity', 'requests'].includes(k));
  const side = visible.filter((k) => !main.includes(k));

  return (
    <div>
      {sp.welcome && (
        <div className="mb-6 rounded-2xl border border-accent/30 bg-accent-soft/60 p-5 animate-rise">
          <p className="font-display text-xl font-semibold text-ink">Welcome to SystOHm Connect, {firstName}!</p>
          <p className="mt-1 text-sm text-ink-2">Three quick steps: <Link href="/settings" className="underline">complete your profile</Link> so colleagues can find your expertise, open your <Link href={user.groups[0] ? `/wg/${user.groups[0].slug}` : '/people'} className="underline">Working Group</Link>, and read the <Link href="/help" className="underline">short guide</Link>.</p>
        </div>
      )}
      <header className="mb-7 flex flex-col gap-4 md:flex-row md:items-end md:justify-between animate-rise">
        <div>
          <p className="text-sm text-muted">{fmtDateTime(new Date(), tz, 'EEEE d MMMM yyyy')}</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-ink sm:text-[2.35rem]">{greeting(tz)}, {firstName}.</h1>
          <p className="mt-1.5 text-ink-2">
            {attentionCount > 0 ? <>You have <b className="text-accent">{attentionCount} thing{attentionCount === 1 ? '' : 's'}</b> waiting for you</> : 'Nothing urgent is waiting for you'}
            {data.meetings[0] ? <>, and your next meeting is <Link className="underline-grow font-medium text-ink" href={`/meetings/${data.meetings[0].id}`}>{data.meetings[0].title}</Link> on {fmtDateTime(data.meetings[0].startsAt, tz, 'EEEE')}.</> : '.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <LinkButton href="/catch-up" variant="accent"><Sparkles className="h-4 w-4" /> Catch up{data.newCount > 0 && <span className="rounded-full bg-white/25 px-1.5 text-xs">{data.newCount}</span>}</LinkButton>
          <HomeCustomise widgets={HOME_WIDGETS.map((w) => ({ ...w }))} hidden={[...hidden]} order={order} />
        </div>
      </header>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="space-y-5 stagger">{main.map((k) => widgets[k])}</div>
        <div className="space-y-5 stagger">{side.map((k) => widgets[k])}</div>
      </div>
    </div>
  );
}

const TONES: Record<string, string> = {
  accent: 'bg-accent-soft text-accent', ochre: 'bg-ochre-soft text-ochre', primary: 'bg-primary-soft text-primary',
  info: 'bg-info-soft text-info', danger: 'bg-danger-soft text-danger', success: 'bg-success-soft text-success',
};
function IconBubble({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&>svg]:h-4 [&>svg]:w-4 ${TONES[tone] ?? TONES.primary}`}>{children}</span>;
}

function AttentionRow({ icon, tone, href, title, meta }: { icon: React.ReactNode; tone: string; href: string; title: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 rounded-xl px-3 py-2 transition hover:bg-surface-2">
        <IconBubble tone={tone}>{icon}</IconBubble>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink [&_b]:font-semibold">{title}</span>
          {meta && <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">{meta}</span>}
        </span>
        <ArrowRight className="h-4 w-4 text-muted" />
      </Link>
    </li>
  );
}

function SimpleList({ items, empty }: { items: { id: string; kind: string; title: string; groupCode: string | null; groupColor: string | null }[]; empty: string }) {
  if (!items.length) return <p className="px-5 pb-4 text-sm text-muted">{empty}</p>;
  return (
    <ul className="px-2 pb-3">
      {items.map((i) => (
        <li key={i.id}>
          <Link href={resourceHref(i.kind, i.id)} className="flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm hover:bg-surface-2">
            <KindIcon kind={i.kind} className="text-muted" />
            <span className="min-w-0 flex-1 truncate text-ink">{i.title}</span>
            <GroupTag code={i.groupCode} color={i.groupColor} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
