'use server';

import { revalidatePath } from 'next/cache';
import { requireUser, requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, list, optStr, csv, UserError } from '@/lib/action';
import { mayApprove } from '@/lib/docs';
import { requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, notify, broadcast, extractMentions } from '@/lib/events';
import { resourceHref } from '@/lib/utils';

/* Generic operations shared by every kind of resource. Each checks the effective level in the database. */

export async function toggleBookmark(id: string) {
  return run(async () => {
    const u = await requireUser();
    return asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 1);
      const del = await tx`delete from bookmarks where user_id = ${u.id} and resource_id = ${id} returning 1`;
      if (!del.length) await tx`insert into bookmarks(user_id, resource_id) values (${u.id}, ${id})`;
      return { bookmarked: !del.length };
    });
  });
}

export async function toggleFollow(id: string, kind: 'resource' | 'group' = 'resource') {
  return run(async () => {
    const u = await requireUser();
    return asUser(u.id, async (tx) => {
      if (kind === 'resource') await requireLevel(tx, id, 1);
      const col = kind === 'resource' ? tx`resource_id` : tx`group_id`;
      const del = await tx`delete from subscriptions where user_id = ${u.id} and ${col} = ${id} returning 1`;
      if (!del.length) {
        if (kind === 'resource') await tx`insert into subscriptions(user_id, resource_id) values (${u.id}, ${id})`;
        else await tx`insert into subscriptions(user_id, group_id) values (${u.id}, ${id})`;
      }
      return { following: !del.length };
    });
  });
}

export async function setPinned(id: string, pinned: boolean) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4);
      await tx`update resources set pinned = ${pinned} where id = ${id}`;
      await audit(tx, pinned ? 'resource.pinned' : 'resource.unpinned', { resourceId: id, groupId: r.ownerGroupId });
    });
    revalidatePath('/', 'layout');
  }, pinned ? 'Pinned' : 'Unpinned');
}

export async function updateDetails(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3);
      const title = str(fd, 'title') || r.title;
      const next = {
        title, description: optStr(fd, 'description'), category: optStr(fd, 'category'), tags: csv(fd, 'tags').slice(0, 30),
        doi: optStr(fd, 'doi'), citation: optStr(fd, 'citation'), licence: optStr(fd, 'licence'), dataClassification: str(fd, 'data_classification') || r.dataClassification,
      };
      if (next.doi && !/^10\.\d{4,9}\/\S+$/.test(next.doi.replace(/^https?:\/\/doi\.org\//, ''))) throw new UserError('DOI must look like 10.1234/abcd.5678');
      const meta: Record<string, unknown> = { ...r.metadata };
      for (const [k, v] of fd.entries()) if (k.startsWith('meta_') && typeof v === 'string') meta[k.slice(5)] = v.trim() || null;
      await tx`update resources set title = ${next.title}, description = ${next.description}, category = ${next.category}, tags = ${next.tags},
                 doi = ${next.doi?.replace(/^https?:\/\/doi\.org\//, '') ?? null}, citation = ${next.citation}, licence = ${next.licence},
                 data_classification = ${next.dataClassification}, metadata = ${tx.json(meta as never)}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'resource.details_updated', { resourceId: id, old: { title: r.title, description: r.description, category: r.category, tags: r.tags }, new: next });
    });
    revalidatePath('/', 'layout');
  }, 'Details saved');
}

export async function setStatus(id: string, status: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3);
      if (!['working', 'under_review', 'submitted', 'approved', 'archived'].includes(status)) throw new UserError('Unknown status.');
      if (status === 'approved' && r.kind === 'document') throw new UserError('Use “Approve” to formally approve a document.');
      if (status === 'approved' && !(await mayApprove(tx, u, id))) throw new UserError('Only the group’s approvers can mark this as approved.');
      await tx`update resources set status = ${status}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'resource.status_changed', { resourceId: id, old: { status: r.status }, new: { status } });
      await activity(tx, 'status', id, r.ownerGroupId, `marked “${r.title}” as ${status.replace('_', ' ')}`);
    });
    revalidatePath('/', 'layout');
  }, 'Status updated');
}

/** Change visibility, shared groups and individual grants. Requires manage level (or a share-capable grant for grants). */
export async function updateSharing(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 1);
      if (!r.canShare) throw new UserError('You cannot change who has access to this item.');
      const old = {
        visibility: r.visibility, memberLevel: r.memberLevel, actionLevel: r.actionLevel,
        groups: await tx`select group_id, level from resource_groups where resource_id = ${id}`,
        grants: await tx`select user_id, level from resource_grants where resource_id = ${id}`,
      };
      if (r.level >= 4) {
        const visibility = (str(fd, 'visibility') || r.visibility) as Visibility;
        if (!['private', 'project', 'group', 'selected_groups', 'action', 'external'].includes(visibility)) throw new UserError('Unknown visibility.');
        if (visibility === 'project' && !r.projectId && r.kind !== 'project') throw new UserError('This item is not part of a project.');
        if (['group', 'selected_groups', 'external', 'project'].includes(visibility) && !r.ownerGroupId) throw new UserError('Choose an owning group first.');
        const memberLevel = str(fd, 'member_level') || r.memberLevel;
        const actionLevel = str(fd, 'action_level') || r.actionLevel;
        await tx`update resources set visibility = ${visibility}, member_level = ${memberLevel}, action_level = ${actionLevel} where id = ${id}`;
        const groups = list(fd, 'groups').filter((g) => g !== r.ownerGroupId);
        await tx`delete from resource_groups where resource_id = ${id} and not (group_id = any(${groups}::uuid[]))`;
        for (const g of groups) {
          const lvl = str(fd, `group_level_${g}`) || 'view';
          await tx`insert into resource_groups(resource_id, group_id, level, added_by) values (${id}, ${g}, ${lvl}, ${u.id})
                   on conflict (resource_id, group_id) do update set level = excluded.level`;
        }
      }
      // Individual grants
      const keep = list(fd, 'grant_user');
      await tx`delete from resource_grants where resource_id = ${id} and not (user_id = any(${keep}::uuid[]))`;
      for (const uid of keep) {
        const lvl = str(fd, `grant_level_${uid}`) || 'view';
        if (lvl === 'manage' && r.level < 4) throw new UserError('Only managers can grant manage access.');
        const exp = optStr(fd, `grant_expires_${uid}`);
        await tx`insert into resource_grants(resource_id, user_id, level, granted_by, expires_at, can_share)
                 values (${id}, ${uid}, ${lvl}, ${u.id}, ${exp}, ${fd.get(`grant_share_${uid}`) === 'on'})
                 on conflict (resource_id, user_id) do update set level = excluded.level, expires_at = excluded.expires_at, can_share = excluded.can_share`;
      }
      const newUsers = keep.filter((k) => !(old.grants as unknown as { userId: string }[]).some((g) => g.userId === k));
      await notify(tx, newUsers, { type: 'system', title: `${u.name} shared “${r.title}” with you`, resourceId: id, link: resourceHref(r.kind, id) });
      await audit(tx, 'resource.sharing_changed', { resourceId: id, old, new: { visibility: str(fd, 'visibility'), groups: list(fd, 'groups'), grants: keep }, security: true });
      await activity(tx, 'shared', id, r.ownerGroupId, `changed who can access “${r.title}”`);
      await broadcast(tx, { t: 'perm', r: id });
    });
    revalidatePath('/', 'layout');
  }, 'Access updated');
}

export async function moveToTrash(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4);
      await tx`update resources set deleted_at = now(), deleted_by = ${u.id} where id = ${id}`;
      await audit(tx, `${r.kind}.deleted`, { resourceId: id, old: { title: r.title }, new: { recoverable: true } });
      await activity(tx, 'deleted', id, r.ownerGroupId, `moved “${r.title}” to the trash`);
      await broadcast(tx, { t: 'perm', r: id });
    });
    revalidatePath('/', 'layout');
  }, 'Moved to trash. It can be restored for 30 days.');
}

export async function restoreFromTrash(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4);
      await tx`update resources set deleted_at = null, deleted_by = null where id = ${id}`;
      await audit(tx, `${r.kind}.restored`, { resourceId: id });
      await activity(tx, 'restored', id, r.ownerGroupId, `restored “${r.title}” from the trash`);
    });
    revalidatePath('/', 'layout');
  }, 'Restored');
}

export async function setArchived(id: string, archived: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4);
      await tx`update resources set archived_at = ${archived ? new Date() : null}, status = case when ${archived} then 'archived' when status = 'archived' then 'working' else status end where id = ${id}`;
      await audit(tx, archived ? 'resource.archived' : 'resource.unarchived', { resourceId: id, old: { status: r.status } });
    });
    revalidatePath('/', 'layout');
  }, archived ? 'Archived' : 'Restored from archive');
}

export async function addLink(fromId: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const to = str(fd, 'to').match(/[0-9a-f-]{36}/i)?.[0];
    if (!to) throw new UserError('Paste a link to an item, or choose one from search.');
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, fromId, 3);
      await requireLevel(tx, to, 1);
      await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${fromId}, ${to}, ${str(fd, 'relation') || 'related'}, ${u.id}) on conflict do nothing`;
      await audit(tx, 'resource.linked', { resourceId: fromId, new: { to, relation: str(fd, 'relation') } });
    });
    revalidatePath('/', 'layout');
  }, 'Link added');
}

export async function removeLink(linkId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [l] = await tx<{ fromId: string }[]>`select from_id from resource_links where id = ${linkId}`;
      if (!l) throw new UserError('Link not found.');
      await requireLevel(tx, l.fromId, 3);
      await tx`delete from resource_links where id = ${linkId}`;
      await audit(tx, 'resource.unlinked', { resourceId: l.fromId, old: { linkId } });
    });
    revalidatePath('/', 'layout');
  }, 'Link removed');
}

export async function addComment(resourceId: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const body = str(fd, 'body');
    if (!body) throw new UserError('Write a comment first.');
    return asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, resourceId, 2);
      const id = crypto.randomUUID();
      const parent = optStr(fd, 'parent_id');
      const kind = str(fd, 'kind') === 'review' ? 'review' : 'comment';
      await tx`insert into comments(id, resource_id, parent_id, anchor_id, anchor_text, kind, body, created_by)
               values (${id}, ${resourceId}, ${parent}, ${optStr(fd, 'anchor_id')}, ${optStr(fd, 'anchor_text')?.slice(0, 500) ?? null}, ${kind}, ${body.slice(0, 10000)}, ${u.id})`;
      await audit(tx, kind === 'review' ? 'review.submitted' : 'comment.created', { resourceId, new: { commentId: id, anchored: !!optStr(fd, 'anchor_id') } });
      await activity(tx, kind === 'review' ? 'reviewed' : 'commented', resourceId, r.ownerGroupId, `${kind === 'review' ? 'submitted a review on' : 'commented on'} “${r.title}”`);
      const mentioned = extractMentions(body);
      for (const m of mentioned) await tx`insert into mentions(mentioned_user_id, mentioned_by, resource_id, comment_id, excerpt) values (${m}, ${u.id}, ${resourceId}, ${id}, ${body.slice(0, 200)})`;
      await notify(tx, mentioned, { type: 'mention', title: `${u.name} mentioned you on “${r.title}”`, body: body.slice(0, 200), resourceId, link: resourceHref(r.kind, resourceId) });
      const followers = await tx<{ userId: string }[]>`
        select distinct x.user_id from (
          select user_id from subscriptions where resource_id = ${resourceId}
          union select created_by from resources where id = ${resourceId}
          union select created_by from comments where resource_id = ${resourceId} and (id = ${parent} or parent_id = ${parent})) x(user_id)
        where x.user_id is not null`;
      await notify(tx, followers.map((f) => f.userId).filter((x) => !mentioned.includes(x)),
        { type: 'comment', title: `New comment on “${r.title}”`, body: body.slice(0, 200), resourceId, link: resourceHref(r.kind, resourceId), groupKey: `comment:${resourceId}` });
      await broadcast(tx, { t: 'comment', r: resourceId });
      return { id };
    });
  });
}

export async function resolveComment(commentId: string, resolved: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [c] = await tx<{ resourceId: string; createdBy: string }[]>`select resource_id, created_by from comments where id = ${commentId}`;
      if (!c) throw new UserError('Comment not found.');
      const r = await requireLevel(tx, c.resourceId, 2);
      if (c.createdBy !== u.id && r.level < 3) throw new UserError('Only editors or the author can resolve comments.');
      await tx`update comments set resolved_at = ${resolved ? new Date() : null}, resolved_by = ${resolved ? u.id : null} where id = ${commentId} or parent_id = ${commentId}`;
      await audit(tx, resolved ? 'comment.resolved' : 'comment.reopened', { resourceId: c.resourceId, new: { commentId } });
      await broadcast(tx, { t: 'comment', r: c.resourceId });
    });
  });
}

export async function deleteComment(commentId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [c] = await tx<{ resourceId: string; createdBy: string }[]>`select resource_id, created_by from comments where id = ${commentId}`;
      if (!c) throw new UserError('Comment not found.');
      const r = await requireLevel(tx, c.resourceId, 1);
      if (c.createdBy !== u.id && r.level < 4) throw new UserError('You can only delete your own comments.');
      await tx`update comments set deleted_at = now(), body = '[deleted]' where id = ${commentId}`;
      await audit(tx, 'comment.deleted', { resourceId: c.resourceId, new: { commentId } });
    });
  });
}

const CREDIT = ['Conceptualization', 'Data curation', 'Formal analysis', 'Funding acquisition', 'Investigation', 'Methodology', 'Project administration',
  'Resources', 'Software', 'Supervision', 'Validation', 'Visualization', 'Writing – original draft', 'Writing – review & editing'];

export async function setCredits(resourceId: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, resourceId, 4);
      const userId = str(fd, 'user_id');
      const roles = list(fd, 'credit').filter((c) => CREDIT.includes(c));
      await tx`delete from contribution_credits where resource_id = ${resourceId} and user_id = ${userId} and not (credit_role = any(${roles}))`;
      for (const c of roles) await tx`insert into contribution_credits(resource_id, user_id, credit_role, recorded_by) values (${resourceId}, ${userId}, ${c}, ${u.id}) on conflict do nothing`;
      await audit(tx, 'credit.updated', { resourceId, new: { userId, roles } });
    });
    revalidatePath('/', 'layout');
  }, 'Contributor roles saved');
}

export async function markNotificationsRead(ids: string[] | 'all') {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      if (ids === 'all') {
        await tx`update notifications set read_at = now() where user_id = ${u.id} and read_at is null`;
        await tx`update mentions set read_at = now() where mentioned_user_id = ${u.id} and read_at is null`;
      } else {
        await tx`update notifications set read_at = now() where user_id = ${u.id} and id = any(${ids}::uuid[])`;
      }
    });
    revalidatePath('/', 'layout');
  });
}

export async function markMentionRead(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, (tx) => tx`update mentions set read_at = now() where id = ${id} and mentioned_user_id = ${u.id}`);
  });
}


export async function renameResource(id: string, title: string) {
  return run(async () => {
    const u = await requireUser();
    const t = title.trim().slice(0, 500);
    if (!t) throw new UserError('The title cannot be empty.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3);
      if (r.title === t) return;
      await tx`update resources set title = ${t}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'resource.renamed', { resourceId: id, old: { title: r.title }, new: { title: t } });
    });
  });
}

/* ----------------------------------------------------------------------------- Dependencies between items */
/** Records that `fromId` depends on another item. Needs edit access to the dependent item and view access to the other. */
export async function addDependency(fromId: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const to = str(fd, 'to').match(/[0-9a-f-]{36}/i)?.[0];
    if (!to) throw new UserError('Choose the item this depends on.');
    if (to === fromId) throw new UserError('An item cannot depend on itself.');
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, fromId, 3);
      await requireLevel(tx, to, 1);
      const [cycle] = await tx`select 1 from resource_dependencies where from_id = ${to} and to_id = ${fromId}`;
      if (cycle) throw new UserError('The other item already depends on this one.');
      await tx`insert into resource_dependencies(from_id, to_id, note, created_by) values (${fromId}, ${to}, ${optStr(fd, 'note')}, ${u.id})
               on conflict (from_id, to_id) do update set note = excluded.note, status = 'open'`;
      const [r] = await tx<{ title: string; groupId: string | null; toTitle: string; toOwner: string | null; toGroup: string | null }[]>`
        select a.title, a.owner_group_id as group_id, b.title as to_title, b.created_by as to_owner, b.owner_group_id as to_group from resources a, resources b where a.id = ${fromId} and b.id = ${to}`;
      await audit(tx, 'dependency.added', { resourceId: fromId, new: { to, note: optStr(fd, 'note') } });
      await activity(tx, 'linked', fromId, r.groupId, `recorded that “${r.title}” depends on “${r.toTitle}”`);
      if (r.toOwner !== u.id) await notify(tx, [r.toOwner], { type: 'system', title: `“${r.title}” now depends on your item “${r.toTitle}”`, resourceId: fromId, link: `/r/${fromId}` });
    });
    revalidatePath('/', 'layout');
  }, 'Dependency recorded');
}

export async function setDependencyStatus(id: string, status: 'open' | 'blocked' | 'resolved') {
  return run(async () => {
    const u = await requireMember();
    if (!['open', 'blocked', 'resolved'].includes(status)) throw new UserError('Unknown status.');
    await asUser(u.id, async (tx) => {
      const [d] = await tx<{ fromId: string; toId: string; old: string; title: string; groupId: string | null; toOwner: string | null; toGroup: string | null }[]>`
        select d.from_id, d.to_id, d.status as old, a.title, a.owner_group_id as group_id, b.created_by as to_owner, b.owner_group_id as to_group
          from resource_dependencies d join resources a on a.id = d.from_id join resources b on b.id = d.to_id where d.id = ${id}`;
      if (!d) throw new UserError('Dependency not found.');
      await requireLevel(tx, d.fromId, 3);
      await tx`update resource_dependencies set status = ${status} where id = ${id}`;
      await audit(tx, 'dependency.status_changed', { resourceId: d.fromId, old: { status: d.old }, new: { status } });
      if (status === 'blocked') {
        await activity(tx, 'updated', d.fromId, d.groupId, `marked “${d.title}” as blocked`);
        const leaders = d.toGroup ? await tx<{ userId: string }[]>`select user_id from group_memberships where group_id = ${d.toGroup} and role in ('leader','co_leader')` : [];
        await notify(tx, [d.toOwner, ...leaders.map((l) => l.userId)].filter((x) => x !== u.id), { type: 'system', title: `“${d.title}” is blocked waiting on your work`, resourceId: d.fromId, link: `/r/${d.fromId}` });
      }
    });
    revalidatePath('/', 'layout');
  }, status === 'resolved' ? 'Marked as resolved' : status === 'blocked' ? 'Marked as blocked — owners notified' : 'Reopened');
}

export async function removeDependency(id: string) {
  return run(async () => {
    const u = await requireMember();
    await asUser(u.id, async (tx) => {
      const [d] = await tx<{ fromId: string; toId: string }[]>`select from_id, to_id from resource_dependencies where id = ${id}`;
      if (!d) throw new UserError('Dependency not found.');
      await requireLevel(tx, d.fromId, 3);
      await tx`delete from resource_dependencies where id = ${id}`;
      await audit(tx, 'dependency.removed', { resourceId: d.fromId, old: { to: d.toId } });
    });
    revalidatePath('/', 'layout');
  }, 'Dependency removed');
}
