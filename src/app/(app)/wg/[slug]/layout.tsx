import { notFound, redirect } from 'next/navigation';
import { requireUser, groupRole, isLeader, canGroup } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { groupBySlug } from '@/lib/queries';
import { WgTabs } from './tabs';
import { AvatarStack, LinkButton } from '@/components/ui';
import { FollowGroupButton } from './follow';
import { Pattern } from '@/components/pattern';
import { patternColors } from '@/lib/pattern';
import { ProgressReportLinks } from '@/components/report-links';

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
  const standing = role ? (role === 'leader' ? 'You lead this group' : role === 'co_leader' ? 'You co-lead this group' : role === 'observer' ? 'You observe this group' : 'You are a member')
    : coord ? `Coordinator access, ${coord.level === 'full' ? 'full' : 'read-only'}${coord.includeInternal ? ', including internal' : ''}` : 'Not a member. You see what is shared with the Action';
  return (
    <div>
      <header className="bleed -mt-6 flex flex-col-reverse lg:-mt-8 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" style={{ background: patternColors(g.color).shade }}>
        <div className="bleed-pad py-6 pr-6 text-white lg:py-9 lg:pr-12">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]"><b className="font-bold">{g.code}</b><span className="opacity-85">{standing}</span>{g.archivedAt && <span className="bg-white px-1.5 text-[13px] font-semibold text-black">Archived</span>}</p>
          <h1 className="mt-2 font-display text-[1.75rem] leading-[1.08] sm:text-[2.5rem]">{g.name}</h1>
          <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px]"><AvatarStack people={leaders} size={28} /><span>{leaders.map((l) => l.name).join(', ') || 'No leaders assigned'}</span><span className="opacity-85">{n} member{n === 1 ? '' : 's'}</span></p>
        </div>
        <div className="relative h-16 overflow-hidden lg:h-auto"><Pattern code={g.code} color={g.color} cols={6} rows={3} align="xMinYMid" className="absolute inset-0 h-full w-full" /></div>
      </header>
      <div className="mb-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line max-lg:pt-3">
        <WgTabs slug={g.slug} hidden={[...hidden]} pages={pages} />
        <div className="flex flex-wrap items-center gap-2 max-lg:order-first lg:py-3">
          <ProgressReportLinks group={g.code} />
          <FollowGroupButton id={g.id} following={data.following} />
          {canCustomise && <LinkButton href={`/wg/${g.slug}/customise`} size="sm">Customise</LinkButton>}
        </div>
      </div>
      {children}
    </div>
  );
}
