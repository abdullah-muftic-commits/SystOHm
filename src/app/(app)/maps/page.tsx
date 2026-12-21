import Link from 'next/link';
import { Network } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { PageHeader, Card, GroupTag, Badge, EmptyState, Select } from '@/components/ui';
import { NewMapButton } from '@/components/maps/new-map';
import { MAP_TEMPLATES, MAP_TYPES, type MapSnapshot } from '@/lib/map-model';
import { mapToSvg } from '@/lib/map-svg';
import { ago } from '@/lib/time';
import { IconMaps } from '@/components/icons/nav-icons';

export const metadata = { title: 'Systems maps' };

const dataUri = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export default async function MapsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const type = MAP_TYPES[sp.type ?? ''] ? sp.type! : null;
  const group = sp.group && /^[0-9a-f-]{36}$/.test(sp.group) ? sp.group : null;
  const maps = await asUser(u.id, (tx) => tx<{ id: string; title: string; description: string | null; mapType: string; snapshot: MapSnapshot; groupCode: string | null; groupColor: string | null;
    updatedAt: Date; byName: string | null; visibility: string }[]>`
    select r.id, r.title, r.description, m.map_type, m.snapshot, g.code as group_code, g.color as group_color, r.updated_at, app.display_name(r.updated_by) as by_name, r.visibility::text
      from maps m join resources r on r.id = m.resource_id left join groups g on g.id = r.owner_group_id
     where r.deleted_at is null and r.archived_at is null and (${type}::text is null or m.map_type = ${type}) and (${group}::uuid is null or r.owner_group_id = ${group}::uuid)
     order by r.updated_at desc limit 200`);
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  const custom = await asUser(u.id, (tx) => tx<{ key: string; name: string; description: string | null; content: MapSnapshot & { mapType?: string } }[]>`
    select key, name, description, content from templates where kind = 'map' and archived_at is null order by name`);
  const templates = [
    ...Object.entries(MAP_TEMPLATES).map(([key, t]) => ({ key, label: t.label, description: t.description, type: t.type, preview: dataUri(mapToSvg(t.build(), { padding: 20 })) })),
    ...custom.filter((t) => Array.isArray(t.content?.nodes) && Array.isArray(t.content?.edges)).map((t) => ({ key: `db:${t.key}`, label: t.name, description: t.description ?? '',
      type: MAP_TYPES[t.content.mapType ?? ''] ? t.content.mapType! : 'system', preview: dataUri(mapToSvg({ nodes: t.content.nodes, edges: t.content.edges }, { padding: 20 })) })),
  ];
  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<IconMaps />} eyebrow="Systems thinking" title="Systems maps"
        subtitle="Causal loop diagrams, stakeholder maps and concept maps, drawn together in real time. Link each element to the evidence behind it."
        actions={<NewMapButton groups={groups} templates={templates} types={Object.entries(MAP_TYPES).map(([key, t]) => ({ key, label: t.label }))} openInitially={sp.new === '1'} defaultGroup={group} />} />
      <form className="mb-5 flex flex-wrap gap-2">
        <Select name="type" defaultValue={type ?? ''} aria-label="Kind of map" className="w-auto"><option value="">All kinds</option>{Object.entries(MAP_TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</Select>
        <Select name="group" defaultValue={group ?? ''} aria-label="Group" className="w-auto"><option value="">All groups</option>{u.groups.map((g) => <option key={g.groupId} value={g.groupId}>{g.code}</option>)}</Select>
        <button className="h-9 rounded-lg border border-line px-3 text-sm text-ink-2 hover:bg-surface-2">Filter</button>
      </form>
      {maps.length === 0 ? (
        <EmptyState icon={<Network />} title="No maps yet">Start with a template — for example the One Health triad or a reinforcing loop — and invite your group to build on it.</EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {maps.map((m, i) => (
            <li key={m.id} className="animate-rise">
              <Link href={`/maps/${m.id}`} className="group block h-full">
                <Card hover className="flex h-full flex-col overflow-hidden">
                  <div className="relative h-44 overflow-hidden border-b border-line bg-surface-2">
                    {/* Thumbnail rendered server-side from the stored snapshot, as an image (no script can run). */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={dataUri(mapToSvg(m.snapshot, { padding: 30 }))} alt="" className="h-full w-full object-contain p-2 transition duration-500" />
                    <span className="absolute left-3 top-3"><Badge>{MAP_TYPES[m.mapType]?.label ?? m.mapType}</Badge></span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start gap-2"><h3 className="flex-1 font-medium leading-snug text-ink group-hover:text-primary">{m.title}</h3><GroupTag code={m.groupCode} color={m.groupColor} /></div>
                    {m.description && <p className="mt-1 line-clamp-2 text-xs text-muted">{m.description}</p>}
                    <p className="mt-auto pt-3 text-[11px] text-muted">{(m.snapshot.nodes ?? []).length} elements · {(m.snapshot.edges ?? []).length} links · edited {ago(m.updatedAt)}{m.byName ? ` by ${m.byName}` : ''}</p>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
