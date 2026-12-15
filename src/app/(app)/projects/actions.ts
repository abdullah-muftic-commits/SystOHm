'use server';
import { redirect } from 'next/navigation';
import { requireUser, requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';

export async function createProject(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title');
    if (!title) throw new UserError('Give the project a name.');
    const groupId = optStr(fd, 'group_id');
    const shared = list(fd, 'shared_groups').filter((g) => g !== groupId);
    const visibility = (optStr(fd, 'visibility') ?? (shared.length ? 'selected_groups' : 'group')) as Visibility;
    const members = [...new Set([u.id, ...list(fd, 'members')])];
    const lead = optStr(fd, 'lead_id') ?? u.id;
    const id = await asUser(u.id, async (tx) => {
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'project'::resource_kind, null::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot create projects in this group.');
      const id = await createResource(tx, u.id, { kind: 'project', title, description: optStr(fd, 'description'), ownerGroupId: groupId, visibility,
        sharedGroups: shared.map((g) => ({ groupId: g, level: 'edit' as const })), searchText: optStr(fd, 'description') });
      await tx`insert into projects(resource_id, starts_on, ends_on, lead_id, is_cross_group) values (${id}, ${optStr(fd, 'starts_on')}, ${optStr(fd, 'ends_on')}, ${lead}, ${shared.length > 0})`;
      for (const m of new Set([...members, lead])) await tx`insert into project_members(project_id, user_id, role) values (${id}, ${m}, ${m === lead ? 'lead' : 'member'}) on conflict do nothing`;
      await audit(tx, 'project.created', { resourceId: id, groupId, new: { title, visibility, shared, members: members.length } });
      await activity(tx, 'created', id, groupId, `started the project “${title}”`);
      await notify(tx, members.filter((m) => m !== u.id), { type: 'membership', title: `You were added to the project “${title}”`, resourceId: id, link: `/projects/${id}` });
      return id;
    });
    redirect(`/projects/${id}`);
  });
}

export async function updateProject(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'project');
      await tx`update projects set starts_on = ${optStr(fd, 'starts_on')}, ends_on = ${optStr(fd, 'ends_on')}, lead_id = coalesce(${optStr(fd, 'lead_id')}, lead_id) where resource_id = ${id}`;
      await tx`update resources set description = ${optStr(fd, 'description')}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'project.updated', { resourceId: id, groupId: r.ownerGroupId, new: { starts: optStr(fd, 'starts_on'), ends: optStr(fd, 'ends_on') } });
    });
  }, 'Project updated');
}

export async function addProjectMembers(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4, 'project');
      const people = list(fd, 'members');
      for (const p of people) await tx`insert into project_members(project_id, user_id) values (${id}, ${p}) on conflict do nothing`;
      await audit(tx, 'project.members_added', { resourceId: id, groupId: r.ownerGroupId, new: { members: people } });
      await notify(tx, people, { type: 'membership', title: `You were added to the project “${r.title}”`, resourceId: id, link: `/projects/${id}` });
      await broadcast(tx, { t: 'perm' });
    });
  }, 'Members added');
}

export async function removeProjectMember(id: string, userId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 4, 'project');
      await tx`delete from project_members where project_id = ${id} and user_id = ${userId}`;
      await audit(tx, 'project.member_removed', { resourceId: id, groupId: r.ownerGroupId, old: { userId } });
      await broadcast(tx, { t: 'perm' });
    });
  }, 'Member removed');
}
