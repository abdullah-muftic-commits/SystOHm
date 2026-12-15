import Link from 'next/link';
import { Inbox, AtSign, ListChecks, Waypoints, CalendarDays, Gavel, Megaphone, FileCheck2, MessageSquare, Users, Bell, Settings, MessagesSquare, BadgeCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { PageHeader, Card, EmptyState, Tabs, Avatar, LinkButton } from '@/components/ui';
import { fmtDateTime, ago } from '@/lib/time';
import { truncate } from '@/lib/utils';
import { InboxLive, MarkAllRead, ToggleRead } from './inbox-client';

export const metadata = { title: 'Inbox' };

const TYPE: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string; color: string }> = {
  mention: { icon: AtSign, label: 'Mention', color: 'var(--accent)' },
  dm: { icon: MessagesSquare, label: 'Direct message', color: 'var(--accent)' },
  message: { icon: MessageSquare, label: 'Message', color: 'var(--info)' },
  comment: { icon: MessageSquare, label: 'Comment', color: 'var(--info)' },
  task_assigned: { icon: ListChecks, label: 'Task', color: 'var(--primary)' },
  task_due: { icon: ListChecks, label: 'Task due', color: 'var(--ochre)' },
  review_request: { icon: FileCheck2, label: 'Review', color: 'var(--ochre)' },
  approval: { icon: BadgeCheck, label: 'Approval', color: 'var(--success)' },
  collab_request: { icon: Waypoints, label: 'Request', color: 'var(--accent)' },
  meeting: { icon: CalendarDays, label: 'Meeting', color: 'var(--primary)' },
  decision: { icon: Gavel, label: 'Decision', color: 'var(--primary)' },
  announcement: { icon: Megaphone, label: 'Announcement', color: 'var(--ochre)' },
  membership: { icon: Users, label: 'Membership', color: 'var(--info)' },
  system: { icon: Bell, label: 'System', color: 'var(--muted)' },
};
const FILTERS: Record<string, { label: string; types?: string[] }> = {
  all: { label: 'All' },
  unread: { label: 'Unread' },
  mentions: { label: 'Mentions & messages', types: ['mention', 'dm', 'message', 'comment'] },
  work: { label: 'Tasks & reviews', types: ['task_assigned', 'task_due', 'review_request', 'approval'] },
  coordination: { label: 'Requests, meetings & decisions', types: ['collab_request', 'meeting', 'decision', 'announcement'] },
};

type N = { id: string; type: string; title: string; body: string | null; link: string | null; actorId: string | null; actorName: string | null; count: number; updatedAt: Date; readAt: Date | null; groupCode: string | null; groupColor: string | null };

function bucket(d: Date, tz: string) {
  const day = (x: Date) => fmtDateTime(x, tz, 'yyyy-MM-dd');
  const today = day(new Date());
  const yest = day(new Date(Date.now() - 86400e3));
  const k = day(d);
  if (k === today) return 'Today';
  if (k === yest) return 'Yesterday';
  if (Date.now() - d.getTime() < 7 * 86400e3) return 'Earlier this week';
  return 'Older';
}

export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const filter = FILTERS[sp.f ?? ''] ? sp.f! : 'all';
  const types = FILTERS[filter].types ?? null;
  const data = await asUser(u.id, async (tx) => {
    const rows = await tx<N[]>`
      select n.id, n.type, n.title, n.body, n.link, n.actor_id, app.display_name(n.actor_id) as actor_name, n.count, n.updated_at, n.read_at, g.code as group_code, g.color as group_color
        from notifications n left join resources r on r.id = n.resource_id left join groups g on g.id = r.owner_group_id
       where n.user_id = ${u.id} and (${types}::text[] is null or n.type = any(${types}::text[])) and (${filter !== 'unread'} or n.read_at is null)
       order by n.updated_at desc limit 200`;
    const counts = await tx<{ type: string; n: number }[]>`select type, count(*)::int as n from notifications where user_id = ${u.id} and read_at is null group by type`;
    const [prefs] = await tx<{ digest: string; quietHours: { enabled: boolean; start: string; end: string } }[]>`select digest, quiet_hours from user_preferences where user_id = ${u.id}`;
    return { rows, counts, prefs };
  });
  const unread = (ts?: string[]) => data.counts.filter((c) => !ts || ts.includes(c.type)).reduce((a, c) => a + c.n, 0);
  const groups = new Map<string, N[]>();
  for (const n of data.rows) { const b = bucket(new Date(n.updatedAt), u.timezone); groups.set(b, [...(groups.get(b) ?? []), n]); }

  return (
    <div className="mx-auto max-w-4xl">
      <InboxLive />
      <PageHeader icon={<Inbox />} eyebrow="For you" title="Inbox"
        subtitle="Everything that needs you, in one place. You only receive notifications about items you are allowed to see."
        actions={<><MarkAllRead types={types ?? undefined} disabled={unread(types ?? undefined) === 0} /><LinkButton href="/settings?tab=notifications" variant="ghost" size="sm"><Settings className="h-4 w-4" />Preferences</LinkButton></>} />
      <Tabs active={filter} items={Object.entries(FILTERS).map(([k, f]) => ({ key: k, href: k === 'all' ? '/inbox' : `/inbox?f=${k}`, label: f.label, count: k === 'all' ? undefined : unread(f.types) }))} />
      {data.prefs && (data.prefs.quietHours?.enabled || data.prefs.digest !== 'off') && (
        <p className="-mt-3 mb-5 text-xs text-muted">
          {data.prefs.digest !== 'off' && <>You receive a {data.prefs.digest} email digest. </>}
          {data.prefs.quietHours?.enabled && <>Quiet hours {data.prefs.quietHours.start}–{data.prefs.quietHours.end}: no emails are sent in that window.</>}
        </p>
      )}
      {data.rows.length === 0 ? (
        <EmptyState icon={<Inbox />} title={filter === 'unread' ? 'You are all caught up' : 'Nothing here yet'}>
          {filter === 'unread' ? 'New mentions, assignments and requests will show up here.' : 'When someone mentions you, assigns you a task or asks your group for help, it appears here.'}
          <div className="mt-4"><Link href="/catch-up" className="text-sm font-medium text-primary hover:underline">See what happened while you were away →</Link></div>
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {[...groups.entries()].map(([label, items]) => (
            <section key={label} aria-labelledby={`b-${label}`}>
              <h2 id={`b-${label}`} className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">{label}</h2>
              <Card className="divide-y divide-line overflow-hidden">
                {items.map((n, i) => {
                  const t = TYPE[n.type] ?? TYPE.system;
                  const Icon = t.icon;
                  return (
                    <div key={n.id} className={`group relative flex items-start gap-3 px-4 py-3 transition hover:bg-surface-2 animate-rise ${n.readAt ? '' : 'bg-accent-soft/40'}`} style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}>
                      {!n.readAt && <span className="absolute left-1.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-accent"><span className="sr-only">Unread</span></span>}
                      <div className="relative mt-0.5 shrink-0">
                        {n.actorId ? <Avatar id={n.actorId} name={n.actorName} size={34} /> : <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-surface-3 text-muted"><Icon className="h-4 w-4" /></span>}
                        {n.actorId && <span className="absolute -bottom-1 -right-1 grid h-[18px] w-[18px] place-items-center rounded-full border-2 border-surface text-white" style={{ background: t.color }}><Icon className="h-2.5 w-2.5" /></span>}
                      </div>
                      <Link href={`/inbox/open/${n.id}`} prefetch={false} className="min-w-0 flex-1 after:absolute after:inset-0">
                        <div className={`text-sm leading-snug ${n.readAt ? 'text-ink-2' : 'font-medium text-ink'}`}>
                          {n.title}{n.count > 1 && <span className="ml-1.5 rounded-full bg-surface-3 px-1.5 text-[10px] font-semibold text-muted">×{n.count}</span>}
                        </div>
                        {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{truncate(n.body.replace(/@\[([^\]]+)\]\([0-9a-f-]{36}\)/g, '@$1'), 220)}</p>}
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                          <span style={{ color: `color-mix(in oklab, ${t.color} 45%, var(--text))` }} className="font-medium">{t.label}</span>
                          {n.groupCode && <span className="font-medium" style={{ color: n.groupColor ? `color-mix(in oklab, ${n.groupColor} 45%, var(--text))` : undefined }}>{n.groupCode}</span>}
                          <time dateTime={new Date(n.updatedAt).toISOString()} title={fmtDateTime(n.updatedAt, u.timezone)}>{ago(n.updatedAt)}</time>
                        </div>
                      </Link>
                      <div className="relative z-10"><ToggleRead id={n.id} read={!!n.readAt} /></div>
                    </div>
                  );
                })}
              </Card>
            </section>
          ))}
          {data.rows.length >= 200 && <p className="text-center text-xs text-muted">Showing the 200 most recent notifications.</p>}
        </div>
      )}
    </div>
  );
}
