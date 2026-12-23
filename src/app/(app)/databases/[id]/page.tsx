import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Database } from 'lucide-react';
import { requireUser, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { loadDatabase } from '@/lib/databases';
import { schemaHistory } from '@/lib/database-history';
import { ResourceToolbar, VisibilityBadge, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed } from '@/components/items';
import { Card, CardHeader, GroupTag, Notice } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { DatabaseView } from '@/components/databases/db-view';
import { DatabaseMenu } from '@/components/databases/db-client';

export const metadata = { title: 'Database' };

export default async function DatabasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string; record?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const d = await asUser(u.id, async (tx) => {
    const db = await loadDatabase(tx, id);
    if (!db) return null;
    await touchView(tx, u.id, id);
    const [ctx, groups, databases, history] = await Promise.all([
      loadResourceContext(tx, u.id, db.r),
      tx<{ id: string; code: string; color: string }[]>`select id, code, color from groups where archived_at is null order by sort_order`,
      db.r.level >= 4 ? tx<{ id: string; title: string }[]>`select id, title from resources where kind = 'database' and deleted_at is null order by title limit 300` : [],
      db.r.level >= 4 ? schemaHistory(tx, id) : [],
    ]);
    return { db, ctx, groups, databases, history };
  });
  if (!d) notFound();
  const { db, ctx } = d;
  const r = db.r;
  const editable = r.level >= 3 && !r.deletedAt && !r.archivedAt && !r.locked;
  const memberEdit = (r.visibility === 'action' ? r.actionLevel : r.memberLevel) === 'edit';
  return (
    <div className="mx-auto max-w-[110rem]">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-2 text-xs text-muted"><Link href="/databases" className="hover:text-ink"><Database className="mr-1 inline h-3 w-3" />Databases</Link></nav>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 animate-rise">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-surface-2 text-3xl shadow-soft">{db.icon ?? '🗃️'}</span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs"><GroupTag code={r.groupCode} color={r.groupColor} /><VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
              {!editable && r.level < 3 && <span className="text-muted">View only</span>}</div>
            <h1 className="mt-1 font-display text-2xl leading-tight text-ink">{r.title}</h1>
            {r.description && <p className="mt-1 max-w-3xl text-sm text-muted">{r.description}</p>}
          </div>
        </div>
        <ResourceToolbar id={id} href={`/databases/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="database" sharing={ctx.sharing}>
          <DatabaseMenu db={{ id, title: r.title, description: r.description, icon: db.icon, memberEdit, visibility: r.visibility }} level={r.level} canTemplates={can(u, 'templates.manage')} history={d.history} />
        </ResourceToolbar>
      </header>
      {r.archivedAt && <Notice tone="info" className="mb-4">This database is archived and read-only.</Notice>}
      <DatabaseView id={id} title={r.title} initial={{ fields: db.fields, views: db.views, version: db.version, records: db.records, lookups: db.lookups, truncated: db.truncated, relationTargets: db.relationTargets }}
        editable={editable && !u.isGuest} canSchema={editable && r.level >= 4 && !u.isGuest} me={u.id} meName={u.name} groups={d.groups} databases={d.databases}
        initialViewId={sp.view ?? null} initialRecordId={sp.record && db.records.some((x) => x.id === sp.record) ? sp.record : null} />
      <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
        <Card><CardHeader title="Recent activity" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
      </div>
    </div>
  );
}
