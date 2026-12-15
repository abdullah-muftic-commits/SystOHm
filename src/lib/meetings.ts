import 'server-only';
import type { Tx } from './db';
import { MEETING_TYPES } from './labels';

export type CalEvent = {
  id: string; kind: 'meeting' | 'task' | 'deliverable' | 'milestone'; title: string; start: Date; end: Date | null; allDay: boolean;
  groupCode: string | null; groupColor: string | null; meetingType?: string; status?: string; rsvp?: string | null; href: string;
};

/** Everything with a date that the user may see, for the calendar (RLS applies). */
export async function calendarEvents(tx: Tx, userId: string, from: Date, to: Date, f: { groupId?: string; mine?: boolean; types?: string[] } = {}) {
  const g = f.groupId ?? null;
  const meetings = await tx<CalEvent[]>`
    select r.id, 'meeting' as kind, r.title, m.starts_at as start, m.ends_at as end, m.all_day, g.code as group_code, g.color as group_color, m.meeting_type, m.meeting_status as status,
           (select rsvp from meeting_participants p where p.meeting_id = r.id and p.user_id = ${userId}) as rsvp, '/meetings/' || r.id as href
      from meetings m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and m.starts_at is not null and m.meeting_status <> 'cancelled' and m.starts_at < ${to} and coalesce(m.ends_at, m.starts_at) >= ${from}
       and (${g}::uuid is null or r.owner_group_id = ${g}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${g}::uuid))
       and (not ${f.mine ?? false} or exists (select 1 from meeting_participants p where p.meeting_id = r.id and p.user_id = ${userId}))`;
  const due = await tx<CalEvent[]>`
    select r.id, r.kind::text as kind, r.title, x.d::timestamptz as start, null::timestamptz as end, true as all_day, g.code as group_code, g.color as group_color, null as meeting_type,
           x.status, null as rsvp, case r.kind when 'task' then '/tasks/' when 'deliverable' then '/deliverables/' else '/deliverables/milestones/' end || r.id as href
      from (
        select resource_id, due_date as d, task_status as status from tasks where due_date between ${from}::date and ${to}::date and task_status <> 'completed'
          and (not ${f.mine ?? false} or responsible_id = ${userId} or exists (select 1 from task_assignees a where a.task_id = tasks.resource_id and a.user_id = ${userId}))
        union all select resource_id, due_date, null from deliverables where due_date between ${from}::date and ${to}::date
        union all select resource_id, due_date, case when achieved_at is null then 'open' else 'achieved' end from milestones where due_date between ${from}::date and ${to}::date
      ) x join resources r on r.id = x.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and (${g}::uuid is null or r.owner_group_id = ${g}::uuid)`;
  return [...meetings, ...due].sort((a, b) => +new Date(a.start) - +new Date(b.start));
}

/* ------------------------------------------------------------------ iCalendar (RFC 5545) */

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (m) => '\\' + m);
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const dateOnly = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');
function fold(line: string) {
  const out: string[] = []; let s = line;
  while (Buffer.byteLength(s) > 74) { let n = 74; while (Buffer.byteLength(s.slice(0, n)) > 74) n--; out.push(s.slice(0, n)); s = ' ' + s.slice(n); }
  out.push(s); return out.join('\r\n');
}

export type IcsEvent = { uid: string; title: string; start: Date; end: Date | null; allDay?: boolean; description?: string | null; location?: string | null; url: string; status?: string; updated?: Date };

export function buildIcs(events: IcsEvent[], name = 'SystOHm Connect') {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SystOHm Connect//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  for (const e of events) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}@systohm-connect`, `DTSTAMP:${stamp(e.updated ?? new Date())}`);
    if (e.allDay) { L.push(`DTSTART;VALUE=DATE:${dateOnly(e.start)}`); L.push(`DTEND;VALUE=DATE:${dateOnly(new Date(+(e.end ?? e.start) + 864e5))}`); }
    else { L.push(`DTSTART:${stamp(e.start)}`); L.push(`DTEND:${stamp(e.end ?? new Date(+e.start + 3600e3))}`); }
    L.push(`SUMMARY:${esc(e.title)}`);
    if (e.description) L.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.location) L.push(`LOCATION:${esc(e.location)}`);
    L.push(`URL:${e.url}`);
    if (e.status === 'cancelled') L.push('STATUS:CANCELLED');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(fold).join('\r\n') + '\r\n';
}

export function meetingDescription(type: string, video: string | null, url: string) {
  return [MEETING_TYPES[type] ?? 'Meeting', video ? `Join: ${video}` : null, `Agenda and details: ${url}`].filter(Boolean).join('\n');
}

/** Tiptap JSON for draft minutes, pre-filled from the meeting record. */
export function minutesTemplate(o: { title: string; when: string; attendees: string[]; apologies: string[]; agenda: { title: string; notes: string | null; owner: string | null }[] }) {
  const t = (text: string, marks?: { type: string }[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
  const p = (...c: object[]) => ({ type: 'paragraph', content: c });
  const h = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
  const content: object[] = [
    h(1, `Minutes — ${o.title}`),
    p(t('Date and time: ', [{ type: 'bold' }]), t(o.when)),
    p(t('Present: ', [{ type: 'bold' }]), t(o.attendees.join(', ') || '…')),
    p(t('Apologies: ', [{ type: 'bold' }]), t(o.apologies.join(', ') || '—')),
    h(2, 'Discussion'),
  ];
  o.agenda.forEach((a, i) => {
    content.push(h(3, `${i + 1}. ${a.title}${a.owner ? ` (${a.owner})` : ''}`));
    content.push(a.notes ? p(t(a.notes.slice(0, 2000))) : p(t('…')));
  });
  content.push(h(2, 'Decisions'), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('Record decisions here, then add them to the decision register.'))] }] });
  content.push(h(2, 'Action items'), { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [p(t('Who — what — by when'))] }] });
  return { type: 'doc', content };
}
