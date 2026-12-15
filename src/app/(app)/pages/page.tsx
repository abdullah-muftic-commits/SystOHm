import Link from 'next/link';
import { LayoutTemplate, Plus } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { canCustomise } from '@/lib/pages';
import { PAGE_TEMPLATES, COVERS } from '@/lib/page-model';
import { PageHeader, GroupTag, EmptyState, btn } from '@/components/ui';
import { NewPageDialog } from '@/components/pages/page-client';
import { ago } from '@/lib/time';

export const metadata = { title: 'Pages' };

export default async function PagesIndex({ searchParams }: { searchParams: Promise<{ group?: string; new?: string }> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const { pages, tpls } = await asUser(u.id, async (tx) => ({
    pages: await tx<{ id: string; title: string; icon: string | null; cover: string | null; parentId: string | null; groupId: string | null; code: string | null; color: string | null;
      visibility: string; updatedAt: Date; children: number; draft: boolean; showInNav: boolean }[]>`
      select r.id, r.title, pg.icon, pg.cover, r.parent_id, r.owner_group_id as group_id, g.code, g.color, r.visibility::text, r.updated_at,
             (select count(*)::int from resources c where c.parent_id = r.id and c.kind = 'page' and c.deleted_at is null) as children,
             pg.draft_layout is not null and app.can_edit(r.id) as draft, pg.show_in_nav
        from pages pg join resources r on r.id = pg.resource_id left join groups g on g.id = r.owner_group_id
       where r.deleted_at is null and r.archived_at is null and r.parent_id is null
       order by g.sort_order nulls first, pg.nav_position, r.created_at limit 300`,
    tpls: await tx<{ key: string; name: string; description: string | null }[]>`select key, name, description from templates where kind = 'page' and archived_at is null order by name`,
  }));
  type Row = (typeof pages)[number];
  const sections = new Map<string, { label: React.ReactNode; items: Row[] }>();
  for (const p of pages) {
    const k = p.groupId ?? (p.visibility === 'private' ? 'private' : 'action');
    if (!sections.has(k)) sections.set(k, { label: p.groupId ? <GroupTag code={p.code} color={p.color} /> : k === 'private' ? 'My private pages' : 'Action-wide', items: [] });
    sections.get(k)!.items.push(p);
  }
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  const templates = [...Object.entries(PAGE_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description, icon: t.icon })),
    ...tpls.map((t) => ({ key: `db:${t.key}`, label: t.name, description: t.description ?? 'Saved template', icon: '✨' }))];
  const customiseGroups = groups.filter((g) => canCustomise(u, g.id)).map((g) => g.id);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader icon={<LayoutTemplate />} eyebrow="Pages" title="Pages"
        subtitle="Workspace pages built from blocks: text, tables, images and live views of meetings, tasks, documents and databases. Each visitor sees only what they are allowed to see."
        actions={<NewPageDialog groups={groups} defaultGroup={sp.group ?? null} templates={templates} canAction={can(u, 'platform.configure') || can(u, 'knowledge.manage')} customiseGroups={customiseGroups} initiallyOpen={sp.new === '1'}
          trigger={<button type="button" className={btn('primary')}><Plus className="h-4 w-4" />New page</button>} />} />
      {pages.length === 0 ? <EmptyState icon={<LayoutTemplate />} title="No pages yet">Create a page for your group — for example an onboarding guide or a project hub.</EmptyState> : (
        <div className="space-y-8">
          {[...sections.entries()].map(([k, s]) => (
            <section key={k}>
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-2">{s.label}<span className="text-xs font-normal text-muted">{s.items.length} page{s.items.length === 1 ? '' : 's'}</span></h2>
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {s.items.map((p, i) => (
                  <li key={p.id} className="animate-rise" style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
                    <Link href={`/pages/${p.id}`} className="group block h-full overflow-hidden rounded-2xl border border-line bg-surface shadow-soft transition hover:border-line-strong hover:shadow-lift">
                      <div className="h-16 transition-[height] duration-300 group-hover:h-20" style={{ background: p.cover ? COVERS[p.cover]?.css : 'var(--surface-2)' }} />
                      <div className="-mt-6 px-4 pb-4">
                        <span className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-surface text-2xl shadow-soft">{p.icon ?? '📄'}</span>
                        <div className="mt-2 line-clamp-2 font-medium text-ink">{p.title}</div>
                        <div className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted">
                          <span>Updated {ago(p.updatedAt)}</span>{p.children > 0 && <span>{p.children} sub-page{p.children === 1 ? '' : 's'}</span>}
                          {p.showInNav && p.groupId && <span className="text-primary">Workspace tab</span>}{p.draft && <span className="text-ochre">Unpublished changes</span>}
                        </div>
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
