'use server';
import { revalidatePath } from 'next/cache';
import { requireMember, can, canGroup, isLeader, type CurrentUser } from '@/lib/auth';
import { asActor } from '@/lib/privileged';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { audit, notify, broadcast } from '@/lib/events';

const SECTIONS = ['announcements', 'discussions', 'documents', 'repository', 'projects', 'tasks', 'meetings', 'deliverables', 'decisions', 'members', 'activity'];
const UUID = /^[0-9a-f-]{36}$/;

function canWorkspace(u: CurrentUser, g: string) {
  return canGroup(u, g, 'group.manage_workspace') || u.coordinatorAccess.some((c) => c.groupId === g && c.level === 'full') || can(u, 'groups.manage');
}
function canMembers(u: CurrentUser, g: string) { return isLeader(u, g) || can(u, 'groups.manage') || can(u, 'users.manage'); }
function canLeadership(u: CurrentUser) { return can(u, 'groups.manage') || can(u, 'roles.manage'); }

export async function saveWorkspace(groupId: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    if (!UUID.test(groupId) || !canWorkspace(u, groupId)) throw new UserError('You cannot customise this workspace.');
    const color = str(fd, 'color');
    if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new UserError('Choose a valid colour.');
    const hidden = SECTIONS.filter((s) => !list(fd, 'sections').includes(s));
    const vis = ['group', 'action', 'private'].includes(str(fd, 'default_visibility')) ? str(fd, 'default_visibility') : 'group';
    const admin = can(u, 'groups.manage');
    await asActor(u.id, async (tx) => {
      const [old] = await tx<{ name: string; code: string; description: string | null; objectives: string | null; color: string; settings: Record<string, unknown> }[]>`
        select name, code, description, objectives, color, settings from groups where id = ${groupId} for update`;
      if (!old) throw new UserError('Group not found.');
      const settings = { ...old.settings, hiddenSections: hidden, welcome: optStr(fd, 'welcome'), defaultVisibility: vis };
      const name = admin && str(fd, 'name') ? str(fd, 'name').slice(0, 200) : old.name;
      const code = admin && str(fd, 'code') ? str(fd, 'code').slice(0, 12) : old.code;
      await tx`update groups set name = ${name}, code = ${code}, description = ${optStr(fd, 'description')}, objectives = ${optStr(fd, 'objectives')},
                 color = ${color || old.color}, settings = ${tx.json(settings as never)}, updated_at = now() where id = ${groupId}`;
      await audit(tx, 'group.workspace_updated', { groupId, old: { name: old.name, code: old.code, description: old.description, objectives: old.objectives, color: old.color, settings: old.settings },
        new: { name, code, description: optStr(fd, 'description'), objectives: optStr(fd, 'objectives'), color: color || old.color, settings } });
    });
    revalidatePath('/', 'layout');
  }, 'Workspace saved');
}

export async function addMembers(groupId: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    if (!UUID.test(groupId) || !canMembers(u, groupId)) throw new UserError('Only group leaders and administrators can add members.');
    const people = list(fd, 'people').filter((p) => UUID.test(p));
    if (!people.length) throw new UserError('Choose at least one person.');
    const role = str(fd, 'role');
    if (!['member', 'observer', 'co_leader', 'leader'].includes(role)) throw new UserError('Unknown role.');
    if ((role === 'leader' || role === 'co_leader') && !canLeadership(u)) throw new UserError('Changes to group leadership are made by the Chair or platform administrators.');
    await asActor(u.id, async (tx) => {
      const [g] = await tx<{ code: string; name: string; slug: string }[]>`select code, name, slug from groups where id = ${groupId}`;
      const ok = await tx<{ id: string }[]>`select id from users where id = any(${people}::uuid[]) and status = 'active' and not is_guest`;
      for (const p of ok) await tx`insert into group_memberships(group_id, user_id, role, responsibilities, added_by) values (${groupId}, ${p.id}, ${role}, ${optStr(fd, 'responsibilities')}, ${u.id}) on conflict (group_id, user_id) do nothing`;
      await audit(tx, 'group.members_added', { groupId, security: role === 'leader' || role === 'co_leader', new: { people: ok.map((p) => p.id), role } });
      await notify(tx, ok.map((p) => p.id).filter((x) => x !== u.id), { type: 'membership', title: `You were added to ${g.code} · ${g.name}`, link: `/wg/${g.slug}` });
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/', 'layout');
  }, 'Members added (inactive and guest accounts are skipped)');
}

export async function updateMember(groupId: string, userId: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    if (!UUID.test(groupId) || !UUID.test(userId) || !canMembers(u, groupId)) throw new UserError('You cannot manage members of this group.');
    const role = str(fd, 'role');
    if (!['member', 'observer', 'co_leader', 'leader'].includes(role)) throw new UserError('Unknown role.');
    await asActor(u.id, async (tx) => {
      const [m] = await tx<{ role: string; responsibilities: string | null }[]>`select role::text, responsibilities from group_memberships where group_id = ${groupId} and user_id = ${userId} for update`;
      if (!m) throw new UserError('This person is not a member.');
      const leadershipChange = m.role !== role && [m.role, role].some((r) => r === 'leader' || r === 'co_leader');
      if (leadershipChange && !canLeadership(u)) throw new UserError('Changes to group leadership are made by the Chair or platform administrators.');
      await tx`update group_memberships set role = ${role}, responsibilities = ${optStr(fd, 'responsibilities')} where group_id = ${groupId} and user_id = ${userId}`;
      await audit(tx, 'group.member_updated', { groupId, security: leadershipChange, old: { user: userId, role: m.role, responsibilities: m.responsibilities }, new: { user: userId, role, responsibilities: optStr(fd, 'responsibilities') } });
      if (m.role !== role) await notify(tx, [userId].filter((x) => x !== u.id), { type: 'membership', title: `Your role in the group changed to ${role.replace('_', '-')}` });
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/', 'layout');
  }, 'Member updated');
}

export async function removeMember(groupId: string, userId: string) {
  return run(async () => {
    const u = await requireMember();
    if (!UUID.test(groupId) || !UUID.test(userId) || !canMembers(u, groupId)) throw new UserError('You cannot manage members of this group.');
    await asActor(u.id, async (tx) => {
      const [m] = await tx<{ role: string }[]>`select role::text from group_memberships where group_id = ${groupId} and user_id = ${userId}`;
      if (!m) return;
      if ((m.role === 'leader' || m.role === 'co_leader') && !canLeadership(u)) throw new UserError('Changes to group leadership are made by the Chair or platform administrators.');
      await tx`delete from group_memberships where group_id = ${groupId} and user_id = ${userId}`;
      await audit(tx, 'group.member_removed', { groupId, security: m.role === 'leader' || m.role === 'co_leader', old: { user: userId, role: m.role } });
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/', 'layout');
  }, 'Member removed');
}
