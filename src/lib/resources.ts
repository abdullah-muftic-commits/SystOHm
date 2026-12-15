import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Tx } from './db';
import { UserError } from './action';

export type Visibility = 'private' | 'project' | 'group' | 'selected_groups' | 'action' | 'external';
export type NewResource = {
  kind: string; title: string; description?: string | null; ownerGroupId?: string | null; projectId?: string | null;
  parentId?: string | null; visibility?: Visibility; memberLevel?: 'view' | 'comment' | 'edit'; actionLevel?: 'view' | 'comment' | 'edit';
  category?: string | null; tags?: string[]; status?: string; metadata?: Record<string, unknown>;
  sharedGroups?: { groupId: string; level?: 'view' | 'comment' | 'edit' }[];
  grants?: { userId: string; level: 'view' | 'comment' | 'edit' | 'manage'; canShare?: boolean }[];
  searchText?: string | null; doi?: string | null; citation?: string | null; licence?: string | null; dataClassification?: string | null;
};

export async function createResource(tx: Tx, userId: string, r: NewResource): Promise<string> {
  const id = randomUUID();
  const title = r.title.trim();
  if (!title) throw new UserError('Please enter a title.');
  const vis = r.visibility ?? (r.ownerGroupId ? 'group' : 'private');
  await tx`insert into resources(id, kind, title, description, owner_group_id, project_id, parent_id, visibility, member_level, action_level,
                                 category, tags, status, metadata, created_by, updated_by, search_text, doi, citation, licence, data_classification)
           values (${id}, ${r.kind}, ${title.slice(0, 500)}, ${r.description ?? null}, ${r.ownerGroupId ?? null}, ${r.projectId ?? null},
                   ${r.parentId ?? null}, ${vis}, ${r.memberLevel ?? 'edit'}, ${r.actionLevel ?? 'view'}, ${r.category ?? null},
                   ${r.tags ?? []}, ${r.status ?? 'working'}, ${tx.json((r.metadata ?? {}) as never)}, ${userId}, ${userId},
                   ${r.searchText ?? null}, ${r.doi ?? null}, ${r.citation ?? null}, ${r.licence ?? null}, ${r.dataClassification ?? 'internal'})`;
  for (const g of r.sharedGroups ?? []) {
    if (g.groupId === r.ownerGroupId) continue;
    await tx`insert into resource_groups(resource_id, group_id, level, added_by) values (${id}, ${g.groupId}, ${g.level ?? 'view'}, ${userId}) on conflict do nothing`;
  }
  for (const g of r.grants ?? []) {
    if (g.userId === userId) continue;
    await tx`insert into resource_grants(resource_id, user_id, level, can_share, granted_by) values (${id}, ${g.userId}, ${g.level}, ${g.canShare ?? false}, ${userId})
             on conflict (resource_id, user_id) do update set level = excluded.level`;
  }
  return id;
}

export type ResourceRow = {
  id: string; kind: string; title: string; description: string | null; ownerGroupId: string | null; projectId: string | null;
  parentId: string | null; visibility: Visibility; memberLevel: string; actionLevel: string; status: string; category: string | null;
  tags: string[]; metadata: Record<string, unknown>; citation: string | null; doi: string | null; licence: string | null;
  dataClassification: string; locked: boolean; pinned: boolean; createdBy: string | null; createdAt: Date; updatedBy: string | null;
  updatedAt: Date; archivedAt: Date | null; deletedAt: Date | null; level: number; createdByName: string | null; updatedByName: string | null;
  groupCode: string | null; groupName: string | null; groupColor: string | null; groupSlug: string | null; canShare: boolean;
};

/** Loads a resource the current user may see, with their effective level. Returns null when not visible (RLS). */
export async function getResource(tx: Tx, id: string, kind?: string): Promise<ResourceRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [r] = await tx<ResourceRow[]>`
    select r.id, r.kind::text, r.title, r.description, r.owner_group_id, r.project_id, r.parent_id, r.visibility::text, r.member_level::text,
           r.action_level::text, r.status, r.category, r.tags, r.metadata, r.citation, r.doi, r.licence, r.data_classification, r.locked, r.pinned,
           r.created_by, r.created_at, r.updated_by, r.updated_at, r.archived_at, r.deleted_at,
           app.resource_level(r.id) as level, app.can_share(r.id) as can_share,
           app.display_name(r.created_by) as created_by_name, app.display_name(r.updated_by) as updated_by_name,
           g.code as group_code, g.name as group_name, g.color as group_color, g.slug as group_slug
      from resources r left join groups g on g.id = r.owner_group_id
     where r.id = ${id}`;
  if (!r) return null;
  if (kind && r.kind !== kind) return null;
  return r;
}

export async function requireLevel(tx: Tx, id: string, min: number, kind?: string): Promise<ResourceRow> {
  const r = await getResource(tx, id, kind);
  if (!r) throw new UserError('This item does not exist or you do not have access to it.');
  if (r.level < min) {
    const need = ['', 'view', 'comment on', 'edit', 'manage'][min];
    throw new UserError(r.locked && min === 3 ? 'This item is locked after approval. A manager must unlock it first.' : `You do not have permission to ${need} this item.`);
  }
  return r;
}

/** Marks that the current user viewed a resource (recent items) and logs confidential-access overrides. */
export async function touchView(tx: Tx, userId: string, id: string) {
  await tx`insert into recent_views(user_id, resource_id) values (${userId}, ${id})
           on conflict (user_id, resource_id) do update set viewed_at = now()`;
  const [o] = await tx<{ v: boolean }[]>`select app.access_is_override(${id}) as v`;
  if (o?.v) await tx`select app.audit('confidential_access.used', ${id}, null, null, null, null, true, null)`;
}
