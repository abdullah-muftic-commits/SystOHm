import Link from 'next/link';
import { Megaphone, Clock, Archive, CircleAlert, Check } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { can, canGroup } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listAnnouncements, type AnnouncementRow } from '@/lib/queries';
import { Card, EmptyState, GroupTag, Badge, Avatar } from '@/components/ui';
import { AckButton } from '@/app/(app)/announcements/ack-button';
import { ComposeAnnouncement } from '@/app/(app)/announcements/compose';
import { RichText } from '@/components/chat/rich';
import { fmtDateTime, ago } from '@/lib/time';
import { cn } from '@/lib/utils';

export async function AnnouncementsView({ u, groupId, base, sp }: { u: CurrentUser; groupId?: string; base: string; sp: Record<string, string | undefined> }) {
  const archived = sp.archived === '1';
  const scheduled = sp.scheduled === '1';
  const rows = await asUser(u.id, (tx) => listAnnouncements(tx, u.id, { groupId, includeArchived: archived, includeScheduled: scheduled, limit: 100 }));
  const list = rows.filter((a) => (archived ? !!a.archivedAt : !a.archivedAt) && (scheduled ? !a.publishedAt : !!a.publishedAt));
  const leadGroups = u.groups.filter((g) => canGroup(u, g.groupId, 'group.publish_updates') || (g.slug === 'yri' && can(u, 'yri.coordinate')));
  const canPublish = can(u, 'announcements.publish_action') || leadGroups.length > 0;
  const tab = (k: string, label: string, on: boolean) => <Link href={k ? `${base}?${k}=1` : base} className={cn('rounded-lg px-3 py-1', on ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{label}</Link>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-line bg-surface p-1 text-sm">{tab('', 'Current', !archived && !scheduled)}{canPublish && tab('scheduled', 'Scheduled', scheduled)}{tab('archived', 'Archive', archived)}</div>
        {canPublish && <div className="ml-auto"><ComposeAnnouncement canAction={can(u, 'announcements.publish_action')} groups={(can(u, 'announcements.publish_action') ? u.groups : leadGroups).map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={groupId ?? null} openInitially={sp.new === '1'} /></div>}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Megaphone />} title={archived ? 'No archived announcements' : scheduled ? 'Nothing scheduled' : 'No announcements'}>Announcements from the Action leadership and Working Group leaders appear here.</EmptyState>
      ) : (
        <div className="space-y-3">{list.map((a, i) => <AnnouncementCard key={a.id} a={a} tz={u.timezone} delay={i} />)}</div>
      )}
    </div>
  );
}

export function AnnouncementCard({ a, tz, delay = 0, full }: { a: AnnouncementRow; tz: string; delay?: number; full?: boolean }) {
  const tone = a.importance === 'urgent' ? 'border-danger/40' : a.importance === 'important' ? 'border-ochre/50' : 'border-line';
  return (
    <Card className={cn('relative overflow-hidden p-5 animate-rise', tone)} style={{ animationDelay: `${delay * 40}ms` }}>
      {a.importance !== 'normal' && <span className={cn('absolute inset-y-0 left-0 w-1', a.importance === 'urgent' ? 'bg-danger' : 'bg-ochre')} />}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <GroupTag code={a.groupCode ?? 'Action'} color={a.groupColor ?? 'var(--primary)'} />
        {a.importance === 'urgent' && <Badge tone="danger"><CircleAlert className="h-3 w-3" />Urgent</Badge>}
        {a.importance === 'important' && <Badge tone="ochre">Important</Badge>}
        {!a.publishedAt && <Badge tone="info"><Clock className="h-3 w-3" />Scheduled for {fmtDateTime(a.publishAt, tz)}</Badge>}
        {a.archivedAt && <Badge><Archive className="h-3 w-3" />Archived</Badge>}
        <span className="flex items-center gap-1.5"><Avatar name={a.authorName} size={16} />{a.authorName}</span>
        {a.publishedAt && <span title={fmtDateTime(a.publishedAt, tz)}>· {ago(a.publishedAt)}</span>}
      </div>
      <Link href={`/announcements/${a.id}`} className="mt-2 block font-display text-lg font-semibold text-ink hover:text-primary">{a.title}</Link>
      <div className={cn('mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink-2', !full && 'line-clamp-4')}><RichText text={a.body} /></div>
      {a.requiresAck && (
        <div className="mt-3 flex items-center gap-3">
          {a.acked ? <span className="flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" />You acknowledged this</span> : a.publishedAt && <AckButton id={a.id} />}
          <span className="text-xs text-muted">{a.ackCount} acknowledgement{a.ackCount === 1 ? '' : 's'}</span>
        </div>
      )}
    </Card>
  );
}
