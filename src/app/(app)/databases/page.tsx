import Link from 'next/link';
import { Database, Plus } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { DATABASE_TEMPLATES } from '@/lib/database-model';
import { PageHeader, GroupTag, EmptyState, btn } from '@/components/ui';
import { NewDatabaseDialog } from '@/components/databases/db-client';
import { ago } from '@/lib/time';
import { IconDatabases } from '@/components/icons/nav-icons';

export const metadata = { title: 'Databases' };

export default async function DatabasesIndex({ searchParams }: { searchParams: Promise<{ group?: string; new?: string }> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const { dbs, tpls } = await asUser(u.id, async (tx) => ({
    dbs: await tx<{ id: string; title: string; description: string | null; icon: string | null; groupId: string | null; code: string | null; color: string | null; visibility: string; updatedAt: Date; records: number; fields: number; views: string[] }[]>`
      select r.id, r.title, r.description, d.icon, r.owner_group_id as group_id, g.code, g.color, r.visibility::text, r.updated_at,
             (select count(*)::int from db_records x where x.database_id = r.id) as records, jsonb_array_length(d.fields) as fields,
             array(select distinct v->>'type' from jsonb_array_elements(d.views) v) as views
        from databases d join resources r on r.id = d.resource_id left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and r.archived_at is null
       order by g.sort_order nulls first, r.updated_at desc limit 300`,
    tpls: await tx<{ key: string; name: string; description: string | null }[]>`select key, name, description from templates where kind = 'database' and archived_at is null order by name`,
  }));
  type Row = (typeof dbs)[number];
  const sections = new Map<string, { label: React.ReactNode; items: Row[] }>();
  for (const d of dbs) {
    const k = d.groupId ?? (d.visibility === 'private' ? 'private' : 'action');
    if (!sections.has(k)) sections.set(k, { label: d.groupId ? <GroupTag code={d.code} color={d.color} /> : k === 'private' ? 'Private and shared with me' : 'Action-wide', items: [] });
    sections.get(k)!.items.push(d);
  }
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  const templates = [...Object.entries(DATABASE_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description, icon: t.icon })),
    ...tpls.map((t) => ({ key: `db:${t.key}`, label: t.name, description: t.description ?? 'Saved template', icon: '✨' }))];
  const VIEW_LABEL: Record<string, string> = { table: 'Table', kanban: 'Board', calendar: 'Calendar', gallery: 'Gallery', list: 'List', timeline: 'Timeline' };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon={<IconDatabases />} eyebrow="Databases" title="Databases"
        subtitle="Structured collections with your own fields — literature, stakeholders, events, datasets — shown as tables, boards, calendars, galleries, lists or timelines."
        actions={<NewDatabaseDialog groups={groups} defaultGroup={sp.group ?? null} templates={templates} canAction={can(u, 'platform.configure') || can(u, 'knowledge.manage')} initiallyOpen={sp.new === '1'}
          trigger={<button type="button" className={btn('primary')}><Plus className="h-4 w-4" />New database</button>} />} />
      {dbs.length === 0 ? <EmptyState icon={<Database />} title="No databases yet">Start from a template such as the literature tracker or the stakeholder register.</EmptyState> : (
        <div className="space-y-8">
          {[...sections.entries()].map(([k, s]) => (
            <section key={k}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-ink-2">{s.label}<span className="text-xs font-normal text-muted">{s.items.length} database{s.items.length === 1 ? '' : 's'}</span></h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {s.items.map((d, i) => (
                  <li key={d.id} className="animate-rise">
                    <Link href={`/databases/${d.id}`} className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-4 shadow-soft transition hover:border-line-strong hover:shadow-lift">
                      <div className="flex items-start gap-3">
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-surface-2 text-2xl transition">{d.icon ?? '🗃️'}</span>
                        <div className="min-w-0"><div className="line-clamp-2 font-medium text-ink">{d.title}</div>{d.description && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{d.description}</p>}</div>
                      </div>
                      <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 text-xs text-muted">
                        <span className="font-medium text-ink-2">{d.records.toLocaleString('en-GB')} record{d.records === 1 ? '' : 's'}</span><span>· {d.fields} fields</span>
                        <span>· {d.views.map((v) => VIEW_LABEL[v] ?? v).join(', ')}</span><span className="ml-auto">{ago(d.updatedAt)}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
