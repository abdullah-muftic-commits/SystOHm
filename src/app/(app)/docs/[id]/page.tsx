import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, History, Users } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { collabToken, realtimeUrl } from '@/lib/collab';
import { mayApprove, caretColor } from '@/lib/docs';
import { jsonToHtml } from '@/lib/editor/convert';
import { getSettings } from '@/lib/settings';
import { ResourceToolbar, VisibilityBadge, LinksPanel, DetailsDialog } from '@/components/resource-client';
import { DocStatus, ActivityFeed } from '@/components/items';
import { Card, CardHeader, AvatarStack, Badge, GroupTag } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { DocEditor } from '@/components/editor/doc-editor';
import { DocActions, DocTitle } from './doc-actions';
import { ago } from '@/lib/time';

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const settings = await getSettings();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'document');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [doc] = await tx<{ contentJson: unknown; collabEpoch: number; wordCount: number; lastEditedAt: Date | null; lastEditedByName: string | null; reviewRequestedAt: Date | null; reviewRequestedByName: string | null; approvedVersionId: string | null; templateKey: string | null }[]>`
      select content_json, collab_epoch, word_count, last_edited_at, app.display_name(last_edited_by) as last_edited_by_name, review_requested_at,
             app.display_name(review_requested_by) as review_requested_by_name, approved_version_id, template_key
        from documents where resource_id = ${id}`;
    const contributors = await tx<{ id: string; name: string }[]>`select user_id as id, app.display_name(user_id) as name from document_contributors where resource_id = ${id} order by last_contributed desc`;
    const [{ versions }] = await tx<{ versions: number }[]>`select count(*)::int as versions from document_versions where resource_id = ${id}`;
    const ctx = await loadResourceContext(tx, u.id, r);
    const approve = await mayApprove(tx, u, id);
    return { r, doc, contributors, versions, ctx, approve };
  });
  if (!d) notFound();
  const { r, doc, ctx } = d;
  const canEdit = r.level >= 3;
  const editableBase = r.level >= 3 || (r.locked && r.level >= 2);
  const docName = `doc:${id}:${doc.collabEpoch}`;
  return (
    <div className="mx-auto max-w-[96rem]">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-3 flex items-center gap-1 text-xs text-muted" aria-label="Breadcrumb">
        {r.groupSlug ? <Link href={`/wg/${r.groupSlug}/documents`} className="hover:text-ink">{r.groupCode} documents</Link> : <Link href="/docs" className="hover:text-ink">Documents</Link>}
        <ChevronRight className="h-3 w-3" /><span className="truncate text-ink-2">{r.title}</span>
      </nav>
      <header className="mb-5 flex flex-col gap-3 animate-rise">
        <div className="min-w-0">
          <DocTitle id={id} title={r.title} canEdit={canEdit} />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
            <GroupTag code={r.groupCode} color={r.groupColor} />
            <DocStatus status={r.status} locked={r.locked} />
            <VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} />
            {r.dataClassification !== 'internal' && <Badge tone={r.dataClassification === 'public' ? 'success' : 'danger'}>{r.dataClassification}</Badge>}
            {doc.reviewRequestedAt && r.status === 'under_review' && <Badge tone="ochre">Review requested by {doc.reviewRequestedByName} {ago(doc.reviewRequestedAt)}</Badge>}
            <span>{doc.wordCount.toLocaleString()} words</span>
            {doc.lastEditedAt && <span>· edited {ago(doc.lastEditedAt)}{doc.lastEditedByName ? ` by ${doc.lastEditedByName}` : ''}</span>}
            {r.level < 3 && <Badge>{r.level === 2 ? 'Can comment' : 'Can view'}</Badge>}
          </div>
        </div>
        <ResourceToolbar id={id} href={`/docs/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="document" sharing={ctx.sharing}>
          <DocActions id={id} status={r.status} locked={r.locked} canEdit={canEdit} canApprove={d.approve} level={r.level} versions={d.versions} />
        </ResourceToolbar>
      </header>
      {r.deletedAt ? <p className="text-sm text-muted">This document is in the trash.</p> : (
        <DocEditor key={docName} id={id} docName={docName} token={collabToken(u, docName)} wsUrl={realtimeUrl()}
          user={{ id: u.id, name: u.name, color: caretColor(u.id) }} canEdit={canEdit && editableBase} canComment={r.level >= 2} canResolveAll={r.level >= 3 || r.level >= 4}
          locked={r.locked} comments={ctx.comments} snapshotHtml={jsonToHtml(doc.contentJson)} />
      )}
      <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="About this document" icon={<Users />} action={canEdit ? <DetailsDialog id={id} values={r} categories={settings.repository_categories.items} metaFields={settings.metadata_fields.items} /> : undefined} />
          <div className="space-y-3 px-5 pb-5 text-sm">
            {r.description && <p className="text-ink-2">{r.description}</p>}
            <div><div className="text-xs text-muted">Contributors</div><div className="mt-1 flex items-center gap-2"><AvatarStack people={d.contributors} max={8} /><span className="text-xs text-muted">{d.contributors.map((c) => c.name).join(', ')}</span></div></div>
            <div className="text-xs text-muted">Created by {r.createdByName} {ago(r.createdAt)}{r.category ? ` · ${r.category}` : ''}{r.tags.length ? ` · ${r.tags.join(', ')}` : ''}</div>
            {r.doi && <div className="text-xs">DOI: <a className="text-primary underline" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">{r.doi}</a></div>}
            <Link href={`/docs/${id}/versions`} className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline"><History className="h-3.5 w-3.5" />{d.versions} versions — compare or restore</Link>
          </div>
        </Card>
        <Card><CardHeader title="Linked items" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={canEdit} links={ctx.links} /></div></Card>
        <Card><CardHeader title="Recent activity" /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
      </div>
    </div>
  );
}
