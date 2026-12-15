import 'server-only';
import type { Tx } from './db';
import { can, canGroup, type CurrentUser } from './auth';
import { getResource, type ResourceRow } from './resources';
import { readBlocks, type PageDraft } from './page-model';

/** Customisation (workspace navigation, page structure) is a separate right from editing content. Mirrors app.can_customise_u. */
export function canCustomise(u: CurrentUser, groupId: string | null | undefined) {
  if (!groupId || u.isGuest) return false;
  return canGroup(u, groupId, 'group.manage_workspace') || u.coordinatorAccess.some((c) => c.groupId === groupId && c.level === 'full') || can(u, 'groups.manage');
}

export type PageRow = { icon: string | null; cover: string | null; layout: unknown; draftLayout: unknown; width: 'narrow' | 'normal' | 'wide'; version: number;
  showInNav: boolean; navPosition: number; draftBy: string | null; draftByName: string | null; draftSavedAt: Date | null; publishedAt: Date | null; publishedByName: string | null };
export type TreeNode = { id: string; title: string; icon: string | null; parentId: string | null; showInNav: boolean; archived: boolean };

export async function loadPage(tx: Tx, id: string): Promise<{ r: ResourceRow; p: PageRow; crumbs: { id: string; title: string; icon: string | null }[]; tree: TreeNode[] } | null> {
  const r = await getResource(tx, id, 'page');
  if (!r || r.deletedAt) return null;
  const [p] = await tx<PageRow[]>`
    select icon, cover, layout, draft_layout, width, version, show_in_nav, nav_position, draft_by, app.display_name(draft_by) as draft_by_name, draft_saved_at,
           published_at, app.display_name(published_by) as published_by_name
      from pages where resource_id = ${id}`;
  if (!p) return null;
  // Ancestors (only those the viewer may see: RLS filters the rest, so a hidden parent never leaks its title).
  const crumbs = await tx<{ id: string; title: string; icon: string | null; depth: number }[]>`
    with recursive up(id, parent_id, depth) as (
      select r.id, r.parent_id, 0 from resources r where r.id = ${id}
      union all select r.id, r.parent_id, up.depth + 1 from resources r join up on r.id = up.parent_id where up.depth < 12 and r.kind = 'page')
    select r.id, r.title, pg.icon, up.depth from up join resources r on r.id = up.id join pages pg on pg.resource_id = r.id where up.depth > 0 order by up.depth desc`;
  // The page tree of the same group (or of the viewer's Action-wide pages), for the sidebar.
  const tree = await tx<TreeNode[]>`
    select r.id, r.title, pg.icon, r.parent_id, pg.show_in_nav, r.archived_at is not null as archived
      from pages pg join resources r on r.id = pg.resource_id
     where r.deleted_at is null and (r.owner_group_id is not distinct from ${r.ownerGroupId}::uuid)
       and (${r.ownerGroupId}::uuid is not null or r.visibility <> 'private' or r.created_by = app.uid())
     order by pg.nav_position, r.created_at limit 400`;
  return { r, p, crumbs: crumbs.map(({ depth: _d, ...c }) => c), tree };
}

export function publishedDraft(r: Pick<ResourceRow, 'title'>, p: PageRow): PageDraft {
  return { title: r.title, icon: p.icon, cover: p.cover, width: p.width, blocks: readBlocks(p.layout) };
}
export function currentDraft(r: Pick<ResourceRow, 'title'>, p: PageRow): PageDraft {
  if (!p.draftLayout) return publishedDraft(r, p);
  const d = p.draftLayout as Partial<PageDraft>;
  return { title: d.title ?? r.title, icon: d.icon ?? null, cover: d.cover ?? null, width: d.width ?? 'normal', blocks: readBlocks(d) };
}
