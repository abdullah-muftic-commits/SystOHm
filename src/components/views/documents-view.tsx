import Link from 'next/link';
import { FileText, Plus, Upload } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { DOC_STATUS } from '@/lib/queries';
import { Card, EmptyState, LinkButton, Badge, GroupTag, Avatar } from '@/components/ui';
import { DocStatus } from '@/components/items';
import { ago } from '@/lib/time';
import { cn } from '@/lib/utils';
import { ImportDocument } from './import-document';

type Row = { id: string; title: string; status: string; locked: boolean; updatedAt: Date; updatedByName: string | null; updatedBy: string | null; groupCode: string | null; groupColor: string | null;
  category: string | null; visibility: string; wordCount: number; comments: number; shared: string[] | null; templateKey: string | null; mine: boolean };

/** Document list used on /docs and in every group workspace. Rows are filtered by row-level security. */
export async function DocumentsView({ u, groupId, base, sp }: { u: CurrentUser; groupId?: string; base: string; sp: Record<string, string | undefined> }) {
  const status = sp.status && DOC_STATUS[sp.status] ? sp.status : null;
  const scope = sp.scope ?? 'all';
  const q = (sp.q ?? '').trim();
  const rows = await asUser(u.id, (tx) => tx<Row[]>`
    select r.id, r.title, r.status, r.locked, r.updated_at, app.display_name(r.updated_by) as updated_by_name, r.updated_by, g.code as group_code, g.color as group_color,
           r.category, r.visibility::text, d.word_count, d.template_key, r.created_by = ${u.id} as mine,
           (select count(*)::int from comments c where c.resource_id = r.id and c.resolved_at is null and c.deleted_at is null and c.parent_id is null) as comments,
           (select array_agg(g2.code order by g2.sort_order) from resource_groups rg join groups g2 on g2.id = rg.group_id where rg.resource_id = r.id) as shared
      from resources r join documents d on d.resource_id = r.id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and r.archived_at is null
       and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${groupId ?? null}::uuid))
       and (${status}::text is null or r.status = ${status})
       and (${scope} <> 'mine' or r.created_by = ${u.id} or exists (select 1 from document_contributors c where c.resource_id = r.id and c.user_id = ${u.id}))
       and (${scope} <> 'shared' or exists (select 1 from resource_grants gr where gr.resource_id = r.id and gr.user_id = ${u.id}))
       and (${scope} <> 'review' or r.status = 'under_review')
       and (${q} = '' or r.title ilike ${'%' + q + '%'} or r.search_vector @@ websearch_to_tsquery('simple', ${q}))
     order by r.pinned desc, r.updated_at desc limit 300`);
  const tabs = [['all', 'All'], ['mine', 'Mine'], ['shared', 'Shared with me'], ['review', 'Under review']] as const;
  const qs = (o: Record<string, string | null>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ scope, status, q: q || null, ...o })) if (v && v !== 'all') p.set(k, v); const s = p.toString(); return s ? `${base}?${s}` : base; };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-xl border border-line bg-surface p-1 text-sm">
          {tabs.map(([k, l]) => <Link key={k} href={qs({ scope: k })} className={cn('rounded-lg px-3 py-1 transition', scope === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{l}</Link>)}
        </div>
        <form className="flex-1" action={base}>
          {scope !== 'all' && <input type="hidden" name="scope" value={scope} />}
          <input name="q" defaultValue={q} placeholder="Filter by title or text…" className="h-9 w-full max-w-xs rounded-lg border border-line bg-surface px-3 text-sm outline-none focus:border-primary" />
        </form>
        <div className="flex gap-2">
          <ImportDocument groupId={groupId} />
          <LinkButton href={`/docs/new${groupId ? `?group=${groupId}` : ''}`} variant="primary" size="sm"><Plus className="h-4 w-4" />New document</LinkButton>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        <Link href={qs({ status: null })} className={cn('rounded-sm border px-2.5 py-0.5 transition-colors duration-200 ease-out', !status ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink')}>Any status</Link>
        {Object.entries(DOC_STATUS).map(([k, v]) => <Link key={k} href={qs({ status: k })} className={cn('rounded-sm border px-2.5 py-0.5 transition-colors duration-200 ease-out', status === k ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink')}>{v.label}</Link>)}
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={<FileText />} title={q || status || scope !== 'all' ? 'No documents match these filters' : 'No documents yet'}
          action={<LinkButton href={`/docs/new${groupId ? `?group=${groupId}` : ''}`} variant="primary" size="sm"><Plus className="h-4 w-4" />Start from a template</LinkButton>}>
          Documents are edited together in real time, with comments, suggestions and versions.
        </EmptyState>
      ) : (
        <Card className="divide-y divide-line overflow-hidden stagger">
          {rows.map((d) => (
            <Link key={d.id} href={`/docs/${d.id}`} className="group flex items-center gap-4 px-4 py-3 transition hover:bg-surface-2/70">
              <span className="flex h-10 w-9 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-muted shadow-sm transition group-hover:-rotate-3 group-hover:text-accent"><FileText className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">{d.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <GroupTag code={d.groupCode} color={d.groupColor} />
                  {d.shared?.length ? <span title="Shared with these groups (same document)">↔ {d.shared.join(', ')}</span> : null}
                  {d.visibility === 'private' && <Badge>Private</Badge>}
                  {d.category && <span>{d.category}</span>}
                  <span>{d.wordCount.toLocaleString()} words</span>
                </span>
              </span>
              <span className="hidden shrink-0 items-center gap-3 sm:flex">
                {d.comments > 0 && <Badge tone="ochre">{d.comments} open comment{d.comments === 1 ? '' : 's'}</Badge>}
                <DocStatus status={d.status} locked={d.locked} />
                <span className="flex w-36 items-center justify-end gap-1.5 text-xs text-muted"><Avatar id={d.updatedBy ?? undefined} name={d.updatedByName} size={18} />{ago(d.updatedAt)}</span>
              </span>
            </Link>
          ))}
        </Card>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted"><Upload className="h-3.5 w-3.5" />Word, Markdown and HTML files can be imported as editable documents. Other files (PDF, spreadsheets, data) belong in the repository.</p>
    </div>
  );
}
