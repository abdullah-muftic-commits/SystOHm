import Link from 'next/link';
import { Database, Lock } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadDatabase } from '@/lib/databases';
import { DatabaseView } from './db-view';

/**
 * A database embedded in a page. Loaded with the viewer's own permissions: someone who cannot open the database sees a
 * neutral notice without its title. Records can be edited in place by people with edit rights; view changes are temporary.
 */
export async function DatabaseBlockView({ u, databaseId, viewId, limit }: { u: CurrentUser; databaseId: string; viewId: string | null; limit: number }) {
  const d = await asUser(u.id, async (tx) => {
    const db = await loadDatabase(tx, databaseId, 2000);
    if (!db) return null;
    const groups = await tx<{ id: string; code: string; color: string }[]>`select id, code, color from groups where archived_at is null order by sort_order`;
    return { db, groups };
  });
  if (!d) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong p-5 text-sm text-muted">
        <Lock className="h-4 w-4" />This database is not available to you.
      </div>
    );
  }
  const { db } = d;
  const editable = db.r.level >= 3 && !db.r.archivedAt && !db.r.locked && !u.isGuest;
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface p-4 shadow-soft" aria-label={db.r.title}>
      <h3 className="mb-2 flex items-center gap-2 font-display text-base font-semibold text-ink">
        <span className="text-lg leading-none">{db.icon ?? <Database className="h-4 w-4" />}</span>
        <Link href={`/databases/${databaseId}`} className="truncate hover:underline">{db.r.title}</Link>
      </h3>
      <DatabaseView id={databaseId} title={db.r.title} compact limit={limit}
        initial={{ fields: db.fields, views: db.views, version: db.version, records: db.records, lookups: db.lookups, truncated: db.truncated, relationTargets: db.relationTargets }}
        editable={editable} canSchema={false} me={u.id} meName={u.name} groups={d.groups} initialViewId={viewId} />
    </section>
  );
}
