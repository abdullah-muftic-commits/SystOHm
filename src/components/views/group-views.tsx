import Link from 'next/link';
import { Hash, Lock, Globe, CircleQuestionMark, MessagesSquare, Users, Activity as ActivityIcon, Mail } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listChannels } from '@/lib/messages';
import { groupMembers, listActivity } from '@/lib/queries';
import { Card, EmptyState, Avatar, Badge } from '@/components/ui';
import { ActivityFeed } from '@/components/items';
import { ago } from '@/lib/time';
import { cn } from '@/lib/utils';

/** Group channels with their latest message and open questions. */
export async function DiscussionsView({ u, groupId }: { u: CurrentUser; groupId: string }) {
  const data = await asUser(u.id, async (tx) => {
    const channels = await listChannels(tx, u.id, { groupId });
    const ids = channels.map((c) => c.id);
    const latest = ids.length ? await tx<{ channelId: string; body: string; authorName: string; createdAt: Date; open: number; total: number }[]>`
      select c.id as channel_id, lm.body, app.display_name(lm.author_id) as author_name, lm.created_at,
             (select count(*)::int from messages q where q.channel_id = c.id and q.is_question and q.answered_at is null and q.deleted_at is null and q.thread_root_id is null) as open,
             (select count(*)::int from messages q where q.channel_id = c.id and q.deleted_at is null) as total
        from unnest(${ids}::uuid[]) c(id)
        left join lateral (select body, author_id, created_at from messages m where m.channel_id = c.id and m.deleted_at is null order by created_at desc limit 1) lm on true` : [];
    return { channels, latest: new Map(latest.map((l) => [l.channelId, l])) };
  });
  const visible = data.channels.filter((c) => c.channelType !== 'dm' && c.channelType !== 'group_dm');
  if (!visible.length) return <EmptyState icon={<MessagesSquare />} title="No channels yet" action={<Link href="/messages?new=channel" className="text-sm font-medium text-primary">Create a channel →</Link>}>Channels keep group discussions searchable and out of email.</EmptyState>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {visible.map((c, i) => {
        const l = data.latest.get(c.id);
        const Icon = c.visibility === 'private' || c.visibility === 'project' ? Lock : c.visibility === 'action' ? Globe : Hash;
        return (
          <Link key={c.id} href={`/messages/${c.id}`} className="group block animate-rise" style={{ animationDelay: `${i * 30}ms` }}>
            <Card hover className="h-full p-4">
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-muted" />
                <span className={cn('font-medium text-ink group-hover:text-primary', c.unread > 0 && 'font-semibold')}>{c.title}</span>
                {c.channelType === 'request' && <Badge tone="accent">Request</Badge>}
                {c.unread > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-fg">{c.unread} new</span>}
                {(l?.open ?? 0) > 0 && <Badge tone="ochre"><CircleQuestionMark className="h-3 w-3" />{l!.open} open</Badge>}
                <span className="ml-auto text-xs text-muted">{l?.total ?? 0} messages</span>
              </div>
              {c.topic && <p className="mt-1 line-clamp-1 text-xs text-muted">{c.topic}</p>}
              {l?.body ? <p className="mt-3 line-clamp-2 text-sm text-ink-2"><b className="font-medium text-ink">{l.authorName}:</b> {l.body.replace(/@\[([^\]]+)\]\([0-9a-f-]{36}\)/g, '@$1')}</p>
                : <p className="mt-3 text-sm italic text-muted">No messages yet.</p>}
              {l?.createdAt && <p className="mt-1 text-[11px] text-muted">{ago(l.createdAt)}</p>}
            </Card>
          </Link>
        );
      })}
    </div>
  );
}

const ROLE_LABEL: Record<string, string> = { leader: 'Leader', co_leader: 'Co-leader', member: 'Member', observer: 'Observer' };

export async function MembersView({ u, groupId }: { u: CurrentUser; groupId: string }) {
  const members = await asUser(u.id, (tx) => groupMembers(tx, groupId));
  if (!members.length) return <EmptyState icon={<Users />} title="No members yet" />;
  const roles = ['leader', 'co_leader', 'member', 'observer'];
  return (
    <div className="space-y-6">
      {roles.map((role) => {
        const list = members.filter((m) => m.role === role);
        if (!list.length) return null;
        return (
          <section key={role}>
            <h3 className="mb-2 text-sm font-semibold text-ink">{ROLE_LABEL[role]}{list.length > 1 && role !== 'leader' ? 's' : ''} <span className="font-normal text-muted">{list.length}</span></h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((m, i) => (
                <Link key={m.userId} href={`/people/${m.userId}`} className="animate-rise" style={{ animationDelay: `${i * 25}ms` }}>
                  <Card hover className="flex h-full gap-3 p-4">
                    <Avatar id={m.userId} name={m.name} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-ink">{m.name}</p>
                      <p className="truncate text-xs text-muted">{[m.institution, m.country].filter(Boolean).join(' · ') || '—'}</p>
                      {m.responsibilities && <p className="mt-1.5 line-clamp-2 text-xs text-ink-2">{m.responsibilities}</p>}
                      {m.expertise?.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{m.expertise.slice(0, 4).map((e) => <span key={e} className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-2">{e}</span>)}</div>}
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      <p className="flex items-center gap-1.5 text-xs text-muted"><Mail className="h-3.5 w-3.5" />Contact details follow each person’s privacy settings. Membership changes are made by group leaders under Customise → Members, or by administrators.</p>
    </div>
  );
}

export async function ActivityView({ u, groupId, sp }: { u: CurrentUser; groupId: string; sp: Record<string, string | undefined> }) {
  const verb = sp.verb || undefined;
  const items = await asUser(u.id, (tx) => listActivity(tx, { groupId, limit: 150, verb }));
  const verbs = [['', 'Everything'], ['created', 'Created'], ['edited', 'Edited'], ['uploaded', 'Uploads'], ['commented', 'Comments'], ['completed', 'Completed'], ['approved', 'Approvals'], ['published', 'Published']];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 text-sm">
        {verbs.map(([k, l]) => <Link key={k} href={k ? `?verb=${k}` : '?'} className={cn('rounded-lg px-3 py-1', (verb ?? '') === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:bg-surface-2 hover:text-ink')}>{l}</Link>)}
      </div>
      <Card className="p-2"><ActivityFeed items={items} tz={u.timezone} empty="No activity recorded yet." /></Card>
      <p className="flex items-center gap-1.5 text-xs text-muted"><ActivityIcon className="h-3.5 w-3.5" />Activity shows only items you are allowed to see. The formal audit trail is separate and append-only.</p>
    </div>
  );
}
