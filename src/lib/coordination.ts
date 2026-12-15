/**
 * Action-wide coordination centre (section 18).
 *
 * Everything here runs inside the viewer's RLS transaction. A coordinator therefore sees only the
 * groups their coordinator_access grants, and the Chair sees operational records (tasks, meetings,
 * deliverables, decisions) but not documents or conversations. Communication activity comes from
 * app.group_comm_stats(), which returns weekly volumes only.
 */
import 'server-only';
import type { Tx } from './db';
import { deliverableProgress, type Progress } from './progress';
import { resourceHref } from './utils';

export type GroupStatus = {
  id: string; code: string; name: string; color: string; slug: string; kind: string;
  openTasks: number; overdueTasks: number; completedTasks30: number; deliverables: number; avgProgress: number | null;
  nextMeeting: { id: string; title: string; startsAt: Date } | null; lastActivity: Date | null;
  incomingOpen: number; outgoingOpen: number; weekly: number[]; lastMessageAt: Date | null; leaders: { id: string; name: string }[];
};
export type Signal = {
  key: string; severity: 'high' | 'medium' | 'low'; kind: 'overdue' | 'request' | 'dependency' | 'quiet' | 'deliverable' | 'review' | 'duplicate';
  title: string; detail: string; href: string | null; groupCode: string | null; groupColor: string | null; contacts: { id: string; name: string }[];
};
export type Dated = { id: string; kind: string; title: string; date: Date; groupCode: string | null; groupColor: string | null; who: string | null; whoId: string | null; status: string | null };

const DAY = 86_400_000;

export async function loadGroupStatus(tx: Tx): Promise<GroupStatus[]> {
  const groups = await tx<Omit<GroupStatus, 'weekly' | 'lastMessageAt'>[]>`
    select g.id, g.code, g.name, g.color, g.slug, g.kind::text,
      (select count(*)::int from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null where r.owner_group_id = g.id and t.task_status not in ('completed')) as open_tasks,
      (select count(*)::int from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null where r.owner_group_id = g.id and t.task_status not in ('completed','on_hold') and t.due_date < current_date) as overdue_tasks,
      (select count(*)::int from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null where r.owner_group_id = g.id and t.completed_at > now() - interval '30 days') as completed_tasks30,
      (select count(*)::int from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null where d.responsible_group_id = g.id) as deliverables,
      null::int as avg_progress,
      (select json_build_object('id', r.id, 'title', r.title, 'startsAt', m.starts_at) from meetings m join resources r on r.id = m.resource_id and r.deleted_at is null
        where r.owner_group_id = g.id and m.starts_at > now() and m.meeting_status <> 'cancelled' order by m.starts_at limit 1) as next_meeting,
      (select max(a.created_at) from activity_events a where a.group_id = g.id) as last_activity,
      (select count(*)::int from collab_request_targets t join collab_requests c on c.resource_id = t.request_id join resources r on r.id = t.request_id and r.deleted_at is null
        where t.group_id = g.id and c.request_status not in ('completed','declined','cancelled')) as incoming_open,
      (select count(*)::int from collab_requests c join resources r on r.id = c.resource_id and r.deleted_at is null
        where c.requesting_group_id = g.id and c.request_status not in ('completed','declined','cancelled')) as outgoing_open,
      coalesce((select json_agg(json_build_object('id', m.user_id, 'name', app.display_name(m.user_id)) order by m.role)
        from group_memberships m where m.group_id = g.id and m.role in ('leader','co_leader')), '[]') as leaders
      from groups g where g.archived_at is null and g.kind <> 'network' order by g.sort_order`;
  const stats = await tx<{ groupId: string; weekStart: Date; messages: number; lastMessageAt: Date | null }[]>`select group_id, week_start, messages, last_message_at from app.group_comm_stats(8)`;
  const delivs = await tx<{ id: string; gid: string }[]>`select d.resource_id as id, d.responsible_group_id as gid from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null`;
  const prog = await deliverableProgress(tx, delivs.map((d) => d.id));
  return groups.map((g) => {
    const s = stats.filter((x) => x.groupId === g.id);
    const ps = delivs.filter((d) => d.gid === g.id).map((d) => prog[d.id]?.percent).filter((x): x is number => x != null);
    return { ...g, nextMeeting: g.nextMeeting ? { ...g.nextMeeting, startsAt: new Date(g.nextMeeting.startsAt) } : null,
      weekly: s.map((x) => x.messages), lastMessageAt: s[0]?.lastMessageAt ?? null, avgProgress: ps.length ? Math.round(ps.reduce((a, b) => a + b, 0) / ps.length) : null };
  });
}

export async function loadDeadlines(tx: Tx, days = 30): Promise<{ upcoming: Dated[]; overdue: Dated[] }> {
  const rows = await tx<(Dated & { overdue: boolean })[]>`
    select * from (
      select r.id, 'task' as kind, r.title, t.due_date::timestamptz as date, g.code as group_code, g.color as group_color,
             app.display_name(t.responsible_id) as who, t.responsible_id as who_id, t.task_status as status, t.due_date < current_date as overdue
        from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
       where t.task_status not in ('completed','on_hold') and t.due_date is not null and t.due_date < current_date + ${days}::int
      union all
      select r.id, 'milestone', r.title, m.due_date::timestamptz, g.code, g.color, null, null, case when m.achieved_at is null then 'open' else 'achieved' end, m.due_date < current_date
        from milestones m join resources r on r.id = m.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
       where m.achieved_at is null and m.due_date < current_date + ${days}::int
      union all
      select r.id, 'deliverable', d.code || ' · ' || r.title, d.due_date::timestamptz, g.code, g.color, app.display_name(d.responsible_user_id), d.responsible_user_id, r.status, d.due_date < current_date
        from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null left join groups g on g.id = d.responsible_group_id
       where d.due_date is not null and d.due_date < current_date + ${days}::int and r.status not in ('approved','archived')
      union all
      select r.id, 'collab_request', r.title, c.due_date::timestamptz, g.code, g.color, app.display_name(r.created_by), r.created_by, c.request_status, c.due_date < current_date
        from collab_requests c join resources r on r.id = c.resource_id and r.deleted_at is null join groups g on g.id = c.requesting_group_id
       where c.due_date is not null and c.due_date < current_date + ${days}::int and c.request_status not in ('completed','declined','cancelled')
    ) x order by date`;
  return { overdue: rows.filter((r) => r.overdue), upcoming: rows.filter((r) => !r.overdue) };
}

export async function loadSignals(tx: Tx, groups: GroupStatus[]): Promise<Signal[]> {
  const out: Signal[] = [];
  const leadersOf = (code: string | null) => groups.find((g) => g.code === code)?.leaders ?? [];
  // 1. Requests waiting for a response for more than a week.
  const waiting = await tx<{ id: string; title: string; age: number; fromCode: string; fromColor: string; targetCode: string; targetLeaders: { id: string; name: string }[] }[]>`
    select r.id, r.title, extract(day from now() - r.created_at)::int as age, gq.code as from_code, gq.color as from_color, g.code as target_code,
           coalesce((select json_agg(json_build_object('id', m.user_id, 'name', app.display_name(m.user_id))) from group_memberships m where m.group_id = g.id and m.role in ('leader','co_leader')), '[]') as target_leaders
      from collab_request_targets t join collab_requests c on c.resource_id = t.request_id join resources r on r.id = t.request_id and r.deleted_at is null
      join groups g on g.id = t.group_id join groups gq on gq.id = c.requesting_group_id
     where t.response_status = 'pending' and c.request_status not in ('completed','declined','cancelled') and r.created_at < now() - interval '7 days'`;
  for (const w of waiting) out.push({ key: `req:${w.id}:${w.targetCode}`, severity: w.age > 21 ? 'high' : 'medium', kind: 'request', title: `${w.targetCode} has not responded to “${w.title}”`,
    detail: `Asked by ${w.fromCode} ${w.age} days ago.`, href: resourceHref('collab_request', w.id), groupCode: w.targetCode, groupColor: null, contacts: w.targetLeaders });
  // 2. Unresolved dependencies, especially where the item depended on is late.
  const deps = await tx<{ id: string; status: string; note: string | null; fromId: string; fromKind: string; fromTitle: string; toId: string; toKind: string; toTitle: string; toCode: string | null; toColor: string | null; toLate: boolean; ownerId: string | null; ownerName: string | null }[]>`
    select d.id, d.status, d.note, f.id as from_id, f.kind::text as from_kind, f.title as from_title, t.id as to_id, t.kind::text as to_kind, t.title as to_title, g.code as to_code, g.color as to_color,
           coalesce((select tk.due_date < current_date and tk.task_status <> 'completed' from tasks tk where tk.resource_id = t.id),
                    (select dl.due_date < current_date from deliverables dl where dl.resource_id = t.id), false) as to_late,
           coalesce((select tk.responsible_id from tasks tk where tk.resource_id = t.id), (select dl.responsible_user_id from deliverables dl where dl.resource_id = t.id), t.created_by) as owner_id,
           app.display_name(coalesce((select tk.responsible_id from tasks tk where tk.resource_id = t.id), (select dl.responsible_user_id from deliverables dl where dl.resource_id = t.id), t.created_by)) as owner_name
      from resource_dependencies d join resources f on f.id = d.from_id and f.deleted_at is null join resources t on t.id = d.to_id and t.deleted_at is null
      left join groups g on g.id = t.owner_group_id where d.status <> 'resolved'`;
  for (const d of deps) if (d.status === 'blocked' || d.toLate) out.push({ key: `dep:${d.id}`, severity: d.status === 'blocked' ? 'high' : 'medium', kind: 'dependency',
    title: `“${d.fromTitle}” is ${d.status === 'blocked' ? 'blocked' : 'waiting'} on “${d.toTitle}”`, detail: d.note ?? (d.toLate ? 'The item it depends on is past its due date.' : 'Marked as blocked.'),
    href: resourceHref(d.fromKind, d.fromId), groupCode: d.toCode, groupColor: d.toColor, contacts: d.ownerId ? [{ id: d.ownerId, name: d.ownerName ?? 'Owner' }] : [] });
  // 3. Overdue tasks grouped by group, so one late group is one signal rather than a wall of items.
  for (const g of groups) if (g.overdueTasks > 0) out.push({ key: `over:${g.id}`, severity: g.overdueTasks >= 3 ? 'high' : 'medium', kind: 'overdue',
    title: `${g.overdueTasks} overdue task${g.overdueTasks === 1 ? '' : 's'} in ${g.code}`, detail: 'Past their due date and not completed.', href: `/tasks?group=${g.slug}&due=overdue`,
    groupCode: g.code, groupColor: g.color, contacts: g.leaders });
  // 4. Working groups whose discussion channels have gone quiet.
  for (const g of groups) {
    if (g.kind !== 'wg') continue;
    const quietDays = g.lastMessageAt ? Math.floor((Date.now() - new Date(g.lastMessageAt).getTime()) / DAY) : null;
    if (quietDays === null || quietDays > 14) out.push({ key: `quiet:${g.id}`, severity: quietDays === null || quietDays > 30 ? 'medium' : 'low', kind: 'quiet',
      title: `${g.code} discussions have been quiet`, detail: quietDays === null ? 'No messages in group channels yet.' : `Last message in a group channel ${quietDays} days ago.`,
      href: `/wg/${g.slug}/discussions`, groupCode: g.code, groupColor: g.color, contacts: g.leaders });
  }
  // 5. Deliverables due within 60 days with less than half the work done.
  const dl = await tx<{ id: string; code: string; title: string; due: Date; gcode: string | null; gcolor: string | null; rid: string | null; rname: string | null }[]>`
    select d.resource_id as id, d.code, r.title, d.due_date::timestamptz as due, g.code as gcode, g.color as gcolor, d.responsible_user_id as rid, app.display_name(d.responsible_user_id) as rname
      from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null left join groups g on g.id = d.responsible_group_id
     where d.due_date between current_date and current_date + 60 and r.status not in ('approved','archived','submitted')`;
  const prog: Record<string, Progress> = await deliverableProgress(tx, dl.map((d) => d.id));
  for (const d of dl) if ((prog[d.id]?.percent ?? 0) < 50) out.push({ key: `dl:${d.id}`, severity: 'medium', kind: 'deliverable',
    title: `${d.code} is due ${new Date(d.due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${prog[d.id]?.percent ?? 0}%`, detail: prog[d.id]?.basis ?? '',
    href: resourceHref('deliverable', d.id), groupCode: d.gcode, groupColor: d.gcolor, contacts: d.rid ? [{ id: d.rid, name: d.rname ?? '' }] : leadersOf(d.gcode) });
  // 6. Reviews that have been waiting more than a week.
  const reviews = await tx<{ id: string; kind: string; title: string; since: Date; gcode: string | null; gcolor: string | null; byId: string | null; byName: string | null }[]>`
    select r.id, r.kind::text, r.title, coalesce(d.review_requested_at, r.updated_at) as since, g.code as gcode, g.color as gcolor, d.review_requested_by as by_id, app.display_name(d.review_requested_by) as by_name
      from resources r left join documents d on d.resource_id = r.id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and r.status = 'under_review' and coalesce(d.review_requested_at, r.updated_at) < now() - interval '7 days'`;
  for (const r of reviews) out.push({ key: `rev:${r.id}`, severity: 'low', kind: 'review', title: `“${r.title}” has been under review for ${Math.floor((Date.now() - new Date(r.since).getTime()) / DAY)} days`,
    detail: 'Reviewers may need a reminder.', href: resourceHref(r.kind, r.id), groupCode: r.gcode, groupColor: r.gcolor, contacts: r.byId ? [{ id: r.byId, name: r.byName ?? '' }] : leadersOf(r.gcode) });
  // 7. Possibly overlapping work in different groups (similar titles).
  const dup = await tx<{ aId: string; aKind: string; aTitle: string; aCode: string; bId: string; bTitle: string; bCode: string; sim: number }[]>`
    select a.id as a_id, a.kind::text as a_kind, a.title as a_title, ga.code as a_code, b.id as b_id, b.title as b_title, gb.code as b_code, round(similarity(a.title, b.title)::numeric, 2)::float as sim
      from resources a join resources b on a.id < b.id and a.owner_group_id <> b.owner_group_id and a.kind = b.kind and similarity(a.title, b.title) > 0.45
      join groups ga on ga.id = a.owner_group_id join groups gb on gb.id = b.owner_group_id
     where a.deleted_at is null and b.deleted_at is null and a.kind in ('document','project','task','map','deliverable')
     order by sim desc limit 5`;
  for (const d of dup) out.push({ key: `dup:${d.aId}:${d.bId}`, severity: 'low', kind: 'duplicate', title: `Possible overlap between ${d.aCode} and ${d.bCode}`,
    detail: `“${d.aTitle}” and “${d.bTitle}” look similar (${Math.round(d.sim * 100)}% title match).`, href: `/search?q=${encodeURIComponent(d.aTitle)}`, groupCode: null, groupColor: null, contacts: [...leadersOf(d.aCode).slice(0, 1), ...leadersOf(d.bCode).slice(0, 1)] });
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export type FeedFilters = { groupId?: string | null; kind?: string | null; from?: Date | null; to?: Date | null; personId?: string | null; projectId?: string | null; deliverableId?: string | null; limit?: number; before?: number | null };
export type FeedRow = { id: number; actorId: string | null; actorName: string | null; verb: string; resourceId: string | null; resourceKind: string | null; resourceTitle: string | null; groupCode: string | null; groupColor: string | null; summary: string; createdAt: Date };

/** Consolidated chronological activity feed with the filters asked for in section 18. */
export async function loadFeed(tx: Tx, f: FeedFilters): Promise<FeedRow[]> {
  const n = <T,>(v: T | null | undefined) => (v === undefined ? null : v);
  return tx<FeedRow[]>`
    select a.id::int, a.actor_id, app.display_name(a.actor_id) as actor_name, a.verb, a.resource_id, r.kind::text as resource_kind, r.title as resource_title,
           g.code as group_code, g.color as group_color, a.summary, a.created_at
      from activity_events a left join resources r on r.id = a.resource_id left join groups g on g.id = a.group_id
     where (${n(f.groupId)}::uuid is null or a.group_id = ${n(f.groupId)}::uuid)
       and (${n(f.kind)}::text is null or r.kind::text = ${n(f.kind)})
       and (${n(f.from)}::timestamptz is null or a.created_at >= ${n(f.from)}::timestamptz)
       and (${n(f.to)}::timestamptz is null or a.created_at < ${n(f.to)}::timestamptz)
       and (${n(f.before)}::bigint is null or a.id < ${n(f.before)}::bigint)
       and (${n(f.personId)}::uuid is null or a.actor_id = ${n(f.personId)}::uuid
            or exists (select 1 from tasks t where t.resource_id = a.resource_id and (t.responsible_id = ${n(f.personId)}::uuid
                       or exists (select 1 from task_assignees ta where ta.task_id = t.resource_id and ta.user_id = ${n(f.personId)}::uuid))))
       and (${n(f.projectId)}::uuid is null or a.resource_id = ${n(f.projectId)}::uuid or r.project_id = ${n(f.projectId)}::uuid)
       and (${n(f.deliverableId)}::uuid is null or a.resource_id = ${n(f.deliverableId)}::uuid
            or exists (select 1 from tasks t where t.resource_id = a.resource_id and t.deliverable_id = ${n(f.deliverableId)}::uuid)
            or exists (select 1 from milestones m where m.resource_id = a.resource_id and m.deliverable_id = ${n(f.deliverableId)}::uuid))
     order by a.id desc limit ${f.limit ?? 60}`;
}

/** Nodes and edges for the dependency map: groups → projects/deliverables, plus explicit dependencies and requests. */
export async function loadDependencyMap(tx: Tx) {
  const items = await tx<{ id: string; kind: string; title: string; code: string | null; groupId: string | null; extraGroups: string[]; status: string; due: Date | null; late: boolean }[]>`
    select r.id, r.kind::text, r.title, d.code, coalesce(d.responsible_group_id, r.owner_group_id) as group_id,
           coalesce((select array_agg(rg.group_id::text) from resource_groups rg where rg.resource_id = r.id), '{}') as extra_groups, r.status,
           coalesce(d.due_date, p.ends_on)::timestamptz as due, coalesce(d.due_date < current_date and r.status not in ('approved','archived'), false) as late
      from resources r left join deliverables d on d.resource_id = r.id left join projects p on p.resource_id = r.id
     where r.deleted_at is null and r.kind in ('project','deliverable') and r.archived_at is null`;
  const links = await tx<{ fromId: string; toId: string; kind: string; status: string; note: string | null }[]>`
    select d.from_id, d.to_id, 'dependency' as kind, d.status, d.note from resource_dependencies d
      join resources a on a.id = d.from_id and a.deleted_at is null join resources b on b.id = d.to_id and b.deleted_at is null
    union all
    select distinct r.project_id, t.deliverable_id, 'contributes', 'open', null::text from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null
     where r.project_id is not null and t.deliverable_id is not null
    union all
    select l.from_id, l.to_id, 'link', 'open', l.relation from resource_links l
      join resources a on a.id = l.from_id and a.deleted_at is null and a.kind in ('project','deliverable')
      join resources b on b.id = l.to_id and b.deleted_at is null and b.kind in ('project','deliverable')`;
  const requests = await tx<{ fromGroup: string; toGroup: string; open: number; total: number }[]>`
    select c.requesting_group_id as from_group, t.group_id as to_group,
           count(*) filter (where c.request_status not in ('completed','declined','cancelled'))::int as open, count(*)::int as total
      from collab_requests c join resources r on r.id = c.resource_id and r.deleted_at is null join collab_request_targets t on t.request_id = c.resource_id
     group by 1, 2`;
  return { items, links, requests };
}

export type ReportGroup = {
  id: string; code: string; name: string; color: string;
  tasksCompleted: { id: string; title: string }[]; tasksCreated: number; overdue: number;
  meetings: { id: string; title: string; startsAt: Date; status: string }[]; decisions: { id: string; title: string; status: string; decidedOn: Date | null }[];
  docsApproved: { id: string; title: string }[]; requestsOpened: number; requestsClosed: number; messages: number;
  deliverables: { id: string; code: string; title: string; due: Date | null; status: string; progress: Progress | null }[];
};

/** Data for weekly, monthly and grant-period coordination reports, limited to what the viewer may see. */
export async function loadReport(tx: Tx, from: Date, to: Date) {
  const groups = await tx<{ id: string; code: string; name: string; color: string }[]>`select id, code, name, color from groups where archived_at is null and kind <> 'network' order by sort_order`;
  const weeks = Math.min(52, Math.max(1, Math.ceil((Date.now() - from.getTime()) / (7 * DAY)) + 1));
  const [done, created, overdue, meetings, decisions, approved, reqOpen, reqClosed, comm, delivs] = await Promise.all([
    tx<{ gid: string; id: string; title: string }[]>`select r.owner_group_id as gid, r.id, r.title from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null where t.completed_at >= ${from} and t.completed_at < ${to} order by t.completed_at`,
    tx<{ gid: string; n: number }[]>`select r.owner_group_id as gid, count(*)::int as n from resources r where r.kind = 'task' and r.deleted_at is null and r.created_at >= ${from} and r.created_at < ${to} group by 1`,
    tx<{ gid: string; n: number }[]>`select r.owner_group_id as gid, count(*)::int as n from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null where t.task_status not in ('completed','on_hold') and t.due_date < least(${to}::date, current_date) group by 1`,
    tx<{ gid: string; id: string; title: string; startsAt: Date; status: string }[]>`select r.owner_group_id as gid, r.id, r.title, m.starts_at, m.meeting_status as status from meetings m join resources r on r.id = m.resource_id and r.deleted_at is null where m.starts_at >= ${from} and m.starts_at < ${to} order by m.starts_at`,
    tx<{ gid: string; id: string; title: string; status: string; decidedOn: Date | null }[]>`select coalesce(d.proposed_by_group, r.owner_group_id) as gid, r.id, r.title, d.decision_status as status, d.decided_on from decisions d join resources r on r.id = d.resource_id and r.deleted_at is null
        where (d.decided_on >= ${from}::date and d.decided_on < ${to}::date) or (r.updated_at >= ${from} and r.updated_at < ${to} and d.decision_status in ('consultation','voting'))`,
    tx<{ gid: string; id: string; title: string }[]>`select r.owner_group_id as gid, r.id, r.title from document_versions v join resources r on r.id = v.resource_id and r.deleted_at is null where v.kind = 'approval' and v.created_at >= ${from} and v.created_at < ${to}`,
    tx<{ gid: string; n: number }[]>`select c.requesting_group_id as gid, count(*)::int as n from collab_requests c join resources r on r.id = c.resource_id and r.deleted_at is null where r.created_at >= ${from} and r.created_at < ${to} group by 1`,
    tx<{ gid: string; n: number }[]>`select c.requesting_group_id as gid, count(*)::int as n from collab_requests c join resources r on r.id = c.resource_id and r.deleted_at is null where c.closed_at >= ${from} and c.closed_at < ${to} group by 1`,
    tx<{ groupId: string; weekStart: Date; messages: number }[]>`select group_id, week_start, messages from app.group_comm_stats(${weeks})`,
    tx<{ gid: string; id: string; code: string; title: string; due: Date | null; status: string }[]>`select d.responsible_group_id as gid, r.id, d.code, r.title, d.due_date::timestamptz as due, r.status from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null order by d.due_date nulls last`,
  ]);
  const prog = await deliverableProgress(tx, delivs.map((d) => d.id));
  const fromWeek = new Date(from.getTime() - 7 * DAY);
  const rows: ReportGroup[] = groups.map((g) => ({
    ...g,
    tasksCompleted: done.filter((x) => x.gid === g.id).map(({ id, title }) => ({ id, title })),
    tasksCreated: created.find((x) => x.gid === g.id)?.n ?? 0,
    overdue: overdue.find((x) => x.gid === g.id)?.n ?? 0,
    meetings: meetings.filter((x) => x.gid === g.id),
    decisions: decisions.filter((x) => x.gid === g.id),
    docsApproved: approved.filter((x) => x.gid === g.id),
    requestsOpened: reqOpen.find((x) => x.gid === g.id)?.n ?? 0,
    requestsClosed: reqClosed.find((x) => x.gid === g.id)?.n ?? 0,
    messages: comm.filter((c) => c.groupId === g.id && new Date(c.weekStart) >= fromWeek && new Date(c.weekStart) < to).reduce((a, c) => a + c.messages, 0),
    deliverables: delivs.filter((d) => d.gid === g.id).map((d) => ({ ...d, progress: prog[d.id] ?? null })),
  }));
  const status = await loadGroupStatus(tx);
  const signals = await loadSignals(tx, status);
  const feed = await loadFeed(tx, { from, to, limit: 40 });
  return { groups: rows, signals, feed };
}

export function reportRange(type: string, periods: { code: string; name: string; startsOn: Date; endsOn: Date }[], periodCode?: string | null, anchor = new Date()) {
  if (type === 'period') {
    const p = periods.find((x) => x.code === periodCode) ?? periods.find((x) => new Date(x.startsOn) <= anchor && anchor <= new Date(x.endsOn)) ?? periods[0];
    if (p) return { type, from: new Date(p.startsOn), to: new Date(new Date(p.endsOn).getTime() + DAY), label: `${p.name} (${p.code})`, period: p.code };
  }
  if (type === 'monthly') {
    const from = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    const to = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 1));
    return { type, from, to, label: from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), period: null };
  }
  const d = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate()));
  const from = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
  const to = new Date(from.getTime() + 7 * DAY);
  const f = (x: Date) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return { type: 'weekly', from, to, label: `Week of ${f(from)} – ${f(new Date(to.getTime() - DAY))}`, period: null };
}

/** Dependencies touching one item, in both directions, for the item's own page. */
export async function loadItemDependencies(tx: Tx, id: string) {
  const rows = await tx<{ id: string; status: 'open' | 'blocked' | 'resolved'; note: string | null; direction: 'out' | 'in'; otherId: string; otherKind: string; otherTitle: string; otherCode: string | null }[]>`
    select d.id, d.status, d.note, 'out' as direction, r.id as other_id, r.kind::text as other_kind, r.title as other_title, g.code as other_code
      from resource_dependencies d join resources r on r.id = d.to_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id where d.from_id = ${id}
    union all
    select d.id, d.status, d.note, 'in', r.id, r.kind::text, r.title, g.code
      from resource_dependencies d join resources r on r.id = d.from_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id where d.to_id = ${id}`;
  return rows.map((r) => ({ ...r, otherHref: resourceHref(r.otherKind, r.otherId) }));
}
