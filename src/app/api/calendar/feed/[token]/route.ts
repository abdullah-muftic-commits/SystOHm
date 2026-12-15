import { publicOrigin } from '@/lib/http';
import { NextResponse } from 'next/server';
import { sys, asUser } from '@/lib/db';
import { sha256, safeEqual } from '@/lib/crypto';
import { buildIcs, meetingDescription } from '@/lib/meetings';

/**
 * Private iCalendar subscription feed: meetings the person takes part in, plus their own task deadlines.
 * Authenticated by a secret link (only its hash is stored). Everything is read as that user,
 * so row-level security still applies, and the feed stops working when the account is suspended.
 */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})(?:\.ics)?$/.exec(token);
  if (!m) return new NextResponse('Not found', { status: 404 });
  const [, userId, key] = m;
  const [p] = await sys<{ hash: string | null; ok: boolean }[]>`
    select up.calendar_feed_hash as hash, (u.status = 'active' and (not u.is_guest or u.guest_expires_at is null or u.guest_expires_at > now())) as ok
      from user_preferences up join users u on u.id = up.user_id where up.user_id = ${userId}`;
  if (!p?.hash || !p.ok || !safeEqual(p.hash, sha256(key))) return new NextResponse('Not found', { status: 404 });
  const origin = publicOrigin(req);
  const events = await asUser(userId, async (tx) => {
    const meetings = await tx<{ id: string; title: string; startsAt: Date; endsAt: Date | null; allDay: boolean; location: string | null; videoUrl: string | null; meetingType: string; icalUid: string; meetingStatus: string; updatedAt: Date }[]>`
      select r.id, r.title, m.starts_at, m.ends_at, m.all_day, m.location, m.video_url, m.meeting_type, m.ical_uid, m.meeting_status, r.updated_at
        from meetings m join resources r on r.id = m.resource_id join meeting_participants p on p.meeting_id = r.id and p.user_id = ${userId}
       where r.deleted_at is null and m.starts_at is not null and m.starts_at > now() - interval '60 days' and p.rsvp <> 'no'`;
    const tasks = await tx<{ id: string; title: string; dueDate: Date; updatedAt: Date }[]>`
      select r.id, r.title, t.due_date, r.updated_at from tasks t join resources r on r.id = t.resource_id
       where r.deleted_at is null and t.due_date is not null and t.task_status <> 'completed' and t.due_date > current_date - 30
         and (t.responsible_id = ${userId} or exists (select 1 from task_assignees a where a.task_id = r.id and a.user_id = ${userId}))`;
    return [
      ...meetings.map((x) => ({ uid: x.icalUid, title: x.title, start: x.startsAt, end: x.endsAt, allDay: x.allDay, location: x.location ?? x.videoUrl, description: meetingDescription(x.meetingType, x.videoUrl, `${origin}/meetings/${x.id}`), url: `${origin}/meetings/${x.id}`, status: x.meetingStatus, updated: x.updatedAt })),
      ...tasks.map((t) => ({ uid: `task-${t.id}`, title: `Due: ${t.title}`, start: new Date(t.dueDate), end: null, allDay: true, url: `${origin}/tasks/${t.id}`, updated: t.updatedAt })),
    ];
  });
  return new NextResponse(buildIcs(events, 'SystOHm Connect'), { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900' } });
}
