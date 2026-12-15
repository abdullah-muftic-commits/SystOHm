import { notFound, redirect } from 'next/navigation';
import { requireUser, groupRole, isLeader, canGroup } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { groupBySlug } from '@/lib/queries';
import { WgTabs } from './tabs';
import { Badge, AvatarStack, LinkButton } from '@/components/ui';
import { FollowGroupButton } from './follow';
import { ProgressReportLinks } from '@/components/report-links';
import { Settings2 } from 'lucide-react';



export default async function WgLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const u = await requireUser();
  if (u.isGuest) redirect('/guest');
  const data = await asUser(u.id, async (tx) => {
    const g = await groupBySlug(tx, slug);
    if (!g) return null;
    const leaders = await tx<{ id: string; name: string; role: string }[]>`
      select m.user_id as id, app.display_name(m.user_id) as name, m.role::text from group_memberships m where m.group_id = ${g.id} and m.role in ('leader','co_leader') order by m.role`;
    const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from group_memberships where group_id = ${g.id}`;
    const pages = await tx<{ id: string; title: string; icon: string | null }[]>`
      select r.id, r.title, p.icon from pages p join resources r on r.id = p.resource_id where r.owner_group_id = ${g.id} and p.show_in_nav and r.deleted_at is null order by p.nav_position, r.created_at`;
    const [{ following }] = await tx<{ following: boolean }[]>`select exists (select 1 from subscriptions where user_id = ${u.id} and group_id = ${g.id}) as following`;
    return { g, leaders, n, pages, following };
  });
  if (!data) notFound();
  const { g, leaders, n, pages } = data;
  const role = groupRole(u, g.id);
  const coord = u.coordinatorAccess.find((c) => c.groupId === g.id);
  const hidden = new Set(((g.settings as { hiddenSections?: string[] }).hiddenSections) ?? []);
  const canCustomise = canGroup(u, g.id, 'group.manage_workspace') || (coord?.level === 'full');
  return (
    <div>
      <section className="relative -mx-4 -mt-6 mb-6 overflow-hidden border-b border-line px-4 pb-0 pt-7 sm:-mx-6 sm:px-6 lg:-mx-10 lg:-mt-8 lg:px-10"
        style={{ background: `color-mix(in oklab, ${g.color} 4%, var(--bg))` }}>
        <div className="relative flex flex-col gap-4 md:flex-row md:items-end md:justify-between animate-rise">
          <div className="min-w-0 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-medium tracking-[0.06em] text-white" style={{ background: `color-mix(in oklab, ${g.color} 70%, black)` }}>{g.code}</span>
              {role && <Badge tone="primary">{role === 'leader' ? 'You lead this group' : role === 'co_leader' ? 'You co-lead this group' : role === 'observer' ? 'Observer' : 'Member'}</Badge>}
              {!role && coord && <Badge tone="ochre">Coordinator access · {coord.level === 'full' ? 'full' : 'read-only'}{coord.includeInternal ? ' incl. internal' : ''}</Badge>}
              {!role && !coord && <Badge>Not a member — you see what is shared with the Action</Badge>}
              {g.archivedAt && <Badge tone="danger">Archived</Badge>}
            </div>
            <h1 className="mt-2 font-display text-2xl font-semibold leading-tight text-ink sm:text-[1.9rem]">{g.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted">
              <span className="flex items-center gap-2"><AvatarStack people={leaders} size={24} />{leaders.map((l) => l.name).join(', ') || 'No leaders assigned'}</span>
              <span>· {n} member{n === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ProgressReportLinks group={g.code} />
            <FollowGroupButton id={g.id} following={data.following} />
            {canCustomise && <LinkButton href={`/wg/${g.slug}/customise`} size="sm"><Settings2 className="h-4 w-4" />Customise</LinkButton>}
          </div>
        </div>
        <WgTabs slug={g.slug} hidden={[...hidden]} pages={pages} />
      </section>
      {children}
    </div>
  );
}
