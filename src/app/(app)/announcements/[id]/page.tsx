import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { listAnnouncements } from '@/lib/queries';
import { Card, CardHeader, Avatar } from '@/components/ui';
import { AnnouncementCard } from '@/components/views/announcements-view';
import { ActionButton } from '@/components/ui-client';
import { archiveAnnouncement } from '../actions';
import { ago } from '@/lib/time';

export default async function AnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'announcement');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [a] = (await listAnnouncements(tx, u.id, { includeArchived: true, includeScheduled: true, limit: 500 })).filter((x) => x.id === id);
    // Acknowledgement lists are visible to people who manage the announcement (RLS on announcement_acks).
    const acks = r.level >= 4 ? await tx<{ userId: string; name: string; ackedAt: Date }[]>`select user_id, app.display_name(user_id) as name, acked_at from announcement_acks where announcement_id = ${id} order by acked_at` : [];
    return { r, a, acks };
  });
  if (!d || !d.a) notFound();
  return (
    <div className="max-w-3xl space-y-5">
      <Link href="/announcements" className="text-xs text-muted hover:text-ink">← All announcements</Link>
      <AnnouncementCard a={d.a} tz={u.timezone} full />
      {d.r.level >= 3 && (
        <div className="flex justify-end">
          <ActionButton action={archiveAnnouncement.bind(null, id, !d.a.archivedAt)}>{d.a.archivedAt ? 'Restore from archive' : 'Archive'}</ActionButton>
        </div>
      )}
      {d.r.level >= 4 && d.a.requiresAck && (
        <Card>
          <CardHeader title={`Acknowledged by ${d.acks.length}`} />
          <ul className="grid grid-cols-1 gap-1 px-4 pb-4 sm:grid-cols-2">
            {d.acks.map((x) => <li key={x.userId} className="flex items-center gap-2 text-sm"><Avatar id={x.userId} name={x.name} size={22} />{x.name}<span className="ml-auto text-xs text-muted">{ago(x.ackedAt)}</span></li>)}
            {d.acks.length === 0 && <li className="text-sm text-muted">No acknowledgements yet.</li>}
          </ul>
        </Card>
      )}
    </div>
  );
}
