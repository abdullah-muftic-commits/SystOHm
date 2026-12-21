import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Flag, AtSign, Waypoints, Megaphone, ListChecks, CalendarDays, FileText, Bookmark, Users, Activity, CircleQuestionMark, Clock, ArrowRight, BadgeCheck, CalendarCheck } from 'lucide-react';
import { RsvpButtons } from '@/components/views/meetings-client';
import { loadDeadlines } from '@/lib/coordination';
import { requireUser, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listTasks, listMeetings, listResources, listActivity, listRequests, listAnnouncements } from '@/lib/queries';
import { Card, CardHeader, EmptyState, GroupTag, Badge, LinkButton } from '@/components/ui';
import { TaskItem, MeetingItem, ResourceItem, ActivityFeed, KindIcon, StatusBadge } from '@/components/items';
import { REQUEST_STATUS } from '@/lib/queries';
import { fmtDateTime, ago } from '@/lib/time';
import { resourceHref, truncate } from '@/lib/utils';
import { HomeCustomise } from './home-customise';
import { ActionNetwork, type NetLink } from '@/components/views/action-network';
import { IconCatchUp } from '@/components/icons/nav-icons';
import { AckButton } from './announcements/ack-button';

import { HOME_WIDGETS, secondaryWidgets } from '@/lib/home-widgets';
import { getSettings } from '@/lib/settings';

export const metadata = { title: 'Home' };

export default async function Home({ searchParams }: { searchParams: Promise<{ welcome?: string; all?: string }> }) {
  const user = await requireUser();
  if (user.isGuest) redirect('/guest');
  const sp = await searchParams;
  const tz = user.timezone;
  const settings = await getSettings();
  const coordinator = can(user, 'coordination.dashboard') && settings.modules.coordination !== false;
  const led = user.groups.filter(g => ['leader', 'co_leader'].includes(g.role)).map(g => g.groupId);
  const today = fmtDateTime(new Date(), tz, 'yyyy-MM-dd');
  const data = await asUser(user.id, async (tx) => {
    const [prefs] = await tx<{ homeLayout: { hidden?: string[]; order?: string[] } | null }[]>`select home_layout from user_preferences where user_id = ${user.id}`;
    const tasks = await listTasks(tx, { userId: user.id, limit: 6 });
    const meetings = await listMeetings(tx, user.id, { confirmed: true, from: new Date(), to: new Date(Date.now() + 21 * 86400_000), limit: 6 });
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
       where m.mentioned_user_id = ${user.id} and m.read_at is null order by m.created_at desc`;
    const requests = await listRequests(tx, user.id, { open: true, limit: 6 });
    // The network on Home: every active group, and the open requests between groups this member may see.
    const netGroups = await tx<{ slug: string; code: string; name: string; color: string; kind: string }[]>`
      select slug, code, name, color, kind::text from groups where archived_at is null and kind in ('wg', 'committee') order by sort_order, code`;
    const netRequests = await listRequests(tx, user.id, { open: true, limit: 24 });
    const announcements = await listAnnouncements(tx, user.id, { limit: 3 });
    // The action queue is independent of the small recent-activity previews.
    const pendingAcks = await listAnnouncements(tx, user.id, { pendingAck: true, limit: null });
    const awaitingMe = await listRequests(tx, user.id, { responder: true, limit: null });
    const overdue = await listTasks(tx, { userId: user.id, overdueBefore: today, limit: null });
    const reviews = await tx<{ id: string; title: string; groupCode: string | null; groupColor: string | null; ownerGroupId: string; owner: string | null; requestedAt: Date | null }[]>`
      select r.id, r.title, g.code as group_code, g.color as group_color, r.owner_group_id, app.display_name(r.created_by) as owner, d.review_requested_at as requested_at
        from documents d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id
       where r.status = 'under_review' and r.deleted_at is null and (r.created_by <> ${user.id} or r.created_by is null)
         and (app.is_group_leader(r.owner_group_id) or exists (select 1 from notifications n where n.user_id = ${user.id} and n.resource_id = r.id and n.type = 'review_request'))
       order by d.review_requested_at desc nulls last`;
    const questions = await tx<{ id: string; channelId: string; channel: string; body: string; authorName: string | null; createdAt: Date }[]>`
      select m.id, m.channel_id, r.title as channel, m.body, app.display_name(m.author_id) as author_name, m.created_at
        from messages m join resources r on r.id = m.channel_id
       where m.is_question and m.answered_at is null and m.deleted_at is null and m.thread_root_id is null and m.author_id <> ${user.id}
         and r.owner_group_id = any(${user.groups.map((g) => g.groupId)}::uuid[])
         and not exists (select 1 from messages x where x.thread_root_id = m.id)
       order by m.created_at desc limit 4`;
    const rsvp = await tx<{ id: string; title: string; startsAt: Date }[]>`
      select r.id, r.title, m.starts_at from meeting_participants p join meetings m on m.resource_id = p.meeting_id join resources r on r.id = p.meeting_id
       where p.user_id = ${user.id} and p.rsvp = 'invited' and m.starts_at > now() and r.deleted_at is null and m.meeting_status <> 'cancelled' order by m.starts_at`;
    const since = user.catchUpFrom ?? new Date(Date.now() - 7 * 86400_000);
    const [{ n: newCount }] = await tx<{ n: number }[]>`select count(*)::int as n from activity_events where created_at > ${since} and actor_id is distinct from ${user.id}`;
    const activity = await listActivity(tx, { groupIds: user.groups.map((g) => g.groupId), limit: 12 });
    const deadlines = coordinator ? await loadDeadlines(tx) : null;
    const leadership = led.length ? await tx<{ id: string; title: string; owner: string | null; due: string | null; code: string }[]>`
      select distinct r.id, r.title, g.code, c.due_date::text as due,
        coalesce((select string_agg(app.display_name(p.user_id), ', ') from collab_request_people p
          where p.request_id = r.id and p.side = 'responder'), 'Unassigned') as owner
      from collab_request_targets t join groups g on g.id = t.group_id
      join collab_requests c on c.resource_id = t.request_id join resources r on r.id = t.request_id
      where t.group_id = any(${led}::uuid[]) and r.deleted_at is null and t.response_status in ('pending','accepted')
        and c.request_status not in ('completed','declined','cancelled')
      order by due nulls last` : [];
    return { netGroups, netRequests, overdue, pendingAcks, awaitingMe, deadlines, leadership, prefs: prefs?.homeLayout ?? null, tasks, meetings, docs, recent, bookmarks, mentions, requests, announcements, reviews, questions, rsvp, newCount, activity };
  });

  // A member's own choice wins; otherwise the administrator's default set applies (empty = everything shown).
  const available = HOME_WIDGETS.filter(w => (w.key !== 'followup' || coordinator) && (w.key !== 'leadership' || led.length));
  const homeDefault = settings.dashboards.homeDefault;
  const defaults = homeDefault.length ? available.map(w => w.key).filter(k => !homeDefault.includes(k)) : [];
  const hidden = new Set(data.prefs?.hidden ?? defaults);
  const show = (k: string) => !hidden.has(k);
  const { pendingAcks, awaitingMe, overdue } = data;
  const groupReviews = data.reviews.filter(x => led.includes(x.ownerGroupId));
  const personalReviews = show('leadership') ? data.reviews.filter(x => !led.includes(x.ownerGroupId)) : data.reviews;
  const actions = [
    ...overdue.map((t) => (
      <AttentionRow key={t.id} icon={<ListChecks />} tone="danger" href={`/tasks/${t.id}`} title={<>Overdue: <b>{t.title}</b></>} meta={`Was due ${t.dueDate}`} />
    )),
    ...data.mentions.map((m) => (
      <AttentionRow key={m.id} icon={<AtSign />} tone="accent" href={m.resourceId && m.kind ? resourceHref(m.kind, m.resourceId) + (m.messageId ? `?m=${m.messageId}` : '') : '/inbox'}
        title={<><b>{m.byName}</b> mentioned you{m.title ? <> in <b>{m.title}</b></> : null}</>} meta={<>{truncate(m.excerpt, 90)} · {ago(m.createdAt)}</>} />
    )),
    ...personalReviews.map((r) => (
      <AttentionRow key={r.id} icon={<FileText />} tone="ochre" href={`/docs/${r.id}`} title={<>Review requested: <b>{r.title}</b></>} meta={<><GroupTag code={r.groupCode} color={r.groupColor} /> {r.requestedAt ? ago(r.requestedAt) : ''}</>} />
    )),
    ...awaitingMe.map((r) => (
      <AttentionRow key={r.id} icon={<Waypoints />} tone="primary" href={`/hub/requests/${r.id}`} title={<>{r.requestingCode} asks for your input: <b>{r.title}</b></>} meta={<><StatusBadge status={r.requestStatus} map={REQUEST_STATUS} /> {r.dueDate ? `Due ${r.dueDate}` : ''}</>} />
    )),
    ...pendingAcks.map((a) => (
      <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-2 hover:bg-surface-2">
        <IconBubble tone="accent"><Megaphone /></IconBubble>
        <Link href={`/announcements/${a.id}`} className="min-w-0 flex-[1_1_10rem] text-sm"><span className="text-ink">Please acknowledge: <b>{a.title}</b></span></Link>
        <AckButton id={a.id} />
      </li>
    )),
    ...data.rsvp.map((m) => (
      <li key={m.id} className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-3 hover:bg-surface-2">
        <IconBubble tone="info"><CalendarCheck /></IconBubble>
        <Link href={'/meetings/' + m.id} className="min-w-0 flex-[1_1_12rem] text-sm">
          <b>{m.title}</b><span className="block text-muted">Invitation · {fmtDateTime(m.startsAt, tz, 'EEE d MMM, HH:mm')} · {startsIn(m.startsAt)}</span>
        </Link>
        <RsvpButtons id={m.id} current="invited" />
      </li>
    )),
  ];
  const attentionCount = actions.length;

  const followup = data.deadlines?.overdue ?? [];
  const widgets: Record<string, React.ReactNode> = {
    followup: <Card key="followup">
      <CardHeader title="Needs follow-up" icon={<Flag />} action={<Link className="text-sm text-primary" href="/coordination">Coordination centre</Link>} />
      <ul className="px-2 pb-3">{followup.slice(0, 5).map(x => <AttentionRow key={x.id} icon={<Clock />} tone="danger" href={resourceHref(x.kind, x.id)}
        title={x.title} meta={[x.groupCode, x.who || 'Unassigned', 'Overdue ' + fmtDateTime(x.date, tz, 'd MMM')].filter(Boolean).join(' · ')} />)}
        {!followup.length && <li className="px-3 text-sm text-muted">No overdue work in your groups.</li>}</ul>
      {followup.length > 5 && <Link className="block px-5 pb-4 text-sm" href="/coordination?show=all#overdue">Review all {followup.length} overdue items</Link>}
    </Card>,
    leadership: <Card key="leadership">
      <CardHeader title="Group reviews and requests" icon={<Users />} action={<Link className="text-sm" href="/hub">Open Hub</Link>} />
      <ul className="px-2 pb-3">
        {data.leadership.map(x => <AttentionRow key={x.id + x.code} icon={<Waypoints />} tone="accent" href={'/hub/requests/' + x.id}
          title={x.title} meta={x.code + ' · ' + x.owner + ' · ' + (x.due ? 'Due ' + x.due : 'No deadline')} />)}
        {groupReviews.map(x => <AttentionRow key={x.id} icon={<FileText />} tone="ochre"
          href={'/docs/' + x.id} title={x.title} meta={[x.groupCode, x.owner, 'Review requested', x.requestedAt && ago(x.requestedAt)].filter(Boolean).join(' · ')} />)}
        {!data.leadership.length && !groupReviews.length && <li className="px-3 text-sm text-muted">No pending reviews or incoming requests.</li>}
      </ul>
    </Card>,
    questions: <Card key="questions">
      <CardHeader title="Open group questions" icon={<CircleQuestionMark />} action={<Link href="/messages" className="text-sm">Messages</Link>} />
      <ul className="px-2 pb-3">
              {data.questions.map((q) => (
                <AttentionRow key={q.id} icon={<CircleQuestionMark />} tone="ochre" href={`/messages/${q.channelId}?m=${q.id}`} title={<>Unanswered question in <b>#{q.channel}</b></>} meta={<>{q.authorName}: “{truncate(q.body.replace(/@\[([^\]]+)\]\([^)]+\)/g, '@$1'), 80)}”</>} />
              ))}
        {!data.questions.length && <li className="px-3 text-sm text-muted">No unanswered questions in your groups.</li>}
      </ul>
    </Card>,
    attention: (
      <Card key="attention" className="overflow-hidden">
        <CardHeader title="Needs a response" icon={<BadgeCheck />} subtitle={attentionCount ? `${attentionCount} item${attentionCount === 1 ? '' : 's'}` : undefined} />
        <div className="px-2 pb-3">
          {attentionCount === 0 ? (
            <EmptyState className="mx-3 mb-2 border-none bg-success-soft/50 py-6" icon={<BadgeCheck />} title="You're all caught up">No personal replies are due.</EmptyState>
          ) : (
            <><ul className="space-y-1">
              {sp.all === 'attention' ? actions : actions.slice(0, 5)}
            </ul>{attentionCount > 5 && <Link className="block px-3 pt-3 text-sm font-medium text-primary" href={sp.all === 'attention' ? '/' : '/?all=attention'}>{sp.all === 'attention' ? "Show fewer" : "View all " + attentionCount}</Link>}</>
          )}
        </div>
      </Card>
    ),
    tasks: (
      <Card key="tasks">
        <CardHeader title="My tasks" icon={<ListChecks />} action={<Link href="/tasks" className="text-xs text-primary hover:underline">All tasks</Link>} />
        <div className="px-2 pb-3">{data.tasks.length ? data.tasks.map((t) => <TaskItem interactive key={t.id} t={t} />) : <EmptyState className="mx-3 mb-2" title="No open tasks">Tasks assigned to you appear here.</EmptyState>}</div>
      </Card>
    ),
    meetings: (
      <Card key="meetings">
        <CardHeader title="Confirmed meetings" icon={<CalendarDays />} subtitle={`Shown in your time zone (${tz})`} action={<Link href="/calendar" className="text-xs text-primary hover:underline">Calendar</Link>} />
        <div className="px-2 pb-3">{data.meetings.length ? data.meetings.map((m) => <MeetingItem key={m.id} m={m} tz={tz} />) : <p className="px-3 pb-2 text-sm text-muted">No confirmed meetings in the next three weeks. <Link href="/calendar?view=list" className="underline">Browse group events</Link></p>}</div>
      </Card>
    ),
    announcements: (
      <Card key="announcements">
        <CardHeader title="Announcements" icon={<Megaphone />} action={<Link href="/announcements" className="text-xs text-primary hover:underline">All</Link>} />
        <div className="space-y-2 px-4 pb-4">
          {data.announcements.length === 0 && <p className="text-sm text-muted">No announcements.</p>}
          {data.announcements.map((a) => (
            <Link key={a.id} href={`/announcements/${a.id}`} className="block rounded-xl border border-line bg-surface-2/40 p-3 transition hover:border-accent/40 hover:bg-surface-2">
              <div className="flex items-center gap-2">
                {a.importance !== 'normal' && <Badge tone={a.importance === 'urgent' ? 'danger' : 'accent'}>{a.importance === 'urgent' ? 'Urgent' : 'Important'}</Badge>}
                <GroupTag code={a.groupCode ?? 'Action'} color={a.groupColor ?? '#7FD1C7'} />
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
        <CardHeader title="Collaboration requests" icon={<Waypoints />} action={<Link href="/hub" className="text-xs text-primary hover:underline">Hub</Link>} />
        <div className="px-2 pb-3">
          {data.requests.length === 0 && <p className="px-3 pb-2 text-sm text-muted">No open requests involving your groups.</p>}
          {data.requests.map((r) => (
            <Link key={r.id} href={`/hub/requests/${r.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2 hover:bg-surface-2">
              <span className="flex items-center gap-1"><GroupTag code={r.requestingCode} color={r.requestingColor} /><ArrowRight className="h-3 w-3 text-muted" />{r.targets.map((t) => <GroupTag key={t.code} code={t.code} color={t.color} />)}</span>
              <span className="min-w-0 flex-[1_1_10rem] truncate text-sm text-ink">{r.title}</span>
              <StatusBadge status={r.requestStatus} map={REQUEST_STATUS} />
            </Link>
          ))}
        </div>
      </Card>
    ),
    documents: (
      <Card key="documents">
        <CardHeader title="Recently modified" icon={<FileText />} action={<Link href="/repository" className="text-xs text-primary hover:underline">Repository</Link>} />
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

  const mine = new Set(user.groups.map((g) => g.code));
  const networkGroups = data.netGroups.map((g) => ({ ...g, mine: mine.has(g.code) }));
  const networkLinks: NetLink[] = data.netRequests.flatMap((r) => r.targets.map((t) => ({ id: r.id, from: r.requestingCode, to: t.code, title: r.title, due: r.dueDate })));
  const order = [...(data.prefs?.order ?? []), ...available.map((w) => w.key)].filter((k, i, a) => a.indexOf(k) === i && available.some(w => w.key === k));
  const visible = order.filter(show);
  const main = visible.filter((k) => !secondaryWidgets.has(k));
  const side = visible.filter((k) => !main.includes(k));

  return (
    <div>
      {sp.welcome && (
        <div className="mb-6 rounded-2xl border border-accent/30 bg-accent-soft/60 p-5 animate-rise">
          <p className="font-display text-xl text-ink">Getting started</p>
          <p className="mt-1 text-sm text-ink-2">Three quick steps: <Link href="/settings" className="underline">complete your profile</Link> so colleagues can find your expertise, open your <Link href={user.groups[0] ? `/wg/${user.groups[0].slug}` : '/people'} className="underline">Working Group</Link>, and read the <Link href="/help" className="underline">short guide</Link>.</p>
        </div>
      )}
      <header className="card mb-6 grid grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] animate-rise">
        <div className="flex flex-col justify-between gap-5 p-5 sm:gap-8 sm:p-8">
          <div>
            <h1 className="font-display text-[1.75rem] leading-[1.08] text-ink sm:mt-3 sm:text-[2.75rem]">The Action this week</h1>
            <p className="mt-3 max-w-[34rem] text-[15px] leading-relaxed text-ink-2">
              {fmtDateTime(new Date(), tz, 'EEEE d MMMM')}. {attentionCount > 0 ? <>You have <b className="font-medium text-ink">{attentionCount} item{attentionCount === 1 ? '' : 's'}</b> waiting for you</> : 'No personal replies are due'}
              {data.meetings[0] ? <>, and your next confirmed meeting is <Link className="underline-grow font-medium text-ink" href={`/meetings/${data.meetings[0].id}`}>{data.meetings[0].title}</Link> on {fmtDateTime(data.meetings[0].startsAt, tz, 'EEEE d MMM, HH:mm')}.</> : '.'}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-4 border-t border-line pt-4 sm:pt-5">
            {([['Updates since your last visit', data.newCount], ['Waiting for your reply', attentionCount], ['Open requests between groups', networkLinks.length ? new Set(networkLinks.map((l) => l.id)).size : 0]] as const).map(([l, n]) => (
              <div key={l} className="min-w-0"><dt className="min-h-8 text-[12px] leading-4 text-muted">{l}</dt><dd className="mt-1 font-mono text-[22px] leading-7 tabular-nums text-ink sm:mt-2 sm:text-[28px] sm:leading-8">{n}</dd></div>
            ))}
          </dl>
          <div className="flex flex-wrap items-center gap-2">
            <LinkButton href="/catch-up" variant="primary"><IconCatchUp className="h-4 w-4" /> Catch up{data.newCount > 0 && <span className="font-mono text-xs opacity-80">{data.newCount}</span>}</LinkButton>
            <HomeCustomise defaults={defaults} widgets={available.map((w) => ({ ...w }))} hidden={[...hidden]} order={order} />
          </div>
        </div>
        <div className="field relative hidden border-t border-line bg-bg-grain md:block lg:border-l lg:border-t-0">
          <div className="absolute left-5 top-4 text-[13px] text-ink-2">Working Groups and open requests</div>
          <div className="h-[340px] px-2 pt-6 sm:h-[400px] lg:h-full lg:min-h-[440px]"><ActionNetwork groups={networkGroups} links={networkLinks} /></div>
        </div>
      </header>
      <div className={'home-stream flex min-w-0 flex-col gap-5 ' + (main.length && side.length ? 'lg:grid lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]' : '')}>
        {[main, side].filter(col => col.length).map(col => (
          <div key={col[0]} className="contents lg:block lg:min-w-0 lg:space-y-5">
            {col.map(k => <div key={k} className="min-w-0" style={{ order: visible.indexOf(k) }}>{widgets[k]}</div>)}
          </div>
        ))}
      </div>
    </div>
  );
}

/** How soon an invited meeting starts, so the cost of not answering is visible. */
function startsIn(d: Date) {
  const days = Math.ceil((new Date(d).getTime() - Date.now()) / 86400_000);
  return days <= 0 ? 'starts today' : days === 1 ? 'starts tomorrow' : `starts in ${days} days`;
}

/** Icons take the text colour; urgency is carried by the item's own wording, not by a coloured tile. */
function IconBubble({ children }: { tone?: string; children: React.ReactNode }) {
  return <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-ink-2 [&>svg]:h-4 [&>svg]:w-4">{children}</span>;
}

function AttentionRow({ icon, tone, href, title, meta }: { icon: React.ReactNode; tone: string; href: string; title: React.ReactNode; meta?: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 rounded-xl px-3 py-2 transition hover:bg-surface-2">
        <IconBubble tone={tone}>{icon}</IconBubble>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm text-ink [&_b]:font-medium">{title}</span>
          {meta && <span className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted">{meta}</span>}
        </span>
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
