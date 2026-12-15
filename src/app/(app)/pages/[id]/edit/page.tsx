import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadPage, currentDraft } from '@/lib/pages';
import { Notice } from '@/components/ui';
import { PageEditor } from '@/components/pages/editor';

export const metadata = { title: 'Edit page' };

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireMember();
  const data = await asUser(u.id, async (tx) => {
    const d = await loadPage(tx, id);
    if (!d) return null;
    // Options for live-data blocks are limited to what this editor can see; viewers still only see what they may see.
    const groups = await tx<{ id: string; code: string; name: string; color: string }[]>`select id, code, name, color from groups where archived_at is null order by sort_order`;
    const databases = await tx<{ id: string; title: string; views: { id: string; name: string; type: string }[] }[]>`
      select r.id, r.title, coalesce((select jsonb_agg(jsonb_build_object('id', v->>'id', 'name', v->>'name', 'type', v->>'type')) from jsonb_array_elements(db.views) v), '[]') as views
        from databases db join resources r on r.id = db.resource_id where r.deleted_at is null order by r.title limit 200`;
    const projects = await tx<{ id: string; title: string; groupId: string | null }[]>`
      select r.id, r.title, r.owner_group_id as group_id from projects p join resources r on r.id = p.resource_id where r.deleted_at is null and r.archived_at is null order by r.title limit 200`;
    const folders = await tx<{ id: string; title: string; groupId: string | null }[]>`
      select r.id, r.title, r.owner_group_id as group_id from resources r where r.kind = 'folder' and r.deleted_at is null order by r.title limit 300`;
    return { ...d, groups, databases, projects, folders };
  });
  if (!data) notFound();
  const { r, p } = data;
  if (r.level < 3) {
    return <Notice tone="warning" title="You can view this page but not edit it">Ask its owner, a group leader or a workspace editor for edit access. <Link href={`/pages/${id}`} className="underline">Back to the page</Link></Notice>;
  }
  return (
    <PageEditor
      pageId={id} version={p.version} initial={currentDraft(r, p)} hasDraft={!!p.draftLayout}
      draftNote={p.draftLayout && p.draftBy && p.draftBy !== u.id ? `${p.draftByName ?? 'Someone'} started these unpublished changes.` : null}
      context={{ groupId: r.ownerGroupId, groupCode: r.groupCode, visibility: r.visibility }}
      groups={data.groups} databases={data.databases} projects={data.projects} folders={data.folders}
    />
  );
}
