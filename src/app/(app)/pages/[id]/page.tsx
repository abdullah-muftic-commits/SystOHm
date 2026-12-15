import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Pencil, ChevronRight, Eye, FileClock, Archive } from 'lucide-react';
import { requireUser, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { touchView } from '@/lib/resources';
import { loadPage, canCustomise, publishedDraft, currentDraft } from '@/lib/pages';
import { COVERS, PAGE_TEMPLATES } from '@/lib/page-model';
import { PageBlocks } from '@/components/pages/blocks';
import { PageMenu, type TemplateOption } from '@/components/pages/page-client';
import { PageTree } from '@/components/pages/tree';
import { GroupTag, LinkButton, Badge } from '@/components/ui';
import { ago } from '@/lib/time';
import { cn } from '@/lib/utils';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const d = await asUser(u.id, (tx) => loadPage(tx, id));
  return { title: d?.r.title ?? 'Page' };
}

const WIDTH = { narrow: 'max-w-3xl', normal: 'max-w-5xl', wide: 'max-w-[96rem]' };

export default async function PageView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ draft?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const data = await asUser(u.id, async (tx) => {
    const d = await loadPage(tx, id);
    if (!d) return null;
    await touchView(tx, u.id, id);
    const revisions = d.r.level >= 3 ? await tx<{ id: string; title: string | null; savedAt: Date; by: string | null }[]>`
      select id, title, saved_at, app.display_name(saved_by) as by from page_revisions where page_id = ${id} order by saved_at desc limit 50` : [];
    const tpls = await tx<{ key: string; name: string; description: string | null }[]>`select key, name, description from templates where kind = 'page' and archived_at is null order by name`;
    const [grp] = d.r.ownerGroupId ? await tx<{ slug: string }[]>`select slug from groups where id = ${d.r.ownerGroupId}` : [];
    return { ...d, revisions, tpls, slug: grp?.slug ?? null };
  });
  if (!data) notFound();
  const { r, p, crumbs, tree } = data;
  const editor = r.level >= 3;
  const showDraft = editor && sp.draft === '1' && !!p.draftLayout;
  const d = showDraft ? currentDraft(r, p) : publishedDraft(r, p);
  const cover = d.cover ? COVERS[d.cover] : null;
  const custom = canCustomise(u, r.ownerGroupId);
  const templates: TemplateOption[] = [
    ...Object.entries(PAGE_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description, icon: t.icon })),
    ...data.tpls.map((t) => ({ key: `db:${t.key}`, label: t.name, description: t.description ?? 'Saved template', icon: '✨' })),
  ];
  // Pages this one may be moved under: same workspace, not itself or its descendants.
  const desc = new Set<string>([id]);
  for (let changed = true; changed;) { changed = false; for (const n of tree) if (n.parentId && desc.has(n.parentId) && !desc.has(n.id)) { desc.add(n.id); changed = true; } }
  const depth = (nid: string | null, k = 0): number => { const n = tree.find((x) => x.id === nid); return n?.parentId ? depth(n.parentId, k + 1) : k; };
  const moveTargets = tree.filter((n) => !desc.has(n.id)).map((n) => ({ id: n.id, title: n.title, depth: depth(n.id) }));

  return (
    <div>
      {showDraft && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-ochre/40 bg-ochre-soft/80 px-4 py-2.5 text-sm animate-fade-in no-print">
          <Eye className="h-4 w-4 text-ochre" /><span className="text-ink"><b>Preview of unpublished changes.</b> Members still see the published version.</span>
          <span className="ml-auto flex gap-2"><LinkButton href={`/pages/${id}`} variant="ghost" size="sm">See published version</LinkButton><LinkButton href={`/pages/${id}/edit`} size="sm"><Pencil className="h-3.5 w-3.5" />Back to editing</LinkButton></span>
        </div>
      )}
      <div className={cn('relative overflow-hidden rounded-3xl', cover ? 'h-36 sm:h-44' : 'h-4')} style={cover ? { background: cover.css } : undefined}>
        {cover && <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(255,255,255,.35),transparent_60%)]" />}
      </div>
      <div className="flex gap-8">
        {tree.length > 1 && <aside className="sticky top-20 hidden w-56 shrink-0 self-start pt-6 xl:block no-print"><PageTree nodes={tree} current={id} groupSlug={data.slug} /></aside>}
        <article className={cn('mx-auto w-full min-w-0 pb-16', WIDTH[d.width])}>
          <div className={cn('relative', cover ? '-mt-10 px-2 sm:px-6' : 'mt-2')}>
            {d.icon && <div className="mb-2 grid h-[4.5rem] w-[4.5rem] place-items-center rounded-2xl border border-line bg-surface text-4xl shadow-lift animate-pop" aria-hidden>{d.icon}</div>}
            <nav aria-label="Breadcrumb" className="mb-1 flex flex-wrap items-center gap-1 text-xs text-muted">
              {r.groupCode ? <Link href={`/wg/${r.groupSlug}`} className="hover:text-ink"><GroupTag code={r.groupCode} color={r.groupColor} /></Link> : <Link href="/pages" className="hover:text-ink">Pages</Link>}
              {crumbs.map((c) => <span key={c.id} className="flex items-center gap-1"><ChevronRight className="h-3 w-3" /><Link href={`/pages/${c.id}`} className="hover:text-ink">{c.icon ? `${c.icon} ` : ''}{c.title}</Link></span>)}
            </nav>
            <div className="flex flex-wrap items-start gap-3">
              <h1 className="min-w-0 flex-1 font-display text-4xl font-semibold tracking-tight text-ink">{d.title}</h1>
              <div className="flex items-center gap-1 pt-1 no-print">
                {editor && !showDraft && <LinkButton href={`/pages/${id}/edit`} size="sm"><Pencil className="h-3.5 w-3.5" />Edit page</LinkButton>}
                <PageMenu page={{ id, title: r.title, memberEdit: (r.visibility === 'action' ? r.actionLevel : r.memberLevel) === 'edit', visibility: r.visibility }} level={r.level}
                  canCustomise={custom} canTemplates={can(u, 'templates.manage')} inNav={p.showInNav} topLevelGroup={!!r.ownerGroupId && !r.parentId} archived={!!r.archivedAt}
                  revisions={data.revisions.map((x) => ({ ...x, savedAt: x.savedAt.toISOString() }))} moveTargets={moveTargets}
                  newPage={editor ? { groups: [], parent: { id, title: r.title }, templates, canAction: false, customiseGroups: [] } : null} />
              </div>
            </div>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              {p.publishedAt && <span>Published {ago(p.publishedAt)}{p.publishedByName ? ` by ${p.publishedByName}` : ''}</span>}
              {r.archivedAt && <Badge tone="ochre"><Archive className="h-3 w-3" />Archived</Badge>}
              {editor && !!p.draftLayout && !showDraft && <Link href={`/pages/${id}?draft=1`} className="inline-flex items-center gap-1 rounded-full bg-ochre-soft px-2 py-0.5 text-ochre hover:underline"><FileClock className="h-3 w-3" />Unpublished changes{p.draftByName ? ` by ${p.draftByName}` : ''}{p.draftSavedAt ? `, ${ago(p.draftSavedAt)}` : ''}</Link>}
            </p>
          </div>
          <div className="mt-8"><PageBlocks blocks={d.blocks} u={u} pageId={id} groupId={r.ownerGroupId} /></div>
        </article>
      </div>
    </div>
  );
}
