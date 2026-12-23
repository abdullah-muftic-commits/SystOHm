import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, Download, ShieldCheck, ShieldAlert, ShieldQuestion, History, Info, MessageSquare } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { getSettings } from '@/lib/settings';
import { isInlineSafe } from '@/lib/files';
import { ResourceToolbar, VisibilityBadge, LinksPanel, DetailsDialog, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed } from '@/components/items';
import { Card, CardHeader, Badge, GroupTag, DefList, Avatar } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { fileIcon } from '@/components/views/repository-view';
import { UploadZone, UploadButton } from '@/components/views/uploader';
import { FileControls, RestoreVersionButton } from './controls';
import { ago, fmtDateTime } from '@/lib/time';
import { formatBytes } from '@/lib/utils';

export default async function FilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'file');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [f] = await tx<{ allowDownload: boolean; currentVersionId: string }[]>`select allow_download, current_version_id from files where resource_id = ${id}`;
    const versions = await tx<{ id: string; versionNumber: number; filename: string; mimeType: string; sizeBytes: string; sha256: string; scanStatus: string; changeNote: string | null; uploadedAt: Date; uploadedBy: string | null; byName: string | null; textLen: number | null }[]>`
      select id, version_number, filename, mime_type, size_bytes::text, sha256, scan_status, change_note, uploaded_at, uploaded_by, app.display_name(uploaded_by) as by_name, length(extracted_text) as text_len
        from file_versions where resource_id = ${id} order by version_number desc`;
    const [preview] = await tx<{ t: string | null }[]>`select left(extracted_text, 4000) as t from file_versions where id = ${f.currentVersionId}`;
    const parents = r.parentId ? await tx<{ id: string; title: string }[]>`
      with recursive up(id, title, parent_id, d) as (select id, title, parent_id, 0 from resources where id = ${r.parentId} union all select x.id, x.title, x.parent_id, up.d + 1 from resources x join up on x.id = up.parent_id)
      select id, title from up order by d desc` : [];
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, f, versions, preview: preview?.t ?? null, parents, ctx };
  });
  if (!d) notFound();
  const { r, f, versions, ctx } = d;
  const cur = versions.find((v) => v.id === f.currentVersionId) ?? versions[0];
  const I = fileIcon('file', cur?.mimeType ?? null);
  const inline = !!cur && isInlineSafe(cur.mimeType) && !cur.mimeType.startsWith('text/') && cur.scanStatus !== 'infected';
  const canDownload = f.allowDownload || r.level >= 3;
  const src = `/api/files/${id}/download?inline=1`;
  return (
    <UploadZone target={{ replaceId: id }} disabled={r.level < 3 || !!r.deletedAt} className="mx-auto w-full">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 flex flex-wrap items-center gap-1 text-xs text-muted" aria-label="Breadcrumb">
        <Link href={r.groupSlug ? `/wg/${r.groupSlug}/repository` : '/repository'} className="hover:text-ink">{r.groupCode ? `${r.groupCode} repository` : 'Repository'}</Link>
        {d.parents.map((p) => <span key={p.id} className="flex items-center gap-1"><ChevronRight className="h-3 w-3" /><Link href={`${r.groupSlug ? `/wg/${r.groupSlug}/repository` : '/repository'}?folder=${p.id}`} className="hover:text-ink">{p.title}</Link></span>)}
      </nav>
      <header className="mb-6 flex flex-col gap-4 animate-rise">
        <div className="flex items-start gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center bg-surface-2 text-ink"><I className="h-7 w-7" /></span>
          <div className="min-w-0">
            <h1 className="break-words font-display text-2xl text-ink sm:text-3xl">{r.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
              <GroupTag code={r.groupCode} color={r.groupColor} />
              <VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
              <Badge tone={r.status === 'approved' ? 'success' : r.status === 'submitted' ? 'info' : 'neutral'}>{({ working: 'Working', submitted: 'Submitted', approved: 'Approved', archived: 'Archived' } as Record<string, string>)[r.status] ?? r.status}</Badge>
              {cur && <span>{formatBytes(Number(cur.sizeBytes))} · v{cur.versionNumber}</span>}
              {cur?.scanStatus === 'clean' && <span className="flex items-center gap-1 text-success"><ShieldCheck className="h-3.5 w-3.5" />Scanned, clean</span>}
              {cur?.scanStatus === 'not_scanned' && <span className="flex items-center gap-1" title="No malware scanner is configured on this server"><ShieldQuestion className="h-3.5 w-3.5" />Not scanned</span>}
              {cur?.scanStatus === 'infected' && <span className="flex items-center gap-1 text-danger"><ShieldAlert className="h-3.5 w-3.5" />Blocked by scanner</span>}
              {!f.allowDownload && <Badge tone="ochre">Download restricted</Badge>}
            </div>
          </div>
        </div>
        <ResourceToolbar id={id} href={`/files/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="file" sharing={ctx.sharing}>
          {canDownload && cur?.scanStatus !== 'infected' && <a href={`/api/files/${id}/download`} className="inline-flex h-8 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-fg shadow-sm hover:bg-primary-hover"><Download className="h-4 w-4" />Download</a>}
          {r.level >= 3 && !r.deletedAt && <UploadButton label="New version" variant="secondary" multiple={false} />}
          {r.level >= 3 && <FileControls id={id} status={r.status} allowDownload={f.allowDownload} level={r.level} />}
        </ResourceToolbar>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-5">
          <Card className="overflow-hidden">
            {inline && cur.mimeType.startsWith('image/') && <div className="paper flex max-h-[70vh] justify-center p-6"><img src={src} alt={r.title} className="max-h-[64vh] rounded-lg object-contain shadow-lg animate-fade-in" /></div>}
            {inline && cur.mimeType === 'application/pdf' && <iframe src={src} title={`Preview of ${r.title}`} className="h-[75vh] w-full bg-surface-2" />}
            {inline && cur.mimeType.startsWith('video/') && <video src={src} controls className="w-full" />}
            {inline && cur.mimeType.startsWith('audio/') && <div className="p-6"><audio src={src} controls className="w-full" /></div>}
            {!inline && d.preview && (
              <div className="p-6"><div className="mb-2 text-xs font-medium text-muted">Text preview</div>
                <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl bg-surface-2/70 p-4 font-sans text-sm leading-relaxed text-ink-2">{d.preview}{d.preview.length >= 4000 ? '\n…' : ''}</pre></div>
            )}
            {!inline && !d.preview && (
              <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                <I className="h-12 w-12 text-muted" />
                <p className="text-sm text-muted">No preview is available for this file type{cur ? ` (${cur.mimeType})` : ''}.</p>
                {canDownload && <a className="text-sm text-primary underline" href={`/api/files/${id}/download`}>Download to open it</a>}
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Version history" icon={<History />} subtitle={r.level >= 3 ? 'Drop a file anywhere on this page to upload a new version.' : undefined} />
            <ol className="divide-y divide-line">
              {versions.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <span className="flex h-7 w-9 items-center justify-center rounded-md bg-surface-2 text-xs font-medium text-ink-2">v{v.versionNumber}</span>
                  <Avatar id={v.uploadedBy ?? undefined} name={v.byName} size={22} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ink">{v.filename}{v.id === f.currentVersionId && <Badge tone="primary" className="ml-2">Current</Badge>}</span>
                    <span className="text-xs text-muted">{v.byName} · {fmtDateTime(v.uploadedAt, u.timezone)} · {formatBytes(Number(v.sizeBytes))}{v.changeNote ? ` · ${v.changeNote}` : ''}</span>
                  </span>
                  {canDownload && v.scanStatus !== 'infected' && <a className="text-xs text-primary hover:underline" href={`/api/files/${id}/download?v=${v.id}`}>Download</a>}
                  {r.level >= 3 && v.id !== f.currentVersionId && <RestoreVersionButton id={id} versionId={v.id} n={v.versionNumber} />}
                </li>
              ))}
            </ol>
          </Card>
          <Card><CardHeader title="Discussion" icon={<MessageSquare />} /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
        </div>
        <aside className="space-y-5">
          <Card>
            <CardHeader title="Details" icon={<Info />} action={r.level >= 3 ? <DetailsDialog id={id} values={r} categories={settings.repository_categories.items} metaFields={settings.metadata_fields.items} /> : undefined} />
            <div className="px-5 pb-5 text-sm">
              {r.description && <p className="mb-3 text-ink-2">{r.description}</p>}
              <DefList items={[
                ['Owner', r.createdByName ?? '—'], ['Added', ago(r.createdAt)], ['Category', r.category ?? '—'],
                ['Tags', r.tags.length ? r.tags.map((t) => `#${t}`).join(' ') : '—'],
                ['Classification', r.dataClassification], ['Licence', r.licence ?? '—'],
                ['DOI', r.doi ? <a key="doi" className="text-primary underline" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">{r.doi}</a> : '—'],
                ...settings.metadata_fields.items.filter((m) => r.metadata[m.key]).map((m) => [m.label, String(r.metadata[m.key])] as [string, string]),
                ['Stable link', <code key="l" className="text-xs">/r/{id.slice(0, 8)}…</code>],
                ['SHA-256', <code key="s" className="break-all text-[11px] text-muted">{cur?.sha256.slice(0, 24)}…</code>],
              ]} />
              {r.citation && <p className="mt-3 rounded-lg bg-surface-2 p-2 text-xs text-ink-2">{r.citation}</p>}
            </div>
          </Card>
          <Card><CardHeader title="Related" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={r.level >= 3} links={ctx.links} /></div></Card>
          <Card><CardHeader title="Activity" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
        </aside>
      </div>
    </UploadZone>
  );
}
