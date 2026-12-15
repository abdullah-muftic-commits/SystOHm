import { publicOrigin } from '@/lib/http';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { buildIcs, meetingDescription } from '@/lib/meetings';

/** Download one meeting as an .ics file (for people who prefer to add events manually). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const origin = publicOrigin(req);
  const m = await asUser(u.id, async (tx) => (await tx<{ id: string; title: string; startsAt: Date | null; endsAt: Date | null; allDay: boolean; location: string | null; videoUrl: string | null; meetingType: string; icalUid: string; meetingStatus: string; updatedAt: Date }[]>`
    select r.id, r.title, m.starts_at, m.ends_at, m.all_day, m.location, m.video_url, m.meeting_type, m.ical_uid, m.meeting_status, r.updated_at
      from meetings m join resources r on r.id = m.resource_id where r.id = ${/^[0-9a-f-]{36}$/i.test(id) ? id : null} and r.deleted_at is null`)[0]);
  if (!m || !m.startsAt) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const url = `${origin}/meetings/${m.id}`;
  const ics = buildIcs([{ uid: m.icalUid, title: m.title, start: m.startsAt, end: m.endsAt, allDay: m.allDay, location: m.location ?? m.videoUrl, description: meetingDescription(m.meetingType, m.videoUrl, url), url, status: m.meetingStatus, updated: m.updatedAt }]);
  return new NextResponse(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': `attachment; filename="meeting.ics"`, 'Cache-Control': 'private, no-store' } });
}
