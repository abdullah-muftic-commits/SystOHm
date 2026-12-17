'use server';
import { redirect } from 'next/navigation';
import { requireUser, requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { createResource, requireLevel } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';
import { REQUEST_STATUS } from '@/lib/labels';
import type { Tx } from '@/lib/db';

const TYPES = ['input', 'expertise', 'review', 'joint_work', 'dependency', 'resource'];

async function leadersOf(tx: Tx, groupIds: string[]) {
  return (await tx<{ userId: string }[]>`select user_id from group_memberships where group_id = any(${groupIds}) and role in ('leader','co_leader')`).map((x) => x.userId);
}

export async function createRequest(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title');
    if (!title) throw new UserError('Give the request a short title.');
    const from = str(fd, 'requesting_group_id');
    const targets = [...new Set(list(fd, 'target_groups'))].filter((g) => g !== from);
    if (!from) throw new UserError('Choose the group that is asking.');
    if (!targets.length) throw new UserError('Choose at least one group to ask.');
    if (!u.groups.some((g) => g.groupId === from && g.role !== 'observer') && !can(u, 'coordination.manage_requests')) throw new UserError('You can only make requests on behalf of groups you belong to.');
    const type = TYPES.includes(str(fd, 'request_type')) ? str(fd, 'request_type') : 'input';
    const id = await asUser(u.id, async (tx) => {
      const shared = targets.map((g) => ({ groupId: g, level: 'edit' as const }));
      const channelId = await createResource(tx, u.id, { kind: 'channel', title: `Request: ${title}`.slice(0, 480), ownerGroupId: from, visibility: 'selected_groups', sharedGroups: shared, actionLevel: 'view' });
      await tx`insert into channels(resource_id, channel_type, topic) values (${channelId}, 'request', ${'Discussion of the collaboration request “' + title.slice(0, 200) + '”'})`;
      const id = await createResource(tx, u.id, { kind: 'collab_request', title, description: optStr(fd, 'description'), ownerGroupId: from, visibility: 'selected_groups', sharedGroups: shared, searchText: [optStr(fd, 'description'), optStr(fd, 'expected_contribution')].filter(Boolean).join('\n') });
      await tx`insert into collab_requests(resource_id, requesting_group_id, request_type, expected_contribution, priority, due_date, channel_id)
               values (${id}, ${from}, ${type}, ${optStr(fd, 'expected_contribution')}, ${optStr(fd, 'priority') ?? 'normal'}, ${optStr(fd, 'due_date')}, ${channelId})`;
      for (const g of targets) await tx`insert into collab_request_targets(request_id, group_id) values (${id}, ${g})`;
      await tx`insert into collab_request_people(request_id, user_id, side) values (${id}, ${u.id}, 'requester')`;
      for (const p of list(fd, 'responders')) await tx`insert into collab_request_people(request_id, user_id, side) values (${id}, ${p}, 'responder') on conflict do nothing`;
      for (const l of list(fd, 'related')) await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${id}, ${l}, 'related', ${u.id}) on conflict do nothing`;
      await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${id}, ${channelId}, 'discussion', ${u.id}) on conflict do nothing`;
      await audit(tx, 'request.created', { resourceId: id, groupId: from, new: { title, targets, type } });
      await activity(tx, 'created', id, from, `asked ${targets.length > 1 ? 'other groups' : 'another group'} for ${type === 'review' ? 'a review' : type === 'expertise' ? 'expertise' : 'input'}: “${title}”`);
      const notifyIds = [...new Set([...(await leadersOf(tx, targets)), ...list(fd, 'responders')])].filter((x) => x !== u.id);
      await notify(tx, notifyIds, { type: 'collab_request', title: `New collaboration request: “${title}”`, body: optStr(fd, 'expected_contribution'), resourceId: id, link: `/hub/requests/${id}` });
      return id;
    });
    redirect(`/hub/requests/${id}`);
  });
}

/** Load permitted reference options only when someone opens the response or completion form. */
export async function outcomeChoices(id: string) {
  return run(async () => {
    const u = await requireMember();
    return asUser(u.id, async tx => {
      await requireLevel(tx, id, 3, 'collab_request');
      return tx<{ id: string; kind: string; title: string; versions: { id: string; label: string }[] }[]>`
        select r.id, r.kind::text, r.title,
          coalesce((select json_agg(json_build_object('id', v.id, 'label', concat('v', v.version_number, ' · ',
            coalesce(v.name, v.kind), ' · ', to_char(v.created_at,'YYYY-MM-DD HH24:MI'))) order by v.version_number desc)
            from document_versions v where v.resource_id = r.id), '[]') as versions
        from resources r where r.kind in ('document','decision','deliverable') and r.deleted_at is null
          and r.archived_at is null and app.can_view(r.id)
        order by lower(r.title)`;
    });
  });
}

// Use the existing link graph. The immutable version number is unique within a document.
async function linkOutcome(tx: Tx, id: string, actor: string, fd: FormData) {
  const link = async (to: string, relation: string) => {
    await tx`insert into resource_links(from_id, to_id, relation, created_by)
      values (${id}, ${to}, ${relation}, ${actor}) on conflict do nothing`;
  };
  for (const [kind, relation] of [['decision', 'Decision'], ['deliverable', 'Informs']] as const) {
    const target = optStr(fd, kind);
    if (!target) continue;
    await requireLevel(tx, target, 1, kind);
    await link(target, relation);
  }
  const doc = optStr(fd, 'document');
  if (doc) {
    await requireLevel(tx, doc, 1, 'document');
    const [version] = await tx<{ versionNumber: number }[]>`select version_number from document_versions
      where resource_id = ${doc} and id = ${optStr(fd, 'version')}`;
    if (!version) throw new UserError('Choose a saved version of the selected document.');
    await link(doc, 'Evidence v' + version.versionNumber);
  }
}

export async function respondToRequest(id: string, groupId: string, response: 'accepted' | 'declined' | 'responded', fd?: FormData) {
  return run(async () => {
    const u = await requireUser();
    if (!u.groups.some((g) => g.groupId === groupId && g.role !== 'observer') && !can(u, 'coordination.manage_requests')) throw new UserError('Only members of the group that was asked can answer for it.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'collab_request');
      const up = await tx`update collab_request_targets set response_status = ${response} where request_id = ${id} and group_id = ${groupId} returning 1`;
      if (!up.length) throw new UserError('That group is not a target of this request.');
      await tx`insert into collab_request_people(request_id, user_id, side) values (${id}, ${u.id}, 'responder') on conflict do nothing`;
      const [c] = await tx<{ requestStatus: string; requestingGroupId: string; channelId: string | null }[]>`select request_status, requesting_group_id, channel_id from collab_requests where resource_id = ${id}`;
      const next = response === 'accepted' && c.requestStatus === 'open' ? 'acknowledged' : response === 'responded' ? 'responded'
        : response === 'declined' && !(await tx`select 1 from collab_request_targets where request_id = ${id} and response_status <> 'declined'`).length ? 'declined' : c.requestStatus;
      if (next !== c.requestStatus) await tx`update collab_requests set request_status = ${next} where resource_id = ${id}`;
      if (response === 'responded' && fd) await linkOutcome(tx, id, u.id, fd);
      const note = fd ? optStr(fd, 'note') : null;
      if (note && c.channelId) await tx`insert into messages(channel_id, author_id, body) values (${c.channelId}, ${u.id}, ${`[${response === 'accepted' ? 'Accepted' : response === 'declined' ? 'Declined' : 'Response'}] ${note}`})`;
      const [g] = await tx<{ code: string }[]>`select code from groups where id = ${groupId}`;
      await audit(tx, `request.${response}`, { resourceId: id, groupId, new: { group: g.code, note } });
      await activity(tx, 'updated', id, groupId, `${response === 'accepted' ? 'accepted' : response === 'declined' ? 'declined' : 'responded to'} the request “${r.title}” for ${g.code}`);
      const requesters = (await tx<{ userId: string }[]>`select user_id from collab_request_people where request_id = ${id} and side = 'requester'`).map((x) => x.userId);
      await notify(tx, [...requesters, ...(await leadersOf(tx, [c.requestingGroupId]))].filter((x) => x !== u.id), { type: 'collab_request', title: `${g.code} ${response} your request “${r.title}”`, body: note, resourceId: id, link: `/hub/requests/${id}` });
      await broadcast(tx, { t: 'request', r: id });
    });
  }, 'Response recorded');
}

export async function setRequestStatus(id: string, status: string, fd?: FormData) {
  return run(async () => {
    const u = await requireUser();
    if (!REQUEST_STATUS[status]) throw new UserError('Unknown status.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'collab_request');
      const [c] = await tx<{ requestStatus: string; requestingGroupId: string }[]>`select request_status, requesting_group_id from collab_requests where resource_id = ${id}`;
      const requesterSide = u.groups.some((g) => g.groupId === c.requestingGroupId && g.role !== 'observer') || can(u, 'coordination.manage_requests');
      if (['completed', 'cancelled'].includes(status) && !requesterSide) throw new UserError('Only the requesting group (or a coordinator) can close or cancel a request.');
      const outcome = fd ? optStr(fd, 'outcome') : null;
      if (status === 'completed' && fd) await linkOutcome(tx, id, u.id, fd);
      await tx`update collab_requests set request_status = ${status}, outcome = coalesce(${outcome}, outcome),
                 closed_at = case when ${status} in ('completed','declined','cancelled') then now() else null end where resource_id = ${id}`;
      await audit(tx, 'request.status_changed', { resourceId: id, groupId: c.requestingGroupId, old: { status: c.requestStatus }, new: { status, outcome } });
      await activity(tx, status === 'completed' ? 'completed' : 'updated', id, c.requestingGroupId, `marked the request “${r.title}” as ${REQUEST_STATUS[status].label.toLowerCase()}`);
      const people = (await tx<{ userId: string }[]>`select distinct user_id from collab_request_people where request_id = ${id}`).map((x) => x.userId).filter((x) => x !== u.id);
      await notify(tx, people, { type: 'collab_request', title: `Request “${r.title}”: ${REQUEST_STATUS[status].label}`, body: outcome, resourceId: id, link: `/hub/requests/${id}` });
      await broadcast(tx, { t: 'request', r: id });
    });
  }, 'Status updated');
}

export async function addRequestPeople(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const side = str(fd, 'side') === 'requester' ? 'requester' : 'responder';
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'collab_request');
      const people = list(fd, 'people');
      for (const p of people) await tx`insert into collab_request_people(request_id, user_id, side) values (${id}, ${p}, ${side}) on conflict do nothing`;
      await audit(tx, 'request.people_added', { resourceId: id, new: { side, people } });
      await notify(tx, people.filter((p) => p !== u.id), { type: 'collab_request', title: `You were added to the request “${r.title}”`, resourceId: id, link: `/hub/requests/${id}` });
    });
  }, 'People added');
}
