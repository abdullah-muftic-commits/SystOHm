import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Network, History } from 'lucide-react';
import { requireUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { getResource, touchView } from '@/lib/resources';
import { loadResourceContext } from '@/lib/resource-view';
import { collabToken, realtimeUrl } from '@/lib/collab';
import { MAP_TYPES, type MapSnapshot } from '@/lib/map-model';
import { ResourceToolbar, VisibilityBadge, LinksPanel, CommentsPanel } from '@/components/resource-client';
import { ActivityFeed } from '@/components/items';
import { Card, CardHeader, GroupTag, Badge } from '@/components/ui';
import { GroupBand } from '@/components/pattern';
import { MapEditor } from '@/components/maps/map-editor';

export const metadata = { title: 'Systems map' };

export default async function MapPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const d = await asUser(u.id, async (tx) => {
    const r = await getResource(tx, id, 'map');
    if (!r) return null;
    await touchView(tx, u.id, id);
    const [m] = await tx<{ mapType: string; snapshot: MapSnapshot; collabEpoch: number }[]>`select map_type, snapshot, collab_epoch from maps where resource_id = ${id}`;
    const versions = await tx<{ id: string; name: string | null; createdAt: Date; byName: string | null }[]>`
      select id, name, created_at, app.display_name(created_by) as by_name from map_versions where resource_id = ${id} order by created_at desc limit 50`;
    const ctx = await loadResourceContext(tx, u.id, r);
    return { r, m, versions, ctx };
  });
  if (!d) notFound();
  const { r, m, ctx } = d;
  const docName = `map:${id}:${m.collabEpoch}`;
  return (
    <div className="mx-auto max-w-[110rem]">
      <GroupBand code={r.groupCode} color={r.groupColor} seed={id} />
      <nav className="mb-2 text-xs text-muted"><Link href="/maps" className="hover:text-ink"><Network className="mr-1 inline h-3 w-3" />Systems maps</Link></nav>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3 animate-rise">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs"><Badge tone="accent">{MAP_TYPES[m.mapType]?.label ?? m.mapType}</Badge><GroupTag code={r.groupCode} color={r.groupColor} /><VisibilityBadge visibility={r.visibility} groups={ctx.sharedCodes} /></div>
          <h1 className="mt-1.5 font-display text-2xl leading-tight text-ink">{r.title}</h1>
          {r.description && <p className="mt-1 max-w-3xl text-sm text-muted">{r.description}</p>}
        </div>
        <ResourceToolbar id={id} href={`/maps/${id}`} title={r.title} level={r.level} canShare={r.canShare} bookmarked={ctx.bookmarked} following={ctx.following}
          pinned={r.pinned} archived={!!r.archivedAt} deleted={!!r.deletedAt} kind="map" sharing={ctx.sharing} />
      </header>
      <MapEditor key={docName} id={id} title={r.title} docName={docName} token={collabToken(u, docName)} wsUrl={realtimeUrl()} canEdit={r.level >= 3 && !u.isGuest} locked={!!r.locked}
        initial={m.snapshot} user={{ id: u.id, name: u.name }} versions={d.versions.map((v) => ({ ...v, createdAt: new Date(v.createdAt).toISOString() }))} />
      <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card><CardHeader title="Discussion" /><div className="px-5 pb-5"><CommentsPanel resourceId={id} comments={ctx.comments} canComment={r.level >= 2} userId={u.id} canResolveAll={r.level >= 3} /></div></Card>
        <div className="space-y-5">
          <Card><CardHeader title="Linked evidence & items" /><div className="px-4 pb-4"><LinksPanel id={id} canEdit={r.level >= 3} links={ctx.links} /></div></Card>
          <Card><CardHeader title="History" icon={<History />} /><div className="px-2 pb-3"><ActivityFeed items={ctx.activity} tz={u.timezone} /></div></Card>
        </div>
      </div>
    </div>
  );
}
