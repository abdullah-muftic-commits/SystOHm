'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireMember, can } from '@/lib/auth';
import { asUser, type Tx } from '@/lib/db';
import { asActor } from '@/lib/privileged';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, broadcast } from '@/lib/events';
import { canCustomise } from '@/lib/pages';
import { PAGE_TEMPLATES, parseDraft, readBlocks, pageText, COVERS, type PageDraft, type Block } from '@/lib/page-model';

const UUID = /^[0-9a-f-]{36}$/;

async function nextPosition(tx: Tx, groupId: string | null, parentId: string | null) {
  const [m] = await tx<{ max: number | null }[]>`
    select max(pg.nav_position) as max from pages pg join resources r on r.id = pg.resource_id
     where r.owner_group_id is not distinct from ${groupId}::uuid and r.parent_id is not distinct from ${parentId}::uuid`;
  return (m?.max ?? 0) + 1;
}

/** Fresh ids so blocks copied from templates or other pages never share identities. */
const reId = (blocks: Block[]) => blocks.map((b) => ({ ...b, id: Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6) }));

export async function createPage(fd: FormData) {
  const res = await run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title').slice(0, 300);
    if (!title) throw new UserError('Give the page a title.');
    const parentId = optStr(fd, 'parent_id');
    let groupId = optStr(fd, 'group_id');
    const scope = str(fd, 'scope'); // 'group' | 'action' | 'private'
    const tplKey = str(fd, 'template') || 'blank';
    const membersEdit = fd.get('members_edit') === 'on';

    // Template content is read with the creator's own rights.
    const fromTemplate = async (tx: Tx, g: string | null): Promise<{ blocks: Block[]; icon: string | null; cover: string | null }> => {
      if (tplKey.startsWith('db:')) {
        const [t] = await tx<{ content: unknown }[]>`select content from templates where key = ${tplKey.slice(3)} and kind = 'page' and archived_at is null`;
        if (!t) throw new UserError('This template is no longer available.');
        return { blocks: reId(readBlocks(t.content)), icon: null, cover: null };
      }
      const t = PAGE_TEMPLATES[tplKey] ?? PAGE_TEMPLATES.blank;
      return { blocks: t.build(g), icon: t.icon, cover: t.cover };
    };

    const insertPage = async (tx: Tx, rid: string, g: string | null, parent: string | null, nav: boolean, tpl: { blocks: Block[]; icon: string | null; cover: string | null }) => {
      await tx`insert into pages(resource_id, icon, cover, layout, show_in_nav, nav_position, published_by, published_at)
               values (${rid}, ${tpl.icon}, ${tpl.cover}, ${tx.json({ blocks: tpl.blocks } as never)}, ${nav}, ${await nextPosition(tx, g, parent)}, ${u.id}, now())`;
      await tx`update resources set search_text = ${pageText({ title, blocks: tpl.blocks })} where id = ${rid}`;
      await audit(tx, 'page.created', { resourceId: rid, groupId: g, new: { title, template: tplKey, parentId: parent, inNavigation: nav } });
      await activity(tx, 'created', rid, g, `created the page “${title}”`);
    };

    if (parentId) {
      if (!UUID.test(parentId)) throw new UserError('Unknown parent page.');
      return asUser(u.id, async (tx) => {
        const parent = await requireLevel(tx, parentId, 3, 'page');
        const tpl = await fromTemplate(tx, parent.ownerGroupId);
        const rid = await createResource(tx, u.id, { kind: 'page', title, parentId, ownerGroupId: parent.ownerGroupId, visibility: parent.visibility,
          memberLevel: membersEdit ? 'edit' : (parent.memberLevel as 'view' | 'edit'), actionLevel: parent.actionLevel as 'view', category: 'Page' });
        // Sub-pages share their parent's audience, including any explicitly shared groups.
        await tx`insert into resource_groups(resource_id, group_id, level, added_by) select ${rid}, group_id, level, ${u.id} from resource_groups where resource_id = ${parentId} on conflict do nothing`;
        await insertPage(tx, rid, parent.ownerGroupId, parentId, false, tpl);
        return rid;
      });
    }

    if (scope === 'group') {
      if (!groupId || !UUID.test(groupId)) throw new UserError('Choose a group.');
      const member = u.groups.some((g) => g.groupId === groupId && g.role !== 'observer');
      const customise = canCustomise(u, groupId);
      if (!member && !customise) throw new UserError('You can only add pages to groups you belong to.');
      const nav = fd.get('nav') === 'on' && customise;
      const make = async (tx: Tx) => {
        const tpl = await fromTemplate(tx, groupId);
        const rid = await createResource(tx, u.id, { kind: 'page', title, ownerGroupId: groupId, visibility: 'group', memberLevel: membersEdit ? 'edit' : 'view', category: 'Page' });
        await insertPage(tx, rid, groupId, null, nav, tpl);
        return rid;
      };
      // People who may customise the workspace but are not members (administrators, authorised coordinators) create through
      // the privileged connection after the explicit check above; everyone else is bound by row-level security.
      return member ? asUser(u.id, make) : asActor(u.id, make);
    }

    groupId = null;
    if (scope === 'action') {
      if (!can(u, 'platform.configure') && !can(u, 'knowledge.manage')) throw new UserError('Action-wide pages are created by administrators or the knowledge-base maintainers.');
      return asActor(u.id, async (tx) => {
        const tpl = await fromTemplate(tx, null);
        const rid = await createResource(tx, u.id, { kind: 'page', title, visibility: 'action' as Visibility, actionLevel: membersEdit ? 'edit' : 'view', category: 'Page' });
        await insertPage(tx, rid, null, null, false, tpl);
        return rid;
      });
    }
    return asUser(u.id, async (tx) => {
      const tpl = await fromTemplate(tx, null);
      const rid = await createResource(tx, u.id, { kind: 'page', title, visibility: 'private', category: 'Page' });
      await insertPage(tx, rid, null, null, false, tpl);
      return rid;
    });
  });
  if (res.ok && res.data) { revalidatePath('/', 'layout'); redirect(`/pages/${res.data}/edit`); }
  return res;
}

/** Autosave of the working copy. Uses the page version to refuse silent overwrites of someone else's newer draft. */
export async function saveDraft(id: string, raw: unknown, baseVersion: number) {
  return run(async () => {
    const u = await requireMember();
    const d = parseDraft(raw);
    return asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'page');
      const [row] = await tx<{ version: number }[]>`
        update pages set draft_layout = ${tx.json(d as never)}, draft_by = ${u.id}, draft_saved_at = now(), version = version + 1
         where resource_id = ${id} and version = ${baseVersion} returning version`;
      if (!row) throw new UserError('Someone else changed this page while you were editing. Copy any recent changes, then reload to continue from their version.');
      return { version: row.version };
    });
  });
}

export async function publishPage(id: string, raw: unknown, baseVersion: number) {
  return run(async () => {
    const u = await requireMember();
    const d: PageDraft = parseDraft(raw);
    const out = await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'page');
      const [row] = await tx<{ version: number }[]>`
        update pages set layout = ${tx.json({ blocks: d.blocks } as never)}, icon = ${d.icon}, cover = ${d.cover && d.cover in COVERS ? d.cover : null}, width = ${d.width},
               draft_layout = null, draft_by = null, draft_saved_at = null, published_by = ${u.id}, published_at = now(), version = version + 1
         where resource_id = ${id} and version = ${baseVersion} returning version`;
      if (!row) throw new UserError('Someone else changed this page while you were editing. Reload to see their version before publishing.');
      await tx`update resources set title = ${d.title}, search_text = ${pageText(d)}, updated_by = ${u.id} where id = ${id}`;
      await tx`insert into page_revisions(page_id, layout, title, saved_by) values (${id}, ${tx.json(d as never)}, ${d.title}, ${u.id})`;
      await audit(tx, 'page.published', { resourceId: id, groupId: r.ownerGroupId, old: { title: r.title }, new: { title: d.title, blocks: d.blocks.length } });
      await activity(tx, 'updated', id, r.ownerGroupId, `published changes to the page “${d.title}”`);
      await broadcast(tx, { t: 'perm', r: id });
      return { version: row.version };
    });
    revalidatePath('/', 'layout');
    return out;
  }, 'Page published');
}

export async function discardDraft(id: string) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'page');
      await tx`update pages set draft_layout = null, draft_by = null, draft_saved_at = null, version = version + 1 where resource_id = ${id}`;
      await audit(tx, 'page.draft_discarded', { resourceId: id, groupId: r.ownerGroupId });
    });
    revalidatePath(`/pages/${id}`, 'layout');
  }, 'Draft discarded');
}

/** Puts an earlier published version back into the draft, so it can be previewed before publishing again. */
export async function restoreRevision(id: string, revisionId: string) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'page');
      const [rev] = await tx<{ layout: unknown; savedAt: Date }[]>`select layout, saved_at from page_revisions where id = ${revisionId} and page_id = ${id}`;
      if (!rev) throw new UserError('This version no longer exists.');
      const d = parseDraft(rev.layout);
      await tx`update pages set draft_layout = ${tx.json(d as never)}, draft_by = ${u.id}, draft_saved_at = now(), version = version + 1 where resource_id = ${id}`;
      await audit(tx, 'page.revision_restored', { resourceId: id, groupId: r.ownerGroupId, new: { revisionId, savedAt: rev.savedAt } });
    });
    revalidatePath(`/pages/${id}`, 'layout');
  }, 'Version loaded into the draft — review and publish it');
}

export async function updatePageSettings(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4, 'page');
      const memberLevel = fd.get('members_edit') === 'on' ? 'edit' : 'view';
      const field = r.visibility === 'action' ? 'action_level' : 'member_level';
      const old = r.visibility === 'action' ? r.actionLevel : r.memberLevel;
      if (old !== memberLevel) {
        await tx`update resources set ${tx(field)} = ${memberLevel} where id = ${id}`;
        await audit(tx, 'page.edit_rights_changed', { resourceId: id, groupId: r.ownerGroupId, old: { level: old }, new: { level: memberLevel }, security: true });
      }
    });
    revalidatePath(`/pages/${id}`, 'layout');
  }, 'Page settings saved');
}

/** Show or hide a top-level group page as a tab of the workspace (customisation right). */
export async function setInNavigation(id: string, show: boolean) {
  return run(async () => {
    const u = await requireMember();
    const r = await asUser(u.id, (tx) => requireLevel(tx, id, 1, 'page'));
    if (!r.ownerGroupId || r.parentId) throw new UserError('Only top-level group pages can appear as workspace tabs.');
    if (!canCustomise(u, r.ownerGroupId)) throw new UserError('Only people who may customise this workspace can change its tabs.');
    await asActor(u.id, async (tx) => {
      await tx`update pages set show_in_nav = ${show} where resource_id = ${id}`;
      await audit(tx, show ? 'page.added_to_navigation' : 'page.removed_from_navigation', { resourceId: id, groupId: r.ownerGroupId });
    });
    revalidatePath('/', 'layout');
  }, show ? 'Shown as a workspace tab' : 'Removed from the workspace tabs');
}

export async function reorderNavigation(groupId: string, ids: string[]) {
  return run(async () => {
    const u = await requireMember();
    if (!UUID.test(groupId) || !canCustomise(u, groupId)) throw new UserError('Only people who may customise this workspace can reorder its tabs.');
    await asActor(u.id, async (tx) => {
      let i = 1;
      for (const pid of ids.filter((x) => UUID.test(x)).slice(0, 200)) {
        await tx`update pages set nav_position = ${i++} from resources r where r.id = pages.resource_id and pages.resource_id = ${pid} and r.owner_group_id = ${groupId} and r.parent_id is null`;
      }
      await audit(tx, 'group.pages_reordered', { groupId, new: { order: ids } });
    });
    revalidatePath('/', 'layout');
  }, 'Order saved');
}

export async function reorderSubpages(parentId: string, ids: string[]) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, parentId, 3, 'page');
      let i = 1;
      for (const pid of ids.filter((x) => UUID.test(x)).slice(0, 200)) {
        await tx`update pages set nav_position = ${i++} from resources r where r.id = pages.resource_id and pages.resource_id = ${pid} and r.parent_id = ${parentId}`;
      }
    });
    revalidatePath(`/pages/${parentId}`, 'layout');
  }, 'Order saved');
}

export async function movePage(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const to = optStr(fd, 'parent_id');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4, 'page');
      if (to) {
        if (to === id) throw new UserError('A page cannot be placed inside itself.');
        const p = await requireLevel(tx, to, 3, 'page');
        if (p.ownerGroupId !== r.ownerGroupId) throw new UserError('Pages can only be moved within the same workspace.');
        const [cycle] = await tx`with recursive up(id, parent_id, d) as (select id, parent_id, 0 from resources where id = ${to}
                                   union all select r.id, r.parent_id, up.d + 1 from resources r join up on r.id = up.parent_id where up.d < 20)
                                 select 1 from up where id = ${id}`;
        if (cycle) throw new UserError('A page cannot be moved inside one of its own sub-pages.');
      } else if (r.ownerGroupId && !canCustomise(u, r.ownerGroupId)) {
        throw new UserError('Only people who may customise this workspace can create top-level pages in it.');
      }
      await tx`update resources set parent_id = ${to} where id = ${id}`;
      await tx`update pages set show_in_nav = false, nav_position = ${await nextPosition(tx, r.ownerGroupId, to)} where resource_id = ${id}`;
      await audit(tx, 'page.moved', { resourceId: id, groupId: r.ownerGroupId, old: { parentId: r.parentId }, new: { parentId: to } });
    });
    revalidatePath('/', 'layout');
  }, 'Page moved');
}

export async function duplicatePage(id: string) {
  const res = await run(async () => {
    const u = await requireMember();
    return asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 1, 'page');
      const [p] = await tx<{ icon: string | null; cover: string | null; layout: unknown; width: string }[]>`select icon, cover, layout, width from pages where resource_id = ${id}`;
      const blocks = reId(readBlocks(p.layout));
      const title = `Copy of ${r.title}`.slice(0, 300);
      // The copy keeps the original's audience; creating it there still requires creation rights (checked by the database).
      const rid = await createResource(tx, u.id, { kind: 'page', title, ownerGroupId: r.ownerGroupId, parentId: r.parentId, visibility: r.visibility,
        memberLevel: r.memberLevel as 'view', actionLevel: r.actionLevel as 'view', category: 'Page' });
      await tx`insert into pages(resource_id, icon, cover, layout, width, show_in_nav, nav_position, published_by, published_at)
               values (${rid}, ${p.icon}, ${p.cover}, ${tx.json({ blocks } as never)}, ${p.width}, false, ${await nextPosition(tx, r.ownerGroupId, r.parentId)}, ${u.id}, now())`;
      await tx`update resources set search_text = ${pageText({ title, blocks })} where id = ${rid}`;
      await audit(tx, 'page.duplicated', { resourceId: rid, groupId: r.ownerGroupId, new: { from: id } });
      return rid;
    });
  }, 'Page duplicated');
  if (res.ok && res.data) { revalidatePath('/', 'layout'); redirect(`/pages/${res.data}`); }
  return res;
}
