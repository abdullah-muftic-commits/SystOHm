'use server';
import { redirect } from 'next/navigation';
import { requireUser, requireMember, canGroup } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { createResource, requireLevel, type Visibility } from '@/lib/resources';
import { audit, activity, notify, broadcast } from '@/lib/events';
import { minutesTemplate } from '@/lib/meetings';
import { jsonToText, wordCount } from '@/lib/editor/extensions';
import { fmtDateTime } from '@/lib/time';
import { randomToken, sha256 } from '@/lib/crypto';
import type { Tx } from '@/lib/db';

const TYPES = ['wg', 'cross_wg', 'mc', 'conference', 'workshop', 'training_school', 'stsm', 'deadline', 'other'];

function parseLocal(v: string | null, tz: string): Date | null {
  if (!v) return null;
  // datetime-local values are interpreted in the meeting's time zone.
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new UserError('A date is not valid.');
  if (/[zZ]|[+-]\d\d:\d\d$/.test(v)) return d;
  const asUtc = new Date(v + 'Z');
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(asUtc);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second'));
  return new Date(asUtc.getTime() - (shown - asUtc.getTime()));
}

async function addParticipants(tx: Tx, meetingId: string, ids: string[], role = 'participant') {
  for (const p of [...new Set(ids)]) await tx`insert into meeting_participants(meeting_id, user_id, role) values (${meetingId}, ${p}, ${role}) on conflict do nothing`;
}

export async function createMeeting(fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const title = str(fd, 'title');
    if (!title) throw new UserError('Give the meeting a title.');
    const type = TYPES.includes(str(fd, 'meeting_type')) ? str(fd, 'meeting_type') : 'wg';
    const groupId = optStr(fd, 'group_id');
    const tz = optStr(fd, 'timezone') ?? u.timezone;
    const planning = fd.get('find_time') === 'on';
    const starts = planning ? null : parseLocal(optStr(fd, 'starts_at'), tz);
    const ends = planning ? null : parseLocal(optStr(fd, 'ends_at'), tz);
    if (!planning && !starts) throw new UserError('Choose a start time, or tick “Find a time with a poll”.');
    if (starts && ends && ends < starts) throw new UserError('The meeting ends before it starts.');
    const options = planning ? list(fd, 'option_start').map((s, i) => ({ s: parseLocal(s, tz), e: parseLocal(list(fd, 'option_end')[i] ?? null, tz) })).filter((o) => o.s) : [];
    if (planning && options.length < 2) throw new UserError('Offer at least two possible times.');
    const visibility = (optStr(fd, 'visibility') ?? (groupId ? 'group' : 'private')) as Visibility;
    const shared = list(fd, 'shared_groups');
    const id = await asUser(u.id, async (tx) => {
      if (groupId && !canGroup(u, groupId, 'group.manage_meetings') && !u.groups.some((g) => g.groupId === groupId && g.role !== 'observer'))
        throw new UserError('You can only organise meetings for groups you belong to.');
      const [ok] = await tx<{ v: boolean }[]>`select app.can_create(${groupId}::uuid, ${visibility}::visibility, 'meeting'::resource_kind, null::uuid) as v`;
      if (!ok?.v) throw new UserError('You cannot create meetings here.');
      const id = await createResource(tx, u.id, { kind: 'meeting', title, description: optStr(fd, 'description'), ownerGroupId: groupId, visibility, actionLevel: 'view',
        sharedGroups: shared.map((g) => ({ groupId: g, level: 'view' as const })), searchText: optStr(fd, 'description') });
      await tx`insert into meetings(resource_id, meeting_type, starts_at, ends_at, all_day, timezone, location, video_url, meeting_status)
               values (${id}, ${type}, ${starts}, ${ends ?? (starts ? new Date(+starts + 3600e3) : null)}, ${fd.get('all_day') === 'on'}, ${tz}, ${optStr(fd, 'location')}, ${optStr(fd, 'video_url')}, ${planning ? 'planning' : 'scheduled'})`;
      await tx`insert into meeting_participants(meeting_id, user_id, rsvp, role) values (${id}, ${u.id}, 'yes', 'organiser')`;
      let people = list(fd, 'participants');
      if (fd.get('invite_group') === 'on' && groupId) people = [...people, ...(await tx<{ userId: string }[]>`select user_id from group_memberships where group_id = ${groupId}`).map((x) => x.userId)];
      people = people.filter((p) => p !== u.id);
      await addParticipants(tx, id, people);
      // Participants who could not otherwise see the meeting get an explicit view grant.
      for (const p of people) {
        const [v] = await tx<{ v: boolean }[]>`select app.level_for(${id}, ${p}) >= 1 as v`;
        if (!v?.v) await tx`insert into resource_grants(resource_id, user_id, level, granted_by) values (${id}, ${p}, 'comment', ${u.id}) on conflict do nothing`;
      }
      for (const o of options) await tx`insert into meeting_time_options(meeting_id, starts_at, ends_at) values (${id}, ${o.s}, ${o.e ?? new Date(+o.s! + 3600e3)})`;
      await audit(tx, 'meeting.created', { resourceId: id, groupId, new: { title, type, starts, planning, participants: people.length } });
      await activity(tx, 'created', id, groupId, planning ? `started finding a time for “${title}”` : `scheduled “${title}”`);
      await notify(tx, people, { type: 'meeting', title: planning ? `When can you meet? “${title}”` : `Invitation: “${title}”`, body: starts ? fmtDateTime(starts, tz) + ` (${tz})` : 'Please give your availability.', resourceId: id, link: `/meetings/${id}` });
      return id;
    });
    redirect(`/meetings/${id}`);
  });
}

export async function updateMeeting(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'meeting');
      const [m] = await tx<{ timezone: string; startsAt: Date | null; endsAt: Date | null; location: string | null; videoUrl: string | null }[]>`select timezone, starts_at, ends_at, location, video_url from meetings where resource_id = ${id}`;
      const tz = optStr(fd, 'timezone') ?? m.timezone;
      const starts = fd.has('starts_at') ? parseLocal(optStr(fd, 'starts_at'), tz) : m.startsAt;
      const ends = fd.has('ends_at') ? parseLocal(optStr(fd, 'ends_at'), tz) : m.endsAt;
      if (starts && ends && ends < starts) throw new UserError('The meeting ends before it starts.');
      await tx`update meetings set starts_at = ${starts}, ends_at = ${ends}, timezone = ${tz}, location = ${fd.has('location') ? optStr(fd, 'location') : m.location},
                 video_url = ${fd.has('video_url') ? optStr(fd, 'video_url') : m.videoUrl}, meeting_status = case when meeting_status = 'planning' and ${starts}::timestamptz is not null then 'scheduled' else meeting_status end
               where resource_id = ${id}`;
      if (fd.has('description') || fd.has('title')) await tx`update resources set title = coalesce(${optStr(fd, 'title')}, title), description = ${optStr(fd, 'description')}, updated_by = ${u.id} where id = ${id}`;
      const changedTime = +(starts ?? 0) !== +(m.startsAt ?? 0);
      await audit(tx, 'meeting.updated', { resourceId: id, groupId: r.ownerGroupId, old: { starts: m.startsAt, location: m.location }, new: { starts, location: optStr(fd, 'location') } });
      if (changedTime && starts) {
        const ps = await tx<{ userId: string }[]>`select user_id from meeting_participants where meeting_id = ${id} and user_id <> ${u.id}`;
        await notify(tx, ps.map((p) => p.userId), { type: 'meeting', title: `Time changed: “${r.title}”`, body: `${fmtDateTime(starts, tz)} (${tz})`, resourceId: id, link: `/meetings/${id}` });
      }
      await broadcast(tx, { t: 'meeting', r: id });
    });
  }, 'Meeting updated');
}

export async function setMeetingStatus(id: string, status: 'held' | 'cancelled' | 'scheduled') {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'meeting');
      await tx`update meetings set meeting_status = ${status} where resource_id = ${id}`;
      await audit(tx, `meeting.${status}`, { resourceId: id, groupId: r.ownerGroupId });
      if (status === 'cancelled') {
        const ps = await tx<{ userId: string }[]>`select user_id from meeting_participants where meeting_id = ${id} and user_id <> ${u.id}`;
        await notify(tx, ps.map((p) => p.userId), { type: 'meeting', title: `Cancelled: “${r.title}”`, resourceId: id, link: `/meetings/${id}` });
      }
      await activity(tx, 'updated', id, r.ownerGroupId, status === 'cancelled' ? `cancelled “${r.title}”` : status === 'held' ? `marked “${r.title}” as held` : `reinstated “${r.title}”`);
      await broadcast(tx, { t: 'meeting', r: id });
    });
  }, status === 'cancelled' ? 'Meeting cancelled' : 'Updated');
}

export async function rsvp(id: string, answer: 'yes' | 'no' | 'maybe') {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 1, 'meeting');
      await tx`insert into meeting_participants(meeting_id, user_id, rsvp) values (${id}, ${u.id}, ${answer}) on conflict (meeting_id, user_id) do update set rsvp = ${answer}`;
      await broadcast(tx, { t: 'meeting', r: id });
    });
  }, answer === 'yes' ? 'See you there' : 'Reply saved');
}

export async function addParticipantsAction(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'meeting');
      const people = list(fd, 'participants').filter((p) => p !== u.id);
      await addParticipants(tx, id, people, fd.get('optional') === 'on' ? 'optional' : 'participant');
      for (const p of people) {
        const [v] = await tx<{ v: boolean }[]>`select app.level_for(${id}, ${p}) >= 1 as v`;
        if (!v?.v) await tx`insert into resource_grants(resource_id, user_id, level, granted_by) values (${id}, ${p}, 'comment', ${u.id}) on conflict do nothing`;
      }
      await audit(tx, 'meeting.participants_added', { resourceId: id, groupId: r.ownerGroupId, new: { count: people.length } });
      await notify(tx, people, { type: 'meeting', title: `Invitation: “${r.title}”`, resourceId: id, link: `/meetings/${id}` });
    });
  }, 'Participants added');
}

export async function setAttendance(id: string, userId: string, attended: boolean) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'meeting');
      await tx`update meeting_participants set attended = ${attended} where meeting_id = ${id} and user_id = ${userId}`;
    });
  });
}

/* ---------------------------------------------------------------- availability poll */

export async function voteTimes(id: string, votes: Record<string, 'yes' | 'maybe' | 'no'>) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 1, 'meeting');
      const opts = (await tx<{ id: string }[]>`select id from meeting_time_options where meeting_id = ${id}`).map((o) => o.id);
      for (const [opt, a] of Object.entries(votes)) {
        if (!opts.includes(opt) || !['yes', 'maybe', 'no'].includes(a)) continue;
        await tx`insert into meeting_time_votes(option_id, user_id, availability) values (${opt}, ${u.id}, ${a}) on conflict (option_id, user_id) do update set availability = ${a}`;
      }
      await broadcast(tx, { t: 'meeting', r: id });
    });
  }, 'Availability saved');
}

export async function chooseTime(id: string, optionId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'meeting');
      const [o] = await tx<{ startsAt: Date; endsAt: Date }[]>`select starts_at, ends_at from meeting_time_options where id = ${optionId} and meeting_id = ${id}`;
      if (!o) throw new UserError('That time option does not exist.');
      const [m] = await tx<{ timezone: string }[]>`update meetings set starts_at = ${o.startsAt}, ends_at = ${o.endsAt}, meeting_status = 'scheduled' where resource_id = ${id} returning timezone`;
      await audit(tx, 'meeting.time_chosen', { resourceId: id, groupId: r.ownerGroupId, new: { starts: o.startsAt } });
      const ps = await tx<{ userId: string }[]>`select user_id from meeting_participants where meeting_id = ${id} and user_id <> ${u.id}`;
      await notify(tx, ps.map((p) => p.userId), { type: 'meeting', title: `Time confirmed: “${r.title}”`, body: `${fmtDateTime(o.startsAt, m.timezone)} (${m.timezone})`, resourceId: id, link: `/meetings/${id}` });
      await activity(tx, 'updated', id, r.ownerGroupId, `confirmed the time for “${r.title}”`);
      await broadcast(tx, { t: 'meeting', r: id });
    });
  }, 'Time confirmed and participants notified');
}

/* ---------------------------------------------------------------- agenda */

export async function addAgendaItem(id: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const title = str(fd, 'title');
    if (!title) throw new UserError('Give the item a title.');
    await asUser(u.id, async (tx) => {
      await requireLevel(tx, id, 3, 'meeting');
      const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(position), -1)::int + 1 as n from meeting_agenda_items where meeting_id = ${id}`;
      const mins = Number(str(fd, 'duration_minutes')) || null;
      await tx`insert into meeting_agenda_items(meeting_id, position, title, notes, owner_id, duration_minutes, source_resource_id)
               values (${id}, ${n}, ${title.slice(0, 300)}, ${optStr(fd, 'notes')}, ${optStr(fd, 'owner_id')}, ${mins}, ${optStr(fd, 'source_resource_id')})`;
      await audit(tx, 'meeting.agenda_item_added', { resourceId: id, new: { title } });
      await broadcast(tx, { t: 'meeting', r: id });
    });
  });
}

export async function updateAgendaItem(itemId: string, fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [it] = await tx<{ meetingId: string }[]>`select meeting_id from meeting_agenda_items where id = ${itemId}`;
      if (!it) throw new UserError('Item not found.');
      await requireLevel(tx, it.meetingId, 3, 'meeting');
      await tx`update meeting_agenda_items set title = coalesce(${optStr(fd, 'title')}, title), notes = ${optStr(fd, 'notes')}, outcome = ${optStr(fd, 'outcome')},
                 duration_minutes = ${Number(str(fd, 'duration_minutes')) || null} where id = ${itemId}`;
      await broadcast(tx, { t: 'meeting', r: it.meetingId });
    });
  }, 'Saved');
}

export async function moveAgendaItem(itemId: string, dir: -1 | 1) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [it] = await tx<{ meetingId: string; position: number }[]>`select meeting_id, position from meeting_agenda_items where id = ${itemId}`;
      if (!it) throw new UserError('Item not found.');
      await requireLevel(tx, it.meetingId, 3, 'meeting');
      const items = await tx<{ id: string }[]>`select id from meeting_agenda_items where meeting_id = ${it.meetingId} order by position, id`;
      const i = items.findIndex((x) => x.id === itemId); const j = i + dir;
      if (j < 0 || j >= items.length) return;
      [items[i], items[j]] = [items[j], items[i]];
      for (const [k, x] of items.entries()) await tx`update meeting_agenda_items set position = ${k} where id = ${x.id}`;
      await broadcast(tx, { t: 'meeting', r: it.meetingId });
    });
  });
}

export async function deleteAgendaItem(itemId: string) {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      const [it] = await tx<{ meetingId: string; title: string }[]>`select meeting_id, title from meeting_agenda_items where id = ${itemId}`;
      if (!it) return;
      await requireLevel(tx, it.meetingId, 3, 'meeting');
      await tx`delete from meeting_agenda_items where id = ${itemId}`;
      await audit(tx, 'meeting.agenda_item_removed', { resourceId: it.meetingId, old: { title: it.title } });
      await broadcast(tx, { t: 'meeting', r: it.meetingId });
    });
  }, 'Item removed');
}

/* ---------------------------------------------------------------- documents */

/** Creates the agenda or minutes as a collaborative document attached to the meeting. */
export async function createMeetingDoc(id: string, which: 'agenda' | 'minutes') {
  return run(async () => {
    const u = await requireUser();
    const docId = await asUser(u.id, async (tx) => {
      const r = await requireLevel(tx, id, 3, 'meeting');
      const [m] = await tx<{ startsAt: Date | null; timezone: string; agendaDocId: string | null; minutesDocId: string | null }[]>`select starts_at, timezone, agenda_doc_id, minutes_doc_id from meetings where resource_id = ${id}`;
      const existing = which === 'agenda' ? m.agendaDocId : m.minutesDocId;
      if (existing) return existing;
      const agenda = await tx<{ title: string; notes: string | null; owner: string | null }[]>`select title, notes, app.display_name(owner_id) as owner from meeting_agenda_items where meeting_id = ${id} order by position`;
      const ps = await tx<{ name: string; rsvp: string; attended: boolean | null }[]>`select app.display_name(user_id) as name, rsvp, attended from meeting_participants where meeting_id = ${id} order by 1`;
      const when = m.startsAt ? `${fmtDateTime(m.startsAt, m.timezone)} (${m.timezone})` : 'To be confirmed';
      let json: object;
      if (which === 'minutes') {
        json = minutesTemplate({ title: r.title, when, attendees: ps.filter((p) => p.attended ?? p.rsvp === 'yes').map((p) => p.name), apologies: ps.filter((p) => p.rsvp === 'no' || p.attended === false).map((p) => p.name), agenda });
      } else {
        const [tpl] = await tx<{ content: object }[]>`select content from templates where key = 'meeting_agenda' and archived_at is null`;
        json = agenda.length ? {
          type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: `Agenda — ${r.title}` }] },
            { type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'When: ' }, { type: 'text', text: when }] },
            { type: 'orderedList', content: agenda.map((a) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: a.title + (a.owner ? ` — ${a.owner}` : '') }] }] })) }],
        } : tpl?.content ?? { type: 'doc', content: [{ type: 'paragraph' }] };
      }
      const title = `${which === 'agenda' ? 'Agenda' : 'Minutes'}: ${r.title}`.slice(0, 480);
      const text = jsonToText(json);
      const docId = await createResource(tx, u.id, { kind: 'document', title, ownerGroupId: r.ownerGroupId, visibility: r.visibility, parentId: null, category: which === 'agenda' ? 'Agenda' : 'Minutes', searchText: text });
      await tx`insert into documents(resource_id, content_json, template_key, word_count, last_edited_by, last_edited_at) values (${docId}, ${tx.json(json as never)}, ${'meeting_' + which}, ${wordCount(text)}, ${u.id}, now())`;
      await tx`insert into document_versions(resource_id, version_number, name, kind, content_json, created_by) values (${docId}, 1, 'Created', 'initial', ${tx.json(json as never)}, ${u.id})`;
      await tx`insert into document_contributors(resource_id, user_id) values (${docId}, ${u.id}) on conflict do nothing`;
      // Same audience as the meeting: shared groups and personal grants are copied.
      await tx`insert into resource_groups(resource_id, group_id, level, added_by) select ${docId}, group_id, level, ${u.id} from resource_groups where resource_id = ${id} on conflict do nothing`;
      await tx`insert into resource_grants(resource_id, user_id, level, granted_by) select ${docId}, user_id, case when level = 'manage' then 'edit'::access_level else level end, ${u.id} from resource_grants where resource_id = ${id} and user_id <> ${u.id} on conflict do nothing`;
      if (which === 'agenda') await tx`update meetings set agenda_doc_id = ${docId} where resource_id = ${id}`;
      else await tx`update meetings set minutes_doc_id = ${docId} where resource_id = ${id}`;
      await tx`insert into resource_links(from_id, to_id, relation, created_by) values (${id}, ${docId}, ${which}, ${u.id}) on conflict do nothing`;
      await audit(tx, 'document.created', { resourceId: docId, groupId: r.ownerGroupId, new: { title, meeting: id } });
      await activity(tx, 'created', docId, r.ownerGroupId, `started the ${which} for “${r.title}”`);
      return docId;
    });
    redirect(`/docs/${docId}`);
  });
}

/* ---------------------------------------------------------------- calendar feed */

export async function resetCalendarFeed() {
  return run(async () => {
    const u = await requireUser();
    const key = randomToken(24);
    await asUser(u.id, async (tx) => {
      await tx`insert into user_preferences(user_id, calendar_feed_hash) values (${u.id}, ${sha256(key)}) on conflict (user_id) do update set calendar_feed_hash = ${sha256(key)}, updated_at = now()`;
      await audit(tx, 'calendar.feed_reset', { security: true });
    });
    return { url: `/api/calendar/feed/${u.id}.${key}` };
  }, 'New private calendar link created. Old links stop working.');
}

export async function disableCalendarFeed() {
  return run(async () => {
    const u = await requireUser();
    await asUser(u.id, async (tx) => {
      await tx`update user_preferences set calendar_feed_hash = null where user_id = ${u.id}`;
      await audit(tx, 'calendar.feed_disabled', { security: true });
    });
  }, 'Calendar link disabled');
}
