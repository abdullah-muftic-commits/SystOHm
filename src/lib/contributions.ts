/**
 * Scientific contribution records (section 19).
 *
 * A record lists what a member did, with evidence, never a score. All queries run inside the
 * viewer's RLS transaction, so a colleague sees only entries about resources they may open, and a
 * member's self-recorded entries only when the member chose to share them.
 *
 * Deliberately absent: message counts, upload counts and edit counts. They do not measure scientific
 * contribution and must not be read as entitlement to authorship.
 */
import type { Tx } from './db';
import { resourceHref } from './utils';

export const CONTRIBUTION_CATEGORIES = {
  authorship: { label: 'Document authorship', help: 'Documents, maps and resources the person started.' },
  revision: { label: 'Substantive revisions', help: 'Named versions the person saved, marking a meaningful revision.' },
  review: { label: 'Scientific reviews', help: 'Reviews given in response to requests, and approved versions.' },
  task: { label: 'Completed tasks', help: 'Tasks marked done where the person was responsible or assigned.' },
  meeting: { label: 'Meeting participation', help: 'Meetings where attendance was recorded.' },
  deliverable: { label: 'Deliverable contributions', help: 'Deliverables the person is listed on or responsible for.' },
  cross_wg: { label: 'Cross-WG collaboration', help: 'Requests between groups the person worked on.' },
  training: { label: 'Training activities', help: 'Training schools, workshops and mentoring the person recorded.' },
  method: { label: 'Methodological resources', help: 'Frameworks, protocols and tools the person produced.' },
  other: { label: 'Other contributions', help: 'Anything else the person recorded.' },
} as const;
export type ContributionCategory = keyof typeof CONTRIBUTION_CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CONTRIBUTION_CATEGORIES) as ContributionCategory[];

const METHOD_CATEGORIES = ['Methodological frameworks', 'Systems thinking tools', 'Research protocols', 'Survey instruments'];

export type ContributionItem = {
  key: string;
  category: ContributionCategory;
  title: string;
  detail: string | null;
  date: Date;
  href: string | null;
  kind: string | null;
  groupCode: string | null;
  groupColor: string | null;
  creditRoles: string[];
  source: 'platform' | 'self';
  entryId?: string;
  shared?: boolean;
  link?: string | null;
};

type Row = { id: string; kind: string; title: string; date: Date; detail: string | null; code: string | null; color: string | null };

export async function loadContributions(tx: Tx, personId: string, opts: { from?: Date | null; to?: Date | null } = {}) {
  const from = opts.from ?? new Date('2000-01-01');
  const to = opts.to ?? new Date('2100-01-01');
  const items: ContributionItem[] = [];
  const push = (category: ContributionCategory, r: Row, extra: Partial<ContributionItem> = {}) =>
    items.push({ key: `${category}:${r.id}:${extra.detail ?? r.detail ?? ''}`, category, title: r.title, detail: r.detail, date: new Date(r.date),
      href: resourceHref(r.kind, r.id), kind: r.kind, groupCode: r.code, groupColor: r.color, creditRoles: [], source: 'platform', ...extra });

  // Credits are attached to items afterwards, so authorship rows show their CRediT roles.
  const credits = await tx<{ resourceId: string; roles: string[] }[]>`
    select c.resource_id, array_agg(distinct c.credit_role order by c.credit_role) as roles
      from contribution_credits c join resources r on r.id = c.resource_id and r.deleted_at is null
     where c.user_id = ${personId} group by c.resource_id`;
  const creditMap = new Map(credits.map((c) => [c.resourceId, c.roles]));

  const [authored, revisions, approvals, reviews, tasks, meetings, deliverables, cross, entries] = await Promise.all([
    tx<Row[]>`select r.id, r.kind::text, r.title, r.created_at as date, r.category as detail, g.code, g.color
        from resources r left join groups g on g.id = r.owner_group_id
       where r.created_by = ${personId} and r.deleted_at is null and r.kind in ('document','file','map','page','database')
         and r.created_at between ${from} and ${to}`,
    tx<Row[]>`select r.id, r.kind::text, r.title, max(v.created_at) as date,
             string_agg(coalesce(v.name, 'Version ' || v.version_number), ' · ' order by v.created_at) as detail, g.code, g.color
        from document_versions v join resources r on r.id = v.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
       where v.created_by = ${personId} and v.kind = 'named' and r.created_by is distinct from ${personId}
         and v.created_at between ${from} and ${to}
       group by r.id, r.kind, r.title, g.code, g.color`,
    tx<Row[]>`select r.id, r.kind::text, r.title, v.created_at as date, 'Approved version ' || v.version_number as detail, g.code, g.color
        from document_versions v join resources r on r.id = v.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
       where v.created_by = ${personId} and v.kind = 'approval' and v.created_at between ${from} and ${to}`,
    tx<Row[]>`select r.id, r.kind::text, r.title, coalesce(cr.closed_at, r.updated_at) as date, 'Review requested by ' || g.code as detail, g.code, g.color
        from collab_request_people p join collab_requests cr on cr.resource_id = p.request_id and cr.request_type = 'review'
        join resources r on r.id = p.request_id and r.deleted_at is null join groups g on g.id = cr.requesting_group_id
       where p.user_id = ${personId} and p.side = 'responder' and cr.request_status in ('responded','completed')
         and coalesce(cr.closed_at, r.updated_at) between ${from} and ${to}`,
    tx<Row[]>`select r.id, r.kind::text, r.title, t.completed_at as date, d.title as detail, g.code, g.color
        from tasks t join resources r on r.id = t.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
        left join resources d on d.id = t.deliverable_id
       where t.task_status = 'completed' and t.completed_at between ${from} and ${to}
         and (t.responsible_id = ${personId} or exists (select 1 from task_assignees a where a.task_id = t.resource_id and a.user_id = ${personId}))`,
    tx<Row[]>`select r.id, r.kind::text, r.title, m.starts_at as date, case when p.role = 'organiser' then 'Organiser' else null end as detail, g.code, g.color
        from meeting_participants p join meetings m on m.resource_id = p.meeting_id join resources r on r.id = p.meeting_id and r.deleted_at is null
        left join groups g on g.id = r.owner_group_id
       where p.user_id = ${personId} and p.attended is true and m.starts_at between ${from} and ${to}`,
    tx<(Row & { roles: string[] })[]>`select r.id, r.kind::text, r.title, r.updated_at as date,
             case when d.responsible_user_id = ${personId} then 'Responsible · ' || d.code else d.code end as detail,
             coalesce(dc.credit_roles, '{}') as roles, g.code, g.color
        from deliverables d join resources r on r.id = d.resource_id and r.deleted_at is null left join groups g on g.id = d.responsible_group_id
        left join deliverable_contributors dc on dc.deliverable_id = d.resource_id and dc.user_id = ${personId}
       where (dc.user_id is not null or d.responsible_user_id = ${personId})`,
    tx<Row[]>`select r.id, r.kind::text, r.title, max(r.updated_at) as date,
             string_agg(distinct case when p.side = 'requester' then 'Asked ' else 'Responded for ' end || coalesce(tg.codes, ''), ' · ') as detail, g.code, g.color
        from collab_request_people p join collab_requests cr on cr.resource_id = p.request_id
        join resources r on r.id = p.request_id and r.deleted_at is null join groups g on g.id = cr.requesting_group_id
        left join lateral (select string_agg(g2.code, ', ') as codes from collab_request_targets t join groups g2 on g2.id = t.group_id where t.request_id = cr.resource_id) tg on true
       where p.user_id = ${personId} and cr.request_type <> 'review' and cr.request_status not in ('cancelled')
         and r.created_at between ${from} and ${to}
       group by r.id, r.kind, r.title, g.code, g.color`,
    tx<{ id: string; category: ContributionCategory; title: string; description: string | null; occurredOn: Date; link: string | null; shared: boolean;
      creditRoles: string[]; resourceId: string | null; resourceKind: string | null; code: string | null; color: string | null }[]>`
      select e.id, e.category, e.title, e.description, e.occurred_on, e.link, e.shared, e.credit_roles, e.resource_id, r.kind::text as resource_kind, g.code, g.color
        from contribution_entries e left join resources r on r.id = e.resource_id left join groups g on g.id = e.group_id
       where e.user_id = ${personId} and e.occurred_on between ${from}::date and ${to}::date`,
  ]);

  for (const r of authored) push(METHOD_CATEGORIES.includes(r.detail ?? '') ? 'method' : 'authorship', r, { creditRoles: creditMap.get(r.id) ?? [] });
  for (const r of revisions) push('revision', r, { creditRoles: creditMap.get(r.id) ?? [] });
  for (const r of approvals) push('review', r);
  for (const r of reviews) push('review', r);
  for (const r of tasks) push('task', r, { detail: r.detail ? `For ${r.detail}` : null });
  for (const r of meetings) push('meeting', r);
  for (const r of deliverables) push('deliverable', r, { creditRoles: r.roles.length ? r.roles : creditMap.get(r.id) ?? [] });
  for (const r of cross) push('cross_wg', r);
  // Credits on resources not already listed (for example a document someone else started).
  const listed = new Set(items.map((i) => i.href));
  if (credits.length) {
    const extra = await tx<Row[]>`select r.id, r.kind::text, r.title, max(c.recorded_at) as date, null::text as detail, g.code, g.color
        from contribution_credits c join resources r on r.id = c.resource_id and r.deleted_at is null left join groups g on g.id = r.owner_group_id
       where c.user_id = ${personId} and c.recorded_at between ${from} and ${to} group by r.id, r.kind, r.title, g.code, g.color`;
    for (const r of extra) if (!listed.has(resourceHref(r.kind, r.id))) push(r.kind === 'deliverable' ? 'deliverable' : 'authorship', r, { detail: 'Credited contributor', creditRoles: creditMap.get(r.id) ?? [] });
  }
  for (const e of entries) {
    items.push({ key: `self:${e.id}`, category: e.category, title: e.title, detail: e.description, date: new Date(e.occurredOn),
      href: e.resourceId && e.resourceKind ? resourceHref(e.resourceKind, e.resourceId) : null, kind: e.resourceKind, groupCode: e.code, groupColor: e.color,
      creditRoles: e.creditRoles, source: 'self', entryId: e.id, shared: e.shared, link: e.link });
  }
  items.sort((a, b) => b.date.getTime() - a.date.getTime());
  return items;
}

export function groupByCategory(items: ContributionItem[]) {
  const m = new Map<ContributionCategory, ContributionItem[]>();
  for (const k of CATEGORY_KEYS) m.set(k, []);
  for (const i of items) m.get(i.category)!.push(i);
  return m;
}
