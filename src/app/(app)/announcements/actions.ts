'use server';
import { revalidatePath } from 'next/cache';
import { requireUser, can, canGroup } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, list, UserError } from '@/lib/action';
import { createResource, requireLevel } from '@/lib/resources';
import { audit, activity } from '@/lib/events';
import { publishAnnouncement } from '@/lib/announcements';

export async function createAnnouncement(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const title = str(fd, 'title');
    const body = str(fd, 'body');
    if (!title || !body) throw new UserError('Please add a title and a message.');
    const scope = str(fd, 'scope');
    const groups = list(fd, 'groups');
    const roleKeys = list(fd, 'roles');
    const publishAt = str(fd, 'publish_at') ? new Date(str(fd, 'publish_at')) : new Date();
    if (Number.isNaN(publishAt.getTime())) throw new UserError('The publication time is not valid.');
    let owner: string | null = null;
    let visibility: 'action' | 'group' | 'selected_groups' = 'action';
    if (scope === 'action') {
      if (!can(u, 'announcements.publish_action')) throw new UserError('Only the Action Chair, Vice-Chair or authorised roles can publish Action-wide announcements.');
    } else {
      if (!groups.length) throw new UserError('Choose at least one group to target.');
      owner = groups[0];
      const yri = u.groups.find((g) => g.groupId === owner && g.slug === 'yri') && can(u, 'yri.coordinate');
      if (!canGroup(u, owner, 'group.publish_updates') && !yri && !can(u, 'announcements.publish_action')) throw new UserError('You can publish announcements only for groups you lead.');
      visibility = groups.length > 1 ? 'selected_groups' : 'group';
    }
    const id = await asUser(u.id, async (tx) => {
      const id = await createResource(tx, u.id, {
        kind: 'announcement', title, ownerGroupId: owner, visibility, memberLevel: 'view', actionLevel: 'view', searchText: body,
        sharedGroups: groups.slice(1).map((g) => ({ groupId: g, level: 'view' })),
      });
      await tx`insert into announcements(resource_id, body, importance, target_role_keys, publish_at, requires_ack, send_email)
               values (${id}, ${body}, ${str(fd, 'importance') || 'normal'}, ${roleKeys}, ${publishAt}, ${fd.get('requires_ack') === 'on'}, ${fd.get('send_email') === 'on'})`;
      await audit(tx, 'announcement.created', { resourceId: id, new: { title, scope, groups, publishAt } });
      if (publishAt.getTime() <= Date.now() + 30_000) {
        await publishAnnouncement(tx, id);
        await activity(tx, 'published', id, owner, `published the announcement “${title}”`);
      } else {
        await tx`insert into jobs(kind, payload, run_at) values ('publish_announcement', ${tx.json({ id, actor: u.id } as never)}, ${publishAt})`;
      }
      return id;
    });
    revalidatePath('/announcements');
    return { id };
  }, 'Announcement saved');
}

export async function acknowledgeAnnouncement(id: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 1, 'announcement');
      await tx`insert into announcement_acks(announcement_id, user_id) values (${id}, ${u.id}) on conflict do nothing`;
      await audit(tx, 'announcement.acknowledged', { resourceId: id });
    });
    revalidatePath('/');
  });
}

export async function archiveAnnouncement(id: string, archived: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'announcement');
      await tx`update resources set archived_at = ${archived ? new Date() : null} where id = ${id}`;
      await audit(tx, archived ? 'announcement.archived' : 'announcement.unarchived', { resourceId: id });
    });
    revalidatePath('/announcements');
  }, archived ? 'Announcement archived' : 'Announcement restored');
}
