import Link from 'next/link';
import { Folder, FolderOpen, FileText, File as FileIcon, FileImage, FileSpreadsheet, FileArchive, FileVideo, FileCode2, ChevronRight, Trash, HardDrive, LayoutGrid, List, Search } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser, sys } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { EmptyState, Badge, GroupTag, Progress, LinkButton } from '@/components/ui';
import { cn, formatBytes } from '@/lib/utils';
import { UploadZone, UploadButton } from './uploader';
import { NewFolder } from './repository-client';
import { ArchiveIndex, type IndexRow } from './archive-index';

type Row = { id: string; kind: string; title: string; description: string | null; status: string; category: string | null; tags: string[]; visibility: string; locked: boolean;
  updatedAt: Date; updatedByName: string | null; groupCode: string | null; groupColor: string | null; ownerGroupId: string | null; shared: string[] | null; mime: string | null;
  size: string | null; versions: number | null; scan: string | null; children: number | null; deletedAt: Date | null; level: number; pinned: boolean;
  createdAt: Date; createdByName: string | null; doi: string | null; licence: string | null; citation: string | null };

/** The three One Health domains the Action spans (descriptive labels, not filters). */
const DOMAINS = [{ label: 'Human health', color: '#C85A32' }, { label: 'Animal & wildlife health', color: '#8C6A12' }, { label: 'Ecosystems & environment', color: '#2C6B43' }];

export function fileIcon(kind: string, mime: string | null) {
  if (kind === 'folder') return Folder;
  if (kind === 'document') return FileText;
  if (!mime) return FileIcon;
  if (mime.startsWith('image/')) return FileImage;
  if (mime.startsWith('video/') || mime.startsWith('audio/')) return FileVideo;
  if (/spreadsheet|excel|csv/.test(mime)) return FileSpreadsheet;
  if (/zip|compressed|tar/.test(mime)) return FileArchive;
  if (/json|xml|javascript|x-r|python/.test(mime)) return FileCode2;
  return FileIcon;
}

export async function RepositoryView({ u, groupId, base, sp, summary }: { u: CurrentUser; groupId?: string; base: string; sp: Record<string, string | undefined>; summary?: boolean }) {
  const settings = await getSettings();
  const folderId = sp.folder && /^[0-9a-f-]{36}$/.test(sp.folder) ? sp.folder : null;
  const trash = sp.view === 'trash';
  const grid = sp.layout === 'grid';
  const category = sp.category && settings.repository_categories.items.includes(sp.category) ? sp.category : null;
  const tag = sp.tag?.trim() || null;
  const q = sp.q?.trim() || null;
  const wgList = groupId ? [] : await asUser(u.id, (tx) => tx<{ id: string; code: string; name: string; color: string }[]>`
    select id, code, name, color from groups where kind = 'wg' and archived_at is null order by sort_order`);
  const wg = wgList.find((g) => g.code === sp.wg) ?? null;
  const wgId = wg?.id ?? null;
  const filtering = !!(category || tag || q || wg);
  const data = await asUser(u.id, async (tx) => {
    const folders = await tx<{ id: string; title: string; parentId: string | null; groupCode: string | null; groupColor: string | null }[]>`
      select r.id, r.title, r.parent_id, g.code as group_code, g.color as group_color from resources r left join groups g on g.id = r.owner_group_id
       where r.kind = 'folder' and r.deleted_at is null and r.archived_at is null
         and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${groupId ?? null}::uuid))
       order by lower(r.title)`;
    const crumbs = folderId ? await tx<{ id: string; title: string; depth: number }[]>`
      with recursive up(id, title, parent_id, depth) as (select id, title, parent_id, 0 from resources where id = ${folderId}
        union all select r.id, r.title, r.parent_id, up.depth + 1 from resources r join up on r.id = up.parent_id)
      select id, title, depth from up order by depth desc` : [];
    const [folder] = folderId ? await tx<{ level: number; visibility: string; ownerGroupId: string | null }[]>`select app.resource_level(id) as level, visibility::text, owner_group_id from resources where id = ${folderId} and kind = 'folder'` : [];
    const rows = await tx<Row[]>`
      select r.id, r.kind::text, r.title, r.description, r.status, r.category, r.tags, r.visibility::text, r.locked, r.updated_at, app.display_name(r.updated_by) as updated_by_name,
             g.code as group_code, g.color as group_color, r.owner_group_id, r.deleted_at, r.pinned, app.resource_level(r.id) as level,
             r.created_at, app.display_name(r.created_by) as created_by_name, r.doi, r.licence, r.citation,
             (select array_agg(g2.code order by g2.sort_order) from resource_groups rg join groups g2 on g2.id = rg.group_id where rg.resource_id = r.id) as shared,
             fv.mime_type as mime, fv.size_bytes::text as size, fv.scan_status as scan,
             case when r.kind = 'file' then (select count(*)::int from file_versions v where v.resource_id = r.id) end as versions,
             case when r.kind = 'folder' then (select count(*)::int from resources c where c.parent_id = r.id and c.deleted_at is null) end as children
        from resources r left join groups g on g.id = r.owner_group_id
        left join files f on f.resource_id = r.id left join file_versions fv on fv.id = f.current_version_id
       where r.kind in ('file','folder','document')
         and (case when ${trash} then r.deleted_at is not null else r.deleted_at is null and r.archived_at is null end)
         and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${groupId ?? null}::uuid))
         and (${trash} or ${filtering} or r.parent_id is not distinct from ${folderId}::uuid
              or (${folderId}::uuid is null and r.parent_id is not null and not exists (select 1 from resources p where p.id = r.parent_id and p.deleted_at is null)))
         and (${trash} or ${filtering} or ${folderId}::uuid is not null or r.kind <> 'document' or r.parent_id is not null)
         and (${wgId}::uuid is null or r.owner_group_id = ${wgId}::uuid or exists (select 1 from resource_groups rg where rg.resource_id = r.id and rg.group_id = ${wgId}::uuid))
         and (${category}::text is null or r.category = ${category})
         and (${tag}::text is null or ${tag} = any(r.tags))
         and (${q}::text is null or r.title ilike ${'%' + (q ?? '') + '%'} or r.search_vector @@ websearch_to_tsquery('simple', ${q ?? ''}))
       order by (r.kind = 'folder') desc, r.pinned desc, lower(r.title)
       limit 500`;
    const tags = await tx<{ tag: string; n: number }[]>`
      select t as tag, count(*)::int as n from resources r, unnest(r.tags) t
       where r.kind in ('file','folder','document') and r.deleted_at is null
         and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid)
       group by t order by n desc, t limit 20`;
    const [stats] = summary ? await tx<{ docs: number; files: number; last: Date | null }[]>`
      select count(*) filter (where r.kind = 'document')::int as docs, count(*) filter (where r.kind = 'file')::int as files, max(r.updated_at) as last
        from resources r where r.kind in ('file','document') and r.deleted_at is null and r.archived_at is null
         and (${groupId ?? null}::uuid is null or r.owner_group_id = ${groupId ?? null}::uuid)` : [null];
    return { folders, crumbs, folder, rows, tags, stats };
  });
  const [{ used }] = await sys<{ used: string }[]>`select coalesce(sum(size_bytes), 0)::text as used from file_versions`;
  const quota = settings.storage.quotaGb * 1024 ** 3;
  const canAdd = !trash && (folderId ? (data.folder?.level ?? 0) >= 3 : !groupId || u.groups.some((g) => g.groupId === groupId && g.role !== 'observer') || u.coordinatorAccess.some((c) => c.groupId === groupId && c.level === 'full'));
  const targetGroup = folderId ? data.folder?.ownerGroupId ?? null : groupId ?? null;
  const qs = (o: Record<string, string | null | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ folder: folderId, layout: sp.layout, category, tag, q, wg: wg?.code ?? null, view: trash ? 'trash' : null, ...o })) if (v) p.set(k, v);
    const s = p.toString(); return s ? `${base}?${s}` : base;
  };
  const tree = (parent: string | null, depth: number): React.ReactNode => {
    const kids = data.folders.filter((f) => f.parentId === parent || (parent === null && f.parentId !== null && !data.folders.some((x) => x.id === f.parentId)));
    if (!kids.length || depth > 6) return null;
    return (
      <ul className={cn(depth > 0 && 'ml-3 border-l border-line pl-2')}>
        {kids.map((f) => {
          const open = folderId === f.id || data.crumbs.some((c) => c.id === f.id);
          const I = open ? FolderOpen : Folder;
          return (
            <li key={f.id}>
              <Link href={qs({ folder: f.id, view: null, q: null, tag: null, category: null, wg: null })} className={cn('flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors duration-200', folderId === f.id ? 'bg-surface-2 font-medium text-ink shadow-[inset_3px_0_0_var(--primary)]' : 'text-ink-2 hover:bg-surface-2')}>
                <I className="h-4 w-4 shrink-0" style={{ color: f.groupColor ?? undefined }} /><span className="truncate">{f.title}</span>
              </Link>
              {open && tree(f.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  };
  const index: IndexRow[] = data.rows.map((r) => ({
    id: r.id, kind: r.kind, title: r.title, description: r.description, status: r.status, category: r.category, tags: r.tags ?? [], locked: r.locked, pinned: r.pinned,
    createdAt: new Date(r.createdAt).toISOString(), updatedAt: new Date(r.updatedAt).toISOString(), deletedAt: r.deletedAt ? new Date(r.deletedAt).toISOString() : null,
    createdByName: r.createdByName, updatedByName: r.updatedByName, groupCode: r.groupCode, groupColor: r.groupColor, shared: r.shared, mime: r.mime, size: r.size,
    versions: r.versions, scan: r.scan, children: r.children, doi: r.doi, licence: r.licence, citation: r.citation,
    href: r.kind === 'folder' ? qs({ folder: r.id, q: null, tag: null, category: null, wg: null, view: null }) : r.kind === 'document' ? `/docs/${r.id}` : `/files/${r.id}`,
  }));
  const pill = (active: boolean) => cn('inline-flex h-7 shrink-0 items-center whitespace-nowrap gap-1.5 rounded-sm border px-2.5 text-[12.5px] transition-colors duration-200 ease-out',
    active ? 'border-primary bg-primary text-primary-fg' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-surface-2 hover:text-ink');
  const stats = data.stats;
  return (
    <>
      {summary && stats && (
        <section aria-label="Repository overview" className="mb-6 grid border-b border-line animate-rise lg:grid-cols-[65fr_35fr]">
          <div className="min-w-0 pb-6 lg:pr-10">
            <div className="eyebrow mb-2 flex items-center gap-2"><FolderOpen className="h-3.5 w-3.5 text-primary" />Knowledge base</div>
            <h1 className="font-display text-[2.15rem] leading-[1.1] text-ink">Repository</h1>
            <p className="mt-2 max-w-2xl text-[0.925rem] leading-relaxed text-muted">
              The shared record of the Action: protocols, datasets, working papers and outputs from the Working Groups, each kept with its version history and access rules.
              Drop files anywhere on this page to upload.
            </p>
            <ul aria-label="One Health domains covered by the Action" className="mt-4 flex flex-wrap gap-1.5">
              {DOMAINS.map((d) => (
                <li key={d.label} className="inline-flex items-center gap-1.5 rounded-sm border border-line bg-surface px-2 py-0.5 text-xs text-ink-2">
                  <span aria-hidden className="h-2 w-2" style={{ background: d.color }} />{d.label}
                </li>
              ))}
            </ul>
          </div>
          <dl className="grid grid-cols-2 self-stretch border-t border-line lg:border-l lg:border-t-0">
            {([
              ['Documents', stats.docs.toLocaleString('en-GB')],
              ['Files', stats.files.toLocaleString('en-GB')],
              ['Working groups', String(groupId ? 1 : wgList.length)],
              ['Last updated', stats.last ? new Date(stats.last).toISOString().slice(0, 10) : '—'],
            ] as const).map(([k, v], i) => (
              <div key={k} className={cn('flex flex-col justify-between px-5 py-4', i % 2 === 0 && 'border-r border-line', i < 2 && 'border-b border-line')}>
                <dt className="eyebrow text-[10px]">{k}</dt>
                <dd className={cn('mt-2 whitespace-nowrap font-mono leading-none tabular-nums text-ink', k === 'Last updated' ? 'text-[1.15rem]' : 'text-[1.6rem]')}>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    <UploadZone target={{ groupId: targetGroup, folderId, visibility: data.folder ? undefined : undefined }} disabled={!canAdd} className="grid gap-6 lg:grid-cols-[14.5rem_minmax(0,1fr)]">
      <aside className="order-last space-y-5 lg:order-none">
        <nav aria-label="Folders" className="border border-line bg-surface p-1.5">
          <div className="eyebrow px-2 pb-1.5 pt-1">Folders</div>
          <Link href={qs({ folder: null, view: null, q: null, tag: null, category: null, wg: null })} className={cn('flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors duration-200', !folderId && !trash ? 'bg-surface-2 font-medium text-ink shadow-[inset_3px_0_0_var(--primary)]' : 'text-ink-2 hover:bg-surface-2')}><HardDrive className="h-4 w-4" />All items</Link>
          {tree(null, 0)}
          <Link href={qs({ view: 'trash', folder: null, wg: null })} className={cn('mt-1 flex items-center gap-2 rounded-sm border-t border-line px-2 pb-1.5 pt-2 text-sm transition-colors duration-200', trash ? 'font-medium text-danger' : 'text-muted hover:bg-surface-2')}><Trash className="h-4 w-4" />Trash</Link>
        </nav>
        {data.tags.length > 0 && (
          <div className="border border-line bg-surface p-3">
            <div className="eyebrow">Tags</div>
            <div className="mt-2 flex flex-wrap gap-1">{data.tags.map((t) => <Link key={t.tag} href={qs({ tag: tag === t.tag ? null : t.tag, folder: null })} aria-current={tag === t.tag ? 'true' : undefined}
              className={cn('rounded-sm border px-1.5 py-0.5 font-mono text-[11px] transition-colors duration-200', tag === t.tag ? 'border-accent bg-accent-soft text-accent' : 'border-line text-muted hover:border-line-strong hover:text-ink')}>#{t.tag}<span className="ml-1 opacity-60">{t.n}</span></Link>)}</div>
          </div>
        )}
        <div className="border border-line bg-surface p-3 text-xs text-muted">
          <div className="mb-2 flex justify-between"><span className="eyebrow">Storage</span><span className="font-mono tabular-nums">{formatBytes(Number(used))} / {settings.storage.quotaGb} GB</span></div>
          <Progress label="Storage used" value={(Number(used) / quota) * 100} tone={Number(used) / quota > 0.9 ? 'danger' : 'primary'} />
        </div>
      </aside>

      <section className="min-w-0">
        {/* Sticky command bar: path, search, view and actions; then Working Group and category filters. */}
        <div className="top-14 z-[15] -mx-2 lg:sticky mb-4 border-b border-line bg-bg/95 px-2 pb-3 pt-3 backdrop-blur-sm">
          <div className="flex flex-wrap items-center gap-2">
            <nav className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-1 text-sm sm:basis-auto" aria-label="Folder path">
              <Link href={qs({ folder: null })} className={cn('transition-colors', data.crumbs.length ? 'text-muted hover:text-ink' : 'font-medium text-ink')}>{trash ? 'Trash' : 'Repository'}</Link>
              {data.crumbs.map((c) => <span key={c.id} className="flex items-center gap-1"><ChevronRight className="h-3.5 w-3.5 text-line-strong" /><Link href={qs({ folder: c.id })} className={c.id === folderId ? 'font-medium text-ink' : 'text-muted hover:text-ink'}>{c.title}</Link></span>)}
              {tag && <Badge tone="accent">#{tag}</Badge>}
            </nav>
            <form action={base} className="relative min-w-0 basis-full sm:basis-auto" role="search">
              {folderId && <input type="hidden" name="folder" value={folderId} />}
              {wg && <input type="hidden" name="wg" value={wg.code} />}
              {category && <input type="hidden" name="category" value={category} />}
              <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input key={q ?? ''} name="q" defaultValue={q ?? ''} placeholder="Search titles and full text…" aria-label="Search the repository"
                className="h-8 w-full rounded-sm border sm:w-64 border-line bg-surface pl-8 pr-3 text-sm text-ink outline-none transition-colors duration-200 placeholder:text-muted/80 hover:border-line-strong focus:border-primary focus:ring-1 focus:ring-primary" />
            </form>
            <div className="flex border border-line bg-surface" role="group" aria-label="Layout">
              <Link href={qs({ layout: null })} aria-label="Index view" aria-current={!grid ? 'true' : undefined} className={cn('p-1.5 transition-colors duration-200', !grid ? 'bg-primary text-primary-fg' : 'text-muted hover:text-ink')}><List className="h-4 w-4" /></Link>
              <Link href={qs({ layout: 'grid' })} aria-label="Grid view" aria-current={grid ? 'true' : undefined} className={cn('border-l border-line p-1.5 transition-colors duration-200', grid ? 'bg-primary text-primary-fg' : 'text-muted hover:text-ink')}><LayoutGrid className="h-4 w-4" /></Link>
            </div>
            {canAdd && <>
              <NewFolder groupId={targetGroup} parentId={folderId} />
              <LinkButton href={`/docs/new?${new URLSearchParams({ ...(targetGroup ? { group: targetGroup } : {}), ...(folderId ? { folder: folderId } : {}) })}`} size="sm"><FileText className="h-4 w-4" />Document</LinkButton>
              <UploadButton />
            </>}
          </div>
          {!trash && (
            <div className="mt-3 flex items-center gap-x-3 gap-y-1.5 overflow-x-auto pb-0.5 lg:flex-wrap lg:overflow-visible">
              {wgList.length > 0 && (
                <nav aria-label="Filter by Working Group" className="flex shrink-0 items-center gap-1 lg:shrink lg:flex-wrap">
                  <Link href={qs({ wg: null, folder: null })} aria-current={!wg ? 'true' : undefined} className={pill(!wg)}>All groups</Link>
                  {wgList.map((g) => (
                    <Link key={g.id} href={qs({ wg: wg?.id === g.id ? null : g.code, folder: null })} aria-current={wg?.id === g.id ? 'true' : undefined} title={g.name} className={cn(pill(wg?.id === g.id), 'font-mono text-[11.5px] tracking-[0.04em]')}>
                      <span aria-hidden className="h-1.5 w-1.5" style={{ background: wg?.id === g.id ? 'currentColor' : g.color }} />{g.code}
                    </Link>
                  ))}
                </nav>
              )}
              {wgList.length > 0 && <span aria-hidden className="h-5 w-px shrink-0 bg-line" />}
              <nav aria-label="Filter by category" className="flex shrink-0 items-center gap-1 lg:shrink lg:flex-wrap">
                {settings.repository_categories.items.map((c) => (
                  <Link key={c} href={qs({ category: category === c ? null : c, folder: null })} aria-current={category === c ? 'true' : undefined} className={pill(category === c)}>{c}</Link>
                ))}
              </nav>
            </div>
          )}
        </div>

        {trash && <p className="mb-4 border border-l-[3px] border-line border-l-ochre bg-surface px-4 py-2.5 text-sm text-muted">Items you manage that were moved to the trash. They are permanently deleted after {settings.retention.trashDays} days.</p>}
        {data.rows.length > 0 && (
          <div className="mb-2 flex items-center justify-between font-mono text-[11px] tracking-[0.04em] text-muted">
            <span>{data.rows.length.toLocaleString('en-GB')} RECORD{data.rows.length === 1 ? '' : 'S'}{filtering ? ' · FILTERED' : ''}</span>
            {filtering && <Link href={qs({ q: null, tag: null, category: null, wg: null })} className="underline-offset-2 hover:text-ink hover:underline">Reset all filters</Link>}
          </div>
        )}
        {data.rows.length === 0 ? (
          <EmptyState icon={trash ? <Trash /> : filtering ? <Search /> : <FolderOpen />} title={trash ? 'The trash is empty' : filtering ? 'No records match these filters' : 'This folder is empty'}
            action={filtering ? <LinkButton href={qs({ q: null, tag: null, category: null, wg: null })} variant="outline" size="sm">Reset all filters</LinkButton> : undefined}>
            {filtering ? 'Try a broader search, another Working Group or category.' : !trash && canAdd ? 'Drag files here, or use Upload. Several files can be uploaded at once.' : null}
          </EmptyState>
        ) : grid ? (
          <div className="grid grid-cols-2 border-l border-t border-line sm:grid-cols-3 xl:grid-cols-4">
            {data.rows.map((r) => { const I = fileIcon(r.kind, r.mime); return (
              <Link key={r.id} href={r.kind === 'folder' ? qs({ folder: r.id, q: null, tag: null, category: null, wg: null }) : r.kind === 'document' ? `/docs/${r.id}` : `/files/${r.id}`}
                className="group flex flex-col border-b border-r border-line bg-surface p-3 transition-colors duration-200 hover:bg-surface-2">
                <span className="flex h-28 items-center justify-center overflow-hidden border border-line bg-bg">
                  {r.kind === 'file' && r.mime?.startsWith('image/') && r.scan !== 'infected'
                    ? <img src={`/api/files/${r.id}/download?inline=1`} alt="" className="h-full w-full object-cover" loading="lazy" />
                    : <I className="h-9 w-9 text-muted transition-colors duration-200 group-hover:text-primary" style={r.kind === 'folder' ? { color: r.groupColor ?? undefined } : undefined} />}
                </span>
                <span className="mt-3 line-clamp-2 text-sm font-medium text-ink">{r.title}</span>
                <span className="mt-1.5 flex items-center gap-1.5 font-mono text-[11px] text-muted"><GroupTag code={r.groupCode} color={r.groupColor} />{r.kind === 'folder' ? `${r.children} ITEMS` : r.size ? formatBytes(Number(r.size)) : new Date(r.updatedAt).toISOString().slice(0, 10)}</span>
              </Link>
            ); })}
          </div>
        ) : (
          <ArchiveIndex rows={index} trash={trash} />
        )}
      </section>
    </UploadZone>
    </>
  );
}
