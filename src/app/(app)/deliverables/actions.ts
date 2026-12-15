'use server';
import { redirect } from 'next/navigation';
import { requireUser, requireMember, can, requirePerm } from '@/lib/auth';
import { asUser, sys } from '@/lib/db';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';
import { securityAudit } from '@/lib/auth';

import { CREDIT_ROLES as CREDIT } from '@/lib/labels';

export async function createDeliverable(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title'); const code = str(fd, 'code').toUpperCase();
    if (!title || !code) throw new UserError('A deliverable needs a code and a title.');
    const official = fd.get('is_official') === 'on';
    if (official && !can(u, 'deliverables.manage')) throw new UserError('Only authorised work-plan managers can record official deliverables.');
    if (official && !optStr(fd, 'official_source')) throw new UserError('Say where the official deliverable comes from (e.g. the MoU section). Official deliverables must not be invented.');
    const groupId = optStr(fd, 'group_id');
    const id = await asUser(u.id, async (tx) => {
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, 'action'::visibility, 'deliverable'::resource_kind, null::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot add deliverables for this group.');
      const [dup] = await tx<{ n: number }[]>`select count(*)::int as n from deliverables where code = ${code}`;
      if (dup.n) throw new UserError(`The code ${code} is already used.`);
      const id = await createResource(tx, u.id, { kind: 'deliverable', title, description: optStr(fd, 'description'), ownerGroupId: groupId, visibility: 'action', actionLevel: 'comment', searchText: optStr(fd, 'description') });
      await tx`insert into deliverables(resource_id, code, responsible_group_id, responsible_user_id, due_date, grant_period_id, progress_method, is_official, official_source)
               values (${id}, ${code}, ${groupId}, ${optStr(fd, 'responsible_user_id')}, ${optStr(fd, 'due_date')}, ${optStr(fd, 'grant_period_id')}, ${optStr(fd, 'progress_method') ?? 'tasks'}, ${official}, ${optStr(fd, 'official_source')})`;
      await audit(tx, 'deliverable.created', { resourceId: id, groupId, new: { code, title, official, source: optStr(fd, 'official_source') } });
      await activity(tx, 'created', id, groupId, `added the ${official ? 'official ' : ''}deliverable ${code} “${title}”`);
      return id;
    });
    redirect(`/deliverables/${id}`);
  });
}

export async function updateDeliverable(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'deliverable');
      const method = optStr(fd, 'progress_method');
      if (method && !['tasks', 'milestones', 'manual'].includes(method)) throw new UserError('Unknown progress method.');
      const manual = fd.has('manual_progress') ? Math.max(0, Math.min(100, Number(str(fd, 'manual_progress')) || 0)) : null;
      await tx`update deliverables set due_date = coalesce(${optStr(fd, 'due_date')}, due_date), progress_method = coalesce(${method}, progress_method),
                 manual_progress = coalesce(${manual}, manual_progress), responsible_user_id = case when ${fd.has('responsible_user_id')} then ${optStr(fd, 'responsible_user_id')}::uuid else responsible_user_id end,
                 grant_period_id = case when ${fd.has('grant_period_id')} then ${optStr(fd, 'grant_period_id')}::uuid else grant_period_id end,
                 final_output_id = case when ${fd.has('final_output_id')} then ${optStr(fd, 'final_output_id')}::uuid else final_output_id end
               where resource_id = ${id}`;
      if (fd.has('description')) await tx`update resources set description = ${optStr(fd, 'description')}, updated_by = ${u.id} where id = ${id}`;
      if (fd.has('status')) {
        const s = str(fd, 'status');
        if (!['working', 'submitted', 'approved', 'archived'].includes(s)) throw new UserError('Unknown status.');
        await tx`update resources set status = ${s} where id = ${id}`;
      }
      await audit(tx, 'deliverable.updated', { resourceId: id, groupId: r.ownerGroupId, new: Object.fromEntries([...fd.entries()].filter(([k]) => !k.startsWith('$')).map(([k, v]) => [k, String(v).slice(0, 200)])) });
      await broadcast(tx, { t: 'deliverable', r: id });
    });
  }, 'Deliverable updated');
}

export async function setContributor(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const userId = str(fd, 'user_id');
    const roles = fd.getAll('credit_roles').map(String).filter((r) => CREDIT.includes(r));
    if (!userId) throw new UserError('Choose a person.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'deliverable');
      if (roles.length) await tx`insert into deliverable_contributors(deliverable_id, user_id, credit_roles) values (${id}, ${userId}, ${roles}) on conflict (deliverable_id, user_id) do update set credit_roles = ${roles}`;
      else await tx`delete from deliverable_contributors where deliverable_id = ${id} and user_id = ${userId}`;
      await audit(tx, 'deliverable.contributor_set', { resourceId: id, groupId: r.ownerGroupId, new: { userId, roles } });
      if (roles.length && userId !== u.id) await notify(tx, [userId], { type: 'system', title: `You were credited on ${r.title}`, body: roles.join(', '), resourceId: id, link: `/deliverables/${id}` });
    });
  }, 'Contribution recorded');
}

export async function createMilestone(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title'); const due = str(fd, 'due_date');
    if (!title || !due) throw new UserError('A milestone needs a title and a date.');
    const groupId = optStr(fd, 'group_id');
    await asUser(u.id, async (tx) => {
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, 'action'::visibility, 'milestone'::resource_kind, null::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot add milestones for this group.');
      const id = await createResource(tx, u.id, { kind: 'milestone', title, description: optStr(fd, 'description'), ownerGroupId: groupId, visibility: 'action' });
      await tx`insert into milestones(resource_id, code, due_date, grant_period_id, deliverable_id) values (${id}, ${optStr(fd, 'code')}, ${due}, ${optStr(fd, 'grant_period_id')}, ${optStr(fd, 'deliverable_id')})`;
      await audit(tx, 'milestone.created', { resourceId: id, groupId, new: { title, due } });
      await activity(tx, 'created', id, groupId, `added the milestone “${title}”`);
    });
  }, 'Milestone added');
}

export async function setMilestoneAchieved(id: string, achieved: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'milestone');
      await tx`update milestones set achieved_at = ${achieved ? new Date() : null} where resource_id = ${id}`;
      await audit(tx, achieved ? 'milestone.achieved' : 'milestone.reopened', { resourceId: id, groupId: r.ownerGroupId });
      if (achieved) await activity(tx, 'completed', id, r.ownerGroupId, `marked the milestone “${r.title}” as achieved`);
    });
  }, achieved ? 'Milestone achieved 🎉' : 'Milestone reopened');
}

/** Grant periods are configuration: the request role cannot write them, so this uses the privileged connection after a permission check. */
export async function saveGrantPeriod(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    requirePerm(u, 'deliverables.manage');
    const code = str(fd, 'code'); const name = str(fd, 'name'); const s = str(fd, 'starts_on'); const e = str(fd, 'ends_on');
    if (!code || !name || !s || !e) throw new UserError('Fill in code, name, start and end.');
    if (e < s) throw new UserError('The period ends before it starts.');
    const id = optStr(fd, 'id');
    if (id) await sys`update grant_periods set code = ${code}, name = ${name}, starts_on = ${s}, ends_on = ${e}, notes = ${optStr(fd, 'notes')} where id = ${id}`;
    else await sys`insert into grant_periods(code, name, starts_on, ends_on, notes) values (${code}, ${name}, ${s}, ${e}, ${optStr(fd, 'notes')})`;
    await securityAudit(u.id, id ? 'config.grant_period_updated' : 'config.grant_period_created', { code, name, starts: s, ends: e });
  }, 'Grant period saved');
}

