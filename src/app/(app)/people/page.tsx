import Link from 'next/link';
import { Users, Search, Network, Sparkles, MapPin, Building2 } from 'lucide-react';
import { requireMember } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { GROUP_ROLE_LABEL } from '@/lib/labels';
import { PageHeader, Card, Avatar, GroupTag, EmptyState, Tabs, Input, Select, Badge } from '@/components/ui';
import { NetworkGraph, type NetNode, type NetEdge } from '@/components/views/network-graph';
import { IconPeople } from '@/components/icons/nav-icons';

export const metadata = { title: 'People' };

type Person = { id: string; name: string; institution: string | null; country: string | null; discipline: string | null; expertise: string[]; researchInterests: string[]; availableForCollab: boolean;
  groups: { code: string; color: string; role: string }[]; avatarKey: string | null };

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const tab = sp.tab === 'network' ? 'network' : 'directory';
  const q = (sp.q ?? '').trim().slice(0, 100);
  const data = await asUser(u.id, async (tx) => {
    const groups = await tx<{ id: string; code: string; name: string; color: string; slug: string }[]>`select id, code, name, color, slug from groups where archived_at is null order by sort_order`;
    const people = await tx<Person[]>`
      select d.id, trim(coalesce(d.academic_title || ' ', '') || d.full_name) as name, d.institution, d.country, d.discipline, d.expertise, d.research_interests, d.available_for_collab, d.avatar_key,
             coalesce((select json_agg(json_build_object('code', g.code, 'color', g.color, 'role', m.role) order by g.sort_order) from group_memberships m join groups g on g.id = m.group_id where m.user_id = d.id and g.archived_at is null), '[]') as groups
        from member_directory d
       where d.status = 'active' and not d.is_guest
         and (${q} = '' or d.search_vector @@ websearch_to_tsquery('simple', ${q}) or d.full_name ilike ${'%' + q + '%'} or d.institution ilike ${'%' + q + '%'}
              or exists (select 1 from unnest(d.expertise || d.research_interests || d.skills) e where e ilike ${'%' + q + '%'}))
         and (${sp.group ?? null}::uuid is null or exists (select 1 from group_memberships m where m.user_id = d.id and m.group_id = ${sp.group ?? null}::uuid))
         and (${sp.country ?? null}::text is null or d.country = ${sp.country ?? null})
         and (${sp.open === '1'} = false or d.available_for_collab)
       order by d.full_name limit 500`;
    const countries = await tx<{ country: string; n: number }[]>`select country, count(*)::int as n from member_directory where status = 'active' and not is_guest and country is not null group by 1 order by 1`;
    const expertise = await tx<{ tag: string; n: number }[]>`select e as tag, count(*)::int as n from member_directory d, unnest(d.expertise) e where d.status = 'active' and not d.is_guest group by 1 order by 2 desc, 1 limit 18`;
    let net: { nodes: NetNode[]; edges: NetEdge[] } | null = null;
    if (tab === 'network') {
      const members = await tx<{ userId: string; groupId: string; role: string }[]>`select m.user_id, m.group_id, m.role::text from group_memberships m join groups g on g.id = m.group_id join member_directory d on d.id = m.user_id where g.archived_at is null and d.status = 'active' and not d.is_guest`;
      const collab = await tx<{ a: string; b: string; w: number }[]>`
        with pairs as (
          select a.user_id as a, b.user_id as b from document_contributors a join document_contributors b on a.resource_id = b.resource_id and a.user_id < b.user_id
          union all select a.user_id, b.user_id from project_members a join project_members b on a.project_id = b.project_id and a.user_id < b.user_id
          union all select a.user_id, b.user_id from contribution_credits a join contribution_credits b on a.resource_id = b.resource_id and a.user_id < b.user_id
          union all select a.user_id, b.user_id from collab_request_people a join collab_request_people b on a.request_id = b.request_id and a.user_id < b.user_id
        ) select a, b, count(*)::int as w from pairs group by a, b`;
      const reqs = await tx<{ a: string; b: string; w: number }[]>`
        select c.requesting_group_id as a, t.group_id as b, count(*)::int as w from collab_requests c join resources r on r.id = c.resource_id join collab_request_targets t on t.request_id = c.resource_id
         where r.deleted_at is null group by 1, 2`;
      const ids = new Set(people.map((p) => p.id));
      const deg = new Map<string, number>();
      collab.forEach((c) => { deg.set(c.a, (deg.get(c.a) ?? 0) + c.w); deg.set(c.b, (deg.get(c.b) ?? 0) + c.w); });
      const primary = new Map<string, string>();
      for (const m of members) if (!primary.has(m.userId) || m.role === 'leader') primary.set(m.userId, m.groupId);
      net = {
        nodes: [
          ...groups.filter((g) => members.some((m) => m.groupId === g.id)).map((g) => ({ id: g.id, label: g.code, type: 'group' as const, color: g.color, sub: g.name, href: `/wg/${g.slug}`, weight: members.filter((m) => m.groupId === g.id).length })),
          ...people.filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, label: p.name, type: 'person' as const, color: groups.find((g) => g.id === primary.get(p.id))?.color ?? 'var(--muted)', sub: [p.institution, p.country].filter(Boolean).join(' · '), href: `/people/${p.id}`, weight: deg.get(p.id) ?? 0 })),
        ],
        edges: [
          ...members.filter((m) => ids.has(m.userId)).map((m) => ({ a: m.userId, b: m.groupId, kind: 'member' as const, w: 1 })),
          ...collab.filter((c) => ids.has(c.a) && ids.has(c.b)).map((c) => ({ a: c.a, b: c.b, kind: 'collab' as const, w: c.w })),
          ...reqs.map((r) => ({ a: r.a, b: r.b, kind: 'request' as const, w: r.w, label: `${r.w} request${r.w === 1 ? '' : 's'}` })),
        ],
      };
    }
    return { groups, people, countries, expertise, net };
  });
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ q: sp.q, group: sp.group, country: sp.country, open: sp.open, tab: sp.tab, ...o })) if (v) p.set(k, v); const s = p.toString(); return s ? `/people?${s}` : '/people'; };

  return (
    <div className="mx-auto max-w-[96rem]">
      <PageHeader icon={<IconPeople />} eyebrow="The network" title="People"
        subtitle="Find colleagues by name, institution, country or expertise. Profiles show only what each person chose to share." />
      <Tabs active={tab} items={[{ key: 'directory', href: qs({ tab: undefined }), label: <><Users className="h-4 w-4" />Directory</>, count: data.people.length }, { key: 'network', href: qs({ tab: 'network' }), label: <><Network className="h-4 w-4" />Network map</> }]} />

      <form className="mb-5 flex flex-wrap items-end gap-2" role="search">
        {tab === 'network' && <input type="hidden" name="tab" value="network" />}
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input name="q" defaultValue={q} placeholder="Name, institution, expertise…" aria-label="Search people" className="pl-9" />
        </div>
        <Select name="group" defaultValue={sp.group ?? ''} aria-label="Group" className="w-auto max-w-56"><option value="">All groups</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select>
        <Select name="country" defaultValue={sp.country ?? ''} aria-label="Country" className="w-auto max-w-48"><option value="">All countries</option>{data.countries.map((c) => <option key={c.country} value={c.country}>{c.country} ({c.n})</option>)}</Select>
        <label className="flex h-9 items-center gap-2 rounded-lg border border-line px-3 text-sm text-ink-2"><input type="checkbox" name="open" value="1" defaultChecked={sp.open === '1'} className="accent-[var(--primary)]" />Open to collaboration</label>
        <button className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-fg hover:bg-primary-hover">Filter</button>
        {(q || sp.group || sp.country || sp.open) && <Link href={tab === 'network' ? '/people?tab=network' : '/people'} className="px-2 py-2 text-sm text-muted hover:text-ink">Clear</Link>}
      </form>

      {tab === 'network' && data.net ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]">
          <Card className="overflow-hidden p-2"><NetworkGraph nodes={data.net.nodes} edges={data.net.edges} /></Card>
          <aside className="space-y-4 text-sm">
            <Card className="p-4">
              <h2 className="font-medium text-ink">Reading the map</h2>
              <ul className="mt-2 space-y-1.5 text-xs text-ink-2">
                <li>Large circles are groups; small circles are people, coloured by their main group.</li>
                <li>Orange lines connect people who worked on the same documents, projects or requests. Thicker means more often.</li>
                <li>Dashed arcs show collaboration requests between groups.</li>
                <li>Drag to rearrange, scroll to zoom, click to open. Use Tab and Enter with a keyboard.</li>
              </ul>
              <p className="mt-3 text-[11px] text-muted">Only collaborations on items you are allowed to see are drawn. This map is for orientation — it is not a measure of anyone&apos;s performance.</p>
            </Card>
            <Card className="p-4">
              <h2 className="mb-2 font-medium text-ink">Groups</h2>
              <ul className="space-y-1.5">{data.groups.map((g) => {
                const n = data.net!.edges.filter((e) => e.kind === 'member' && e.b === g.id).length;
                return <li key={g.id} className="flex items-center gap-2 text-xs"><GroupTag code={g.code} color={g.color} href={`/wg/${g.slug}`} /><span className="flex-1 truncate text-ink-2">{g.name}</span><span className="tabular-nums text-muted">{n}</span></li>;
              })}</ul>
            </Card>
          </aside>
          <details className="xl:col-span-2"><summary className="cursor-pointer text-xs text-muted">Text alternative: collaboration links</summary>
            <ul className="mt-2 columns-2 gap-6 text-xs text-ink-2">{data.net.edges.filter((e) => e.kind === 'collab').map((e, i) => {
              const a = data.net!.nodes.find((n) => n.id === e.a)?.label, b = data.net!.nodes.find((n) => n.id === e.b)?.label;
              return <li key={i}>{a} ↔ {b} ({e.w})</li>;
            })}</ul>
          </details>
        </div>
      ) : data.people.length === 0 ? (
        <EmptyState icon={<Users />} title="Nobody matches">Try a broader search or clear the filters.</EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_16rem]">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.people.map((p, i) => (
              <li key={p.id} className="animate-rise">
                <Link href={`/people/${p.id}`} className="group block h-full">
                  <Card hover className="flex h-full gap-3 p-4">
                    <Avatar id={p.id} name={p.name} size={44} className="transition" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5"><span className="truncate font-medium text-ink group-hover:text-primary">{p.name}</span>{p.availableForCollab && <span title="Open to collaboration" className="h-2 w-2 shrink-0 rounded-full bg-success" />}</div>
                      {p.institution && <div className="flex items-center gap-1 truncate text-xs text-muted"><Building2 className="h-3 w-3 shrink-0" />{p.institution}</div>}
                      {p.country && <div className="flex items-center gap-1 text-xs text-muted"><MapPin className="h-3 w-3 shrink-0" />{p.country}</div>}
                      <div className="mt-2 flex flex-wrap gap-1">{p.groups.map((g) => <span key={g.code} title={GROUP_ROLE_LABEL[g.role]}><GroupTag code={`${g.code}${g.role === 'leader' ? ' · Lead' : g.role === 'co_leader' ? ' · Co-lead' : ''}`} color={g.color} /></span>)}</div>
                      {p.expertise.length > 0 && <div className="mt-2 line-clamp-1 text-[11px] text-ink-2">{p.expertise.slice(0, 4).join(' · ')}</div>}
                    </div>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
          <aside>
            <Card className="p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink"><Sparkles className="h-4 w-4 text-accent" />Expertise in the network</h2>
              <div className="flex flex-wrap gap-1.5">{data.expertise.map((e) => <Link key={e.tag} href={qs({ q: e.tag })}><Badge className="hover:bg-surface-3">{e.tag} <span className="text-muted">{e.n}</span></Badge></Link>)}</div>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}
