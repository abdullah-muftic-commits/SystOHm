'use server';
import { redirect } from 'next/navigation';
import { requireUser, requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';
import { DECISION_STATUS, DECISION_TYPES } from '@/lib/decisions';

export async function createDecision(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title');
    const body = str(fd, 'decision_body');
    if (!title || !body) throw new UserError('Add a title and describe the decision.');
    const type = str(fd, 'decision_type') || 'group';
    if (!DECISION_TYPES[type]) throw new UserError('Unknown decision type.');
    const groupId = optStr(fd, 'group_id');
    const visibility = (optStr(fd, 'visibility') ?? (groupId ? 'action' : 'private')) as Visibility;
    const id = await asUser(u.id, async (tx) => {
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'decision'::resource_kind, null::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot record decisions for this group.');
      const id = await createResource(tx, u.id, { kind: 'decision', title, ownerGroupId: groupId, visibility, actionLevel: 'comment', searchText: [body, optStr(fd, 'rationale')].filter(Boolean).join('\n') });
      await tx`insert into decisions(resource_id, decision_type, decision_body, rationale, decision_status, proposed_by_user, proposed_by_group, meeting_id, implementation_owner_id, decided_on, procedure_note)
               values (${id}, ${type}, ${body}, ${optStr(fd, 'rationale')}, 'draft', ${u.id}, ${groupId}, ${optStr(fd, 'meeting_id')}, ${optStr(fd, 'implementation_owner_id')}, null, ${optStr(fd, 'procedure_note')})`;
      await audit(tx, 'decision.created', { resourceId: id, groupId, new: { title, type, visibility } });
      await activity(tx, 'created', id, groupId, `proposed the decision “${title}”`);
      return id;
    });
    redirect(`/decisions/${id}`);
  });
}

export async function updateDecision(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'decision');
      const [old] = await tx<Record<string, unknown>[]>`select decision_body, rationale, outcome, implementation_owner_id, meeting_id, procedure_note, decided_on::text from decisions where resource_id = ${id}`;
      // Fields not present in the form keep their current values.
      const keep = (k: string, cur: unknown) => (fd.has(k) ? optStr(fd, k) : (cur as string | null));
      const next = {
        decision_body: str(fd, 'decision_body') || (old.decisionBody as string), rationale: keep('rationale', old.rationale), outcome: keep('outcome', old.outcome),
        implementation_owner_id: keep('implementation_owner_id', old.implementationOwnerId), meeting_id: keep('meeting_id', old.meetingId),
        procedure_note: keep('procedure_note', old.procedureNote), decided_on: keep('decided_on', old.decidedOn),
      };
      await tx`update decisions set decision_body = ${next.decision_body}, rationale = ${next.rationale}, outcome = ${next.outcome}, implementation_owner_id = ${next.implementation_owner_id},
                 meeting_id = ${next.meeting_id}, procedure_note = ${next.procedure_note}, decided_on = ${next.decided_on} where resource_id = ${id}`;
      await tx`update resources set search_text = ${[next.decision_body, next.rationale, next.outcome].filter(Boolean).join('\n')}, updated_by = ${u.id} where id = ${id}`;
      await audit(tx, 'decision.updated', { resourceId: id, groupId: r.ownerGroupId, old, new: next });
    });
  }, 'Decision updated');
}

const FLOW: Record<string, string[]> = {
  draft: ['consultation', 'voting', 'approved', 'rejected', 'withdrawn'],
  consultation: ['draft', 'voting', 'approved', 'rejected', 'withdrawn'],
  voting: ['consultation', 'approved', 'rejected', 'withdrawn'],
  approved: ['superseded', 'amended'], rejected: ['draft'], amended: ['superseded'], superseded: [], withdrawn: ['draft'],
};

/** Moves a decision through its workflow. Final outcomes are additionally enforced by a database trigger. */
export async function setDecisionStatus(id: string, status: string, fd?: FormData) {
  return run(async () => {
    const u = await requireUser();
    if (!DECISION_STATUS[status]) throw new UserError('Unknown status.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'decision');
      const [d] = await tx<{ decisionStatus: string; decisionType: string; decidedOn: string | null }[]>`select decision_status, decision_type, decided_on::text from decisions where resource_id = ${id}`;
      if (!FLOW[d.decisionStatus]?.includes(status)) throw new UserError(`A decision that is “${DECISION_STATUS[d.decisionStatus].label}” cannot move to “${DECISION_STATUS[status].label}”.`);
      if (d.decisionType === 'mc' && (status === 'approved' || status === 'rejected') && !can(u, 'decisions.approve_mc'))
        throw new UserError('Only the Chair, Vice-Chair or other authorised leadership can record the outcome of a Management Committee decision.');
      if ((status === 'approved' || status === 'rejected' || status === 'superseded' || status === 'amended') && r.level < 4 && !(d.decisionType === 'mc' && can(u, 'decisions.approve_mc')))
        throw new UserError('Only the people who manage this decision (usually the group leaders) can record a final outcome.');
      const closes = status === 'voting' ? (fd && optStr(fd, 'voting_closes_at') ? new Date(optStr(fd, 'voting_closes_at')!) : new Date(Date.now() + 7 * 864e5)) : null;
      await tx`update decisions set decision_status = ${status},
                 decided_on = case when ${status} in ('approved','rejected') then coalesce(decided_on, current_date) else decided_on end,
                 voting_closes_at = case when ${status} = 'voting' then ${closes} else voting_closes_at end,
                 outcome = coalesce(${fd ? optStr(fd, 'outcome') : null}, outcome)
               where resource_id = ${id}`;
      if (status === 'superseded' && fd && optStr(fd, 'superseded_by')) {
        const by = optStr(fd, 'superseded_by')!;
        await requireLevel(tx, by, 3, 'decision');
        await tx`update decisions set supersedes_id = ${id} where resource_id = ${by}`;
      }
      await audit(tx, `decision.${status}`, { resourceId: id, groupId: r.ownerGroupId, old: { status: d.decisionStatus }, new: { status } });
      await activity(tx, status === 'approved' ? 'approved' : 'updated', id, r.ownerGroupId, `${status === 'voting' ? 'opened voting on' : status === 'approved' ? 'recorded approval of' : `marked ${DECISION_STATUS[status].label.toLowerCase()}:`} “${r.title}”`);
      const followers = await tx<{ userId: string }[]>`select user_id from subscriptions where resource_id = ${id} union select created_by from resources where id = ${id}`;
      await notify(tx, followers.map((f) => f.userId).filter((x) => x !== u.id), { type: 'decision', title: `Decision ${DECISION_STATUS[status].label.toLowerCase()}: “${r.title}”`, resourceId: id, link: `/decisions/${id}` });
      if (status === 'voting' && r.ownerGroupId) {
        const members = await tx<{ userId: string }[]>`select user_id from group_memberships where group_id = ${r.ownerGroupId} and role <> 'observer' and user_id <> ${u.id}`;
        await notify(tx, members.map((m) => m.userId), { type: 'decision', title: `Your vote is requested: “${r.title}”`, resourceId: id, link: `/decisions/${id}`, groupKey: `vote:${id}` });
      }
      await broadcast(tx, { t: 'decision', r: id });
    });
  }, 'Status updated');
}

export async function castVote(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const vote = str(fd, 'vote');
    if (!['for', 'against', 'abstain'].includes(vote)) throw new UserError('Choose for, against or abstain.');
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 2, 'decision');
      const [d] = await tx<{ decisionStatus: string; votingClosesAt: Date | null; decisionType: string }[]>`select decision_status, voting_closes_at, decision_type from decisions where resource_id = ${id}`;
      if (d.decisionStatus !== 'voting') throw new UserError('Voting is not open for this decision.');
      if (d.votingClosesAt && d.votingClosesAt < new Date()) throw new UserError('Voting has closed.');
      // Votes are cast by members of the deciding body (the owning group), never by guests.
      if (u.isGuest) throw new UserError('Guests cannot vote.');
      if (r.ownerGroupId && !u.groups.some((g) => g.groupId === r.ownerGroupId && g.role !== 'observer')) throw new UserError('Only members of the deciding group can vote.');
      await tx`insert into decision_votes(decision_id, user_id, vote, comment) values (${id}, ${u.id}, ${vote}, ${optStr(fd, 'comment')})
               on conflict (decision_id, user_id) do update set vote = excluded.vote, comment = excluded.comment, voted_at = now()`;
      await audit(tx, 'decision.vote_cast', { resourceId: id, groupId: r.ownerGroupId, new: { vote } });
      await broadcast(tx, { t: 'decision', r: id });
    });
  }, 'Vote recorded');
}
