import Link from 'next/link';
import { ImageOff, CalendarDays, Megaphone, FileText, ListChecks, Files, Link2, Lock, Database } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { listTasks, listMeetings, listResources } from '@/lib/queries';
import { renderMarkdown } from '@/lib/markdown';
import { fmtDateTime, ago } from '@/lib/time';
import { GroupTag } from '@/components/ui';
import { ResourceItem } from '@/components/items';
import { TaskBoard } from '@/components/views/tasks-client';
import { DatabaseBlockView } from '@/components/databases/block';
import type { Block, BlockProps } from '@/lib/page-model';
import { cn } from '@/lib/utils';

const TONES: Record<string, string> = {
  info: 'border-info/30 bg-info/8', success: 'border-success/30 bg-success/8', warning: 'border-ochre/40 bg-ochre-soft/60', accent: 'border-accent/30 bg-accent-soft/60',
};

/** Column span on wide screens; everything stacks on small screens. */
export function spanClass(w: number) {
  const map: Record<number, string> = { 1: 'md:col-span-1', 2: 'md:col-span-2', 3: 'md:col-span-3', 4: 'md:col-span-4', 5: 'md:col-span-5', 6: 'md:col-span-6', 7: 'md:col-span-7', 8: 'md:col-span-8', 9: 'md:col-span-9', 10: 'md:col-span-10', 11: 'md:col-span-11', 12: 'md:col-span-12' };
  return cn('col-span-12', map[w] ?? 'md:col-span-12');
}

function Panel({ icon, title, action, children, className }: { icon: React.ReactNode; title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-soft', className)}>
      <header className="flex items-center gap-2 px-4 pb-1 pt-3.5 text-sm font-semibold text-ink"><span className="text-muted [&_svg]:h-4 [&_svg]:w-4">{icon}</span>{title}<span className="ml-auto text-xs font-normal">{action}</span></header>
      <div className="min-h-0 flex-1 px-2 pb-3">{children}</div>
    </section>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-2 py-3 text-sm text-muted">{children}</p>;

export async function PageBlock({ b, u, pageId, groupId, groups }: { b: Block; u: CurrentUser; pageId: string; groupId: string | null; groups: Map<string, { code: string; color: string; slug: string }> }) {
  const style = b.h ? { minHeight: b.h } : undefined;
  const P = b.props as BlockProps[typeof b.type];
  switch (b.type) {
    case 'heading': {
      const p = P as BlockProps['heading'];
      const Tag = (`h${p.level + 1}`) as 'h2' | 'h3' | 'h4';
      return <Tag className={cn('font-display font-semibold text-ink', p.level === 1 ? 'mt-4 text-3xl' : p.level === 2 ? 'mt-3 text-2xl' : 'mt-2 text-lg')} style={style}>{p.text}</Tag>;
    }
    case 'text': {
      const p = P as BlockProps['text'];
      return <div className="prose-sc max-w-none" style={style} dangerouslySetInnerHTML={{ __html: renderMarkdown(p.md) }} />;
    }
    case 'callout': {
      const p = P as BlockProps['callout'];
      return (
        <div className={cn('flex gap-3 rounded-2xl border px-4 py-3.5', TONES[p.tone])} style={style}>
          {p.icon && <span className="text-xl leading-none" aria-hidden>{p.icon}</span>}
          <div className="prose-sc min-w-0 flex-1 text-[15px] [&>p:first-child]:mt-0 [&>p:last-child]:mb-0" dangerouslySetInnerHTML={{ __html: renderMarkdown(p.md) }} />
        </div>
      );
    }
    case 'divider': return <hr className="my-2 border-line" />;
    case 'table': {
      const p = P as BlockProps['table'];
      const [head, ...rest] = p.header ? p.rows : [null, ...p.rows];
      return (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-soft" style={style}>
          <table className="w-full text-sm">
            {head && <thead className="bg-surface-2/70 text-left"><tr>{head.map((c, i) => <th key={i} className="px-3 py-2 font-semibold text-ink">{c}</th>)}</tr></thead>}
            <tbody className="divide-y divide-line">{rest.map((row, i) => <tr key={i}>{(row ?? []).map((c, j) => <td key={j} className="px-3 py-2 align-top text-ink-2">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    case 'links': {
      const p = P as BlockProps['links'];
      return (
        <Panel icon={<Link2 />} title="Links">
          {p.items.length === 0 ? <Empty>No links yet.</Empty> : (
            <ul>{p.items.map((l, i) => {
              const ext = /^https?:/i.test(l.url);
              return <li key={i}><a href={l.url} {...(ext ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink transition hover:bg-surface-2">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Link2 className="h-3.5 w-3.5" /></span>
                <span className="min-w-0 flex-1 truncate">{l.label || l.url}</span>{ext && <span className="truncate text-xs text-muted">{new URL(l.url).hostname}</span>}</a></li>;
            })}</ul>
          )}
        </Panel>
      );
    }
    case 'image': {
      const p = P as BlockProps['image'];
      if (!p.fileId) return <div className="grid place-items-center rounded-2xl border border-dashed border-line bg-surface-2/50 text-sm text-muted" style={{ height: p.height }}><ImageOff className="mb-1 h-5 w-5" />No image chosen</div>;
      // Only shown if the viewer may open the file itself; otherwise nothing about it (not even its name) is revealed.
      const [f] = await asUser(u.id, (tx) => tx<{ mime: string }[]>`
        select v.mime_type as mime from files f join resources r on r.id = f.resource_id and r.deleted_at is null join file_versions v on v.id = f.current_version_id where f.resource_id = ${p.fileId}`);
      if (!f || !f.mime.startsWith('image/')) return <div className="grid place-items-center gap-1 rounded-2xl border border-dashed border-line bg-surface-2/50 text-center text-sm text-muted" style={{ height: p.height }}><Lock className="h-5 w-5" />This image is not available to you.</div>;
      return (
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/files/${p.fileId}/download?inline=1`} alt={p.caption || ''} loading="lazy" className={cn('w-full rounded-2xl border border-line bg-surface-2', p.fit === 'cover' ? 'object-cover' : 'object-contain')} style={{ height: p.height }} />
          {p.caption && <figcaption className="mt-1.5 text-center text-xs text-muted">{p.caption}</figcaption>}
        </figure>
      );
    }
    case 'announcements': {
      const p = P as BlockProps['announcements'];
      const g = p.groupId ? groups.get(p.groupId) : null;
      const rows = await asUser(u.id, (tx) => tx<{ id: string; title: string; publishedAt: Date; code: string | null; color: string | null; important: boolean }[]>`
        select r.id, r.title, a.published_at, g.code, g.color, a.importance <> 'normal' as important from announcements a join resources r on r.id = a.resource_id and r.deleted_at is null
          left join groups g on g.id = r.owner_group_id
         where a.published_at is not null and (a.expires_at is null or a.expires_at > now()) and (${p.groupId}::uuid is null or r.owner_group_id = ${p.groupId}::uuid)
         order by r.pinned desc, a.published_at desc limit ${p.limit}`);
      return (
        <Panel icon={<Megaphone />} title={g ? `${g.code} announcements` : 'Announcements'} action={<Link href={g ? `/wg/${g.slug}/announcements` : '/announcements'} className="text-primary hover:underline">All</Link>}>
          {rows.length === 0 ? <Empty>No announcements yet.</Empty> : (
            <ul>{rows.map((a) => (
              <li key={a.id}><Link href={`/announcements/${a.id}`} className="block rounded-lg px-2 py-2 transition hover:bg-surface-2">
                <div className="flex items-center gap-2 text-xs text-muted">{!g && <GroupTag code={a.code ?? 'Action'} color={a.color} />}{ago(a.publishedAt)}{a.important && <span className="text-accent">· Important</span>}</div>
                <div className="mt-0.5 line-clamp-2 text-sm font-medium text-ink">{a.title}</div></Link></li>
            ))}</ul>
          )}
        </Panel>
      );
    }
    case 'calendar': {
      const p = P as BlockProps['calendar'];
      const g = p.groupId ? groups.get(p.groupId) : null;
      const rows = await asUser(u.id, (tx) => listMeetings(tx, u.id, { from: new Date(), to: new Date(Date.now() + p.days * 86400_000), groupId: p.groupId ?? undefined, limit: p.limit }));
      return (
        <Panel icon={<CalendarDays />} title={g ? `${g.code} calendar` : 'Upcoming'} action={<Link href="/calendar" className="text-primary hover:underline">Calendar</Link>}>
          {rows.length === 0 ? <Empty>Nothing scheduled in the next {p.days} days.</Empty> : (
            <ul>{rows.map((m) => (
              <li key={m.id}><Link href={`/meetings/${m.id}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 transition hover:bg-surface-2">
                <span className="grid w-11 shrink-0 place-items-center rounded-lg border border-line bg-surface-2/60 py-1 text-center leading-none">
                  <span className="text-[10px] uppercase text-muted">{fmtDateTime(m.startsAt, u.timezone, 'MMM')}</span><span className="font-display text-base font-semibold text-ink">{fmtDateTime(m.startsAt, u.timezone, 'd')}</span></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-sm text-ink">{m.title}</span><span className="text-xs text-muted">{m.allDay ? 'All day' : fmtDateTime(m.startsAt, u.timezone, 'EEE HH:mm')}{m.location ? ` · ${m.location}` : ''}</span></span>
                {!g && <GroupTag code={m.groupCode} color={m.groupColor} />}
              </Link></li>
            ))}</ul>
          )}
        </Panel>
      );
    }
    case 'tasks': {
      const p = P as BlockProps['tasks'];
      const s = await getSettings();
      const tasks = await asUser(u.id, (tx) => listTasks(tx, { groupId: p.groupId ?? undefined, projectId: p.projectId ?? undefined, userId: p.mine ? u.id : undefined, includeDone: p.includeDone, limit: 120 }));
      const statuses = s.task_statuses.items.filter((st) => p.includeDone || st.key !== 'completed');
      const g = p.groupId ? groups.get(p.groupId) : null;
      return (
        <Panel icon={<ListChecks />} title={p.mine ? 'My tasks' : g ? `${g.code} tasks` : 'Tasks'} action={<Link href={g ? `/wg/${g.slug}/tasks` : '/tasks'} className="text-primary hover:underline">Open tasks</Link>}>
          {tasks.length === 0 ? <Empty>No open tasks.</Empty> : <div className="px-2"><TaskBoard tasks={tasks} statuses={statuses} /></div>}
        </Panel>
      );
    }
    case 'documents': {
      const p = P as BlockProps['documents'];
      const g = p.groupId ? groups.get(p.groupId) : null;
      const rows = await asUser(u.id, (tx) => listResources(tx, { kinds: ['document', 'file', 'map'], groupId: p.groupId ?? undefined, parentId: p.folderId ?? undefined, limit: p.limit, order: p.order }));
      return (
        <Panel icon={<Files />} title={g ? `${g.code} documents` : 'Documents'} action={<Link href={g ? `/wg/${g.slug}/documents` : '/repository'} className="text-primary hover:underline">Repository</Link>}>
          {rows.length === 0 ? <Empty>No documents yet.</Empty> : <div className="space-y-0.5">{rows.map((r) => <ResourceItem key={r.id} r={r} compact />)}</div>}
        </Panel>
      );
    }
    case 'subpages': {
      const kids = await asUser(u.id, (tx) => tx<{ id: string; title: string; icon: string | null; updatedAt: Date }[]>`
        select r.id, r.title, pg.icon, r.updated_at from pages pg join resources r on r.id = pg.resource_id
         where r.parent_id = ${pageId} and r.deleted_at is null and r.archived_at is null order by pg.nav_position, r.created_at`);
      return (
        <Panel icon={<FileText />} title="Pages in this section">
          {kids.length === 0 ? <Empty>No sub-pages yet.</Empty> : (
            <ul>{kids.map((k) => <li key={k.id}><Link href={`/pages/${k.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink transition hover:bg-surface-2">
              <span className="w-5 text-center">{k.icon ?? '📄'}</span><span className="min-w-0 flex-1 truncate">{k.title}</span><span className="text-xs text-muted">{ago(k.updatedAt)}</span></Link></li>)}</ul>
          )}
        </Panel>
      );
    }
    case 'database': {
      const p = P as BlockProps['database'];
      if (!p.databaseId) return <Panel icon={<Database />} title="Database"><Empty>No database chosen.</Empty></Panel>;
      return <DatabaseBlockView u={u} databaseId={p.databaseId} viewId={p.viewId} limit={p.limit} />;
    }
  }
  return null;
}

export async function PageBlocks({ blocks, u, pageId, groupId }: { blocks: Block[]; u: CurrentUser; pageId: string; groupId: string | null }) {
  const ids = new Set<string>();
  for (const b of blocks) { const g = (b.props as { groupId?: string | null }).groupId; if (g) ids.add(g); }
  const gl = ids.size ? await asUser(u.id, (tx) => tx<{ id: string; code: string; color: string; slug: string }[]>`select id, code, color, slug from groups where id = any(${[...ids]}::uuid[])`) : [];
  const groups = new Map(gl.map((g) => [g.id, g]));
  if (!blocks.length) return <p className="rounded-2xl border border-dashed border-line p-10 text-center text-muted">This page is empty.</p>;
  return (
    <div className="grid grid-cols-12 gap-x-5 gap-y-5">
      {blocks.map((b, i) => (
        <div key={b.id} className={cn(spanClass(b.w), 'min-w-0 animate-rise')} style={{ animationDelay: `${Math.min(i, 12) * 40}ms` }}>
          <PageBlock b={b} u={u} pageId={pageId} groupId={groupId} groups={groups} />
        </div>
      ))}
    </div>
  );
}
