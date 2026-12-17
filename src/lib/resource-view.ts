import 'server-only';
import type { Tx } from './db';
import type { ResourceRow } from './resources';
import { resourceHref } from './utils';
import { listActivity } from './queries';

/** Loads everything the shared resource chrome needs (toolbar, sharing dialog, links, comments, activity). */
export async function loadResourceContext(tx: Tx, userId: string, r: ResourceRow, o: { comments?: boolean; activity?: boolean } = {}) {
  const [flags] = await tx<{ bookmarked: boolean; following: boolean }[]>`
    select exists (select 1 from bookmarks where user_id = ${userId} and resource_id = ${r.id}) as bookmarked,
           exists (select 1 from subscriptions where user_id = ${userId} and resource_id = ${r.id}) as following`;
  const allGroups = await tx<{ id: string; code: string; name: string; color: string }[]>`select id, code, name, color from groups where archived_at is null order by sort_order`;
  const sharedGroups = await tx<{ groupId: string; level: string; code: string }[]>`
    select rg.group_id, rg.level::text, g.code from resource_groups rg join groups g on g.id = rg.group_id where rg.resource_id = ${r.id} order by g.sort_order`;
  const grants = await tx<{ userId: string; name: string; level: string; isGuest: boolean; expiresAt: Date | null; canShare: boolean }[]>`
    select g.user_id, app.display_name(g.user_id) as name, g.level::text, u.is_guest, g.expires_at, g.can_share
      from resource_grants g join users u on u.id = g.user_id where g.resource_id = ${r.id}`;
  const links = await tx<{ linkId: string; id: string; kind: string; title: string; versionId: string | null; relation: string; direction: 'out' | 'in' }[]>`
    select l.id as link_id, r2.id, r2.kind::text, r2.title, l.relation, 'out' as direction, dv.id as version_id
      from resource_links l join resources r2 on r2.id = l.to_id
      left join document_versions dv on dv.resource_id = r2.id and l.relation = 'Evidence v' || dv.version_number
      where l.from_id = ${r.id} and r2.deleted_at is null
    union all
    select l.id, r2.id, r2.kind::text, r2.title, l.relation, 'in', null::uuid from resource_links l join resources r2 on r2.id = l.from_id where l.to_id = ${r.id} and r2.deleted_at is null`;
  const comments = o.comments === false ? [] : await tx<{ id: string; parentId: string | null; body: string; createdBy: string; authorName: string; createdAt: Date; resolvedAt: Date | null; anchorText: string | null; anchorId: string | null; kind: string; deletedAt: Date | null }[]>`
    select id, parent_id, body, created_by, app.display_name(created_by) as author_name, created_at, resolved_at, anchor_text, anchor_id, kind, deleted_at
      from comments where resource_id = ${r.id} order by created_at`;
  const activity = o.activity === false ? [] : await listActivity(tx, { resourceId: r.id, limit: 15 });
  const ownerGroup = allGroups.find((g) => g.id === r.ownerGroupId) ?? null;
  return {
    bookmarked: flags.bookmarked, following: flags.following,
    sharing: {
      visibility: r.visibility, memberLevel: r.memberLevel, actionLevel: r.actionLevel, ownerGroup, allGroups,
      sharedGroups: sharedGroups.map((s) => ({ groupId: s.groupId, level: s.level })),
      grants: grants.map((g) => ({ ...g, expiresAt: g.expiresAt ? new Date(g.expiresAt).toISOString() : null })),
      hasProject: !!r.projectId || r.kind === 'project',
    },
    sharedCodes: sharedGroups.map((s) => s.code),
    links: links.map((l) => ({ ...l, href: l.versionId ? '/docs/' + l.id + '/versions?view=' + l.versionId : resourceHref(l.kind, l.id) })),
    comments: comments.map((c) => ({ ...c, createdAt: new Date(c.createdAt).toISOString(), resolvedAt: c.resolvedAt ? new Date(c.resolvedAt).toISOString() : null, deletedAt: c.deletedAt ? new Date(c.deletedAt).toISOString() : null })),
    activity,
  };
}
