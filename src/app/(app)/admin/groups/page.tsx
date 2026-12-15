import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { EmptyState } from '@/components/ui';
import { GroupList, NewGroupButton, type AdminGroup } from './client';

export default async function AdminGroups() {
  const u = await requireMember();
  if (!can(u, 'groups.manage')) return <EmptyState title="Only group administrators can change groups" />;
  const groups = await sys<AdminGroup[]>`
    select g.id, g.slug, g.code, g.name, g.kind::text, g.color, g.description, g.objectives, g.archived_at::text,
           (select count(*)::int from group_memberships m where m.group_id = g.id) as members,
           coalesce((select array_agg(app.display_name(m.user_id) order by m.role) from group_memberships m where m.group_id = g.id and m.role in ('leader','co_leader')), '{}') as leaders
      from groups g order by g.archived_at nulls first, g.sort_order, g.code`;
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl font-semibold text-ink">Working Groups</h1>
          <p className="mt-1 text-sm text-muted">The four WGs, committees and networks. Names, descriptions and objectives can change as the Action evolves.</p></div>
        <NewGroupButton />
      </div>
      <GroupList groups={groups} />
    </div>
  );
}
