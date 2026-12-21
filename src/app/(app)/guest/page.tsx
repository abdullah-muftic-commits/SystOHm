import Link from 'next/link';
import { redirect } from 'next/navigation';
import { DoorOpen, Clock, ShieldCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { resourceHref } from '@/lib/utils';
import { PageHeader, Card, CardHeader, EmptyState, Badge, Notice } from '@/components/ui';
import { KindIcon, KindLabel } from '@/components/items';
import { fmtDateTime, fmtDay } from '@/lib/time';
import { IconShared } from '@/components/icons/nav-icons';

export const metadata = { title: 'Shared with you' };

const LEVEL: Record<string, string> = { view: 'Can view', comment: 'Can comment', edit: 'Can edit', manage: 'Can manage' };

/** Landing page for external guests: only items explicitly shared with them (RLS enforces the same). */
export default async function GuestPage() {
  const u = await requireUser();
  if (!u.isGuest) redirect('/');
  const s = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const items = await tx<{ id: string; kind: string; title: string; level: string; expiresAt: Date | null; grantedByName: string | null; updatedAt: Date }[]>`
      select r.id, r.kind::text, r.title, g.level::text, g.expires_at, app.display_name(g.granted_by) as granted_by_name, r.updated_at
        from resource_grants g join resources r on r.id = g.resource_id
       where g.user_id = ${u.id} and r.deleted_at is null and (g.expires_at is null or g.expires_at > now()) order by r.updated_at desc`;
    const meetings = await tx<{ id: string; title: string; startsAt: Date | null }[]>`
      select r.id, r.title, m.starts_at from meeting_participants p join meetings m on m.resource_id = p.meeting_id join resources r on r.id = m.resource_id
       where p.user_id = ${u.id} and r.deleted_at is null and (m.starts_at is null or m.starts_at > now() - interval '1 day') order by m.starts_at nulls last`;
    const [acc] = await tx<{ guestExpiresAt: Date | null }[]>`select guest_expires_at from users where id = ${u.id}`;
    return { items, meetings, expires: acc?.guestExpiresAt ?? null };
  });
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader icon={<IconShared />} eyebrow="Guest access" title={`Welcome, ${u.fullName.split(' ')[0]}`} subtitle={s.pages.guestWelcome} />
      {d.expires && <Notice className="mb-5" title="Temporary access"><Clock className="mr-1 inline h-3.5 w-3.5" />Your guest access ends on <b>{fmtDateTime(d.expires, u.timezone)}</b>. After that you will no longer be able to sign in.</Notice>}
      <div className="space-y-5">
        <Card>
          <CardHeader title="Shared with you" subtitle="Only these items are visible to you. Internal discussions, the member directory and other content are not." />
          {d.items.length === 0 ? <div className="px-5 pb-5"><EmptyState icon={<DoorOpen />} title="Nothing shared yet">When a member shares a document or file with you, it appears here.</EmptyState></div> : (
            <ul className="divide-y divide-line">{d.items.map((r, i) => (
              <li key={r.id} className="animate-rise"><Link href={resourceHref(r.kind, r.id)} className="flex items-center gap-3 px-5 py-3 transition hover:bg-surface-2">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-surface-2"><KindIcon kind={r.kind} className="h-4 w-4 text-muted" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate font-medium text-ink">{r.title}</span><span className="text-xs text-muted"><KindLabel kind={r.kind} /> · shared by {r.grantedByName ?? '—'}{r.expiresAt && ` · until ${fmtDay(r.expiresAt)}`}</span></span>
                <Badge tone={r.level === 'view' ? 'neutral' : 'info'}>{LEVEL[r.level]}</Badge>
              </Link></li>))}
            </ul>
          )}
        </Card>
        {d.meetings.length > 0 && (
          <Card><CardHeader title="Meetings you are invited to" />
            <ul className="px-3 pb-3">{d.meetings.map((m) => <li key={m.id}><Link href={`/meetings/${m.id}`} className="flex justify-between rounded-lg px-2 py-2 text-sm hover:bg-surface-2"><span className="text-ink">{m.title}</span><span className="text-muted">{m.startsAt ? fmtDateTime(m.startsAt, u.timezone) : 'Time to be decided'}</span></Link></li>)}</ul>
          </Card>
        )}
        <p className="flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="h-3.5 w-3.5" />Your access is limited and recorded. Read the <Link href="/privacy" className="text-primary hover:underline">privacy notice</Link>.</p>
      </div>
    </div>
  );
}
