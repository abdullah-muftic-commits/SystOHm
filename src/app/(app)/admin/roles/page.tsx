import { ShieldAlert } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { EmptyState, Notice } from '@/components/ui';
import { ACTION_PERMISSIONS, GROUP_PERMISSIONS } from '@/lib/permissions';
import { PermissionMatrix, NewRoleButton, RoleCards, CoordinatorMatrix } from './client';

export default async function AdminRoles() {
  const u = await requireMember();
  const full = can(u, 'roles.manage'), coord = can(u, 'roles.assign_coordination');
  if (!full && !coord) return <EmptyState title="You cannot manage roles" />;
  const roles = await sys<{ id: string; key: string; name: string; description: string | null; scope: string; isSystem: boolean; permissions: string[]; holders: number }[]>`
    select r.id, r.key, r.name, r.description, r.scope, r.is_system, r.permissions, (select count(*)::int from user_roles ur join users x on x.id = ur.user_id and x.status = 'active' where ur.role_id = r.id) as holders
      from roles r order by r.is_system desc, r.created_at`;
  const groups = await sys<{ id: string; code: string; color: string }[]>`select id, code, color from groups where archived_at is null and kind <> 'network' order by sort_order`;
  const coordPeople = await sys<{ id: string; name: string; roleName: string; access: { groupId: string; level: 'read' | 'full'; internal: boolean }[] }[]>`
    select u.id, app.display_name(u.id) as name, string_agg(distinct r.name, ', ') as role_name,
           coalesce((select json_agg(json_build_object('groupId', ca.group_id, 'level', ca.level, 'internal', ca.include_internal)) from coordinator_access ca where ca.user_id = u.id), '[]') as access
      from users u join user_roles ur on ur.user_id = u.id join roles r on r.id = ur.role_id
     where 'coordination.access_groups' = any(r.permissions) and u.status = 'active' group by u.id order by 2`;
  const actionRoles = roles.filter((r) => r.scope === 'action');
  const groupRoles = roles.filter((r) => r.scope === 'group');
  const perms = ACTION_PERMISSIONS.map((p) => ({ key: p.key, label: p.label, help: p.help, group: p.group }));
  return (
    <div className="space-y-10">
      <section>
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div><h1 className="font-display text-3xl font-semibold text-ink">Roles &amp; permissions</h1>
            <p className="mt-1 max-w-3xl text-sm text-muted">Tick a box to give everyone holding a role that permission. The database enforces these permissions for every request — hiding a button is never the only protection.</p></div>
          {full && <NewRoleButton />}
        </div>
        <Notice tone="warning" title="Sensitive permissions" className="mb-4">
          <span className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />“Confidential content access” lets holders read private material; each use is recorded in the audit trail. MC membership never grants research access on its own.</span>
        </Notice>
        {!full && <Notice tone="info" className="mb-4">You can see which permissions each role has, but only people with “Manage roles” can change them.</Notice>}
        <PermissionMatrix roles={actionRoles} perms={perms} editable={full} />
      </section>
      {groupRoles.length > 0 && (
        <section>
          <h2 className="mb-1 font-display text-xl font-semibold text-ink">Group roles</h2>
          <p className="mb-4 text-sm text-muted">Granted within one group. Group leaders and co-leaders have all of these in their own groups automatically.</p>
          <PermissionMatrix roles={groupRoles} perms={GROUP_PERMISSIONS.map((p) => ({ key: p.key, label: p.label, help: p.help }))} editable={full} />
        </section>
      )}
      <section>
        <h2 className="mb-1 font-display text-xl font-semibold text-ink">Coordinator access to group workspaces</h2>
        <p className="mb-4 max-w-3xl text-sm text-muted">The Action-wide Coordinator enters only the groups listed here — read-only or full — and internal areas only when ticked. This never allows deleting research records, changing security settings, appointing leaders or approving MC decisions.</p>
        <CoordinatorMatrix groups={groups} people={coordPeople.map((p) => ({ ...p, access: Object.fromEntries(p.access.map((a) => [a.groupId, { level: a.level, internal: a.internal }])) }))} />
      </section>
      <section>
        <h2 className="mb-3 font-display text-xl font-semibold text-ink">All roles</h2>
        <RoleCards roles={roles} editable={full} />
      </section>
    </div>
  );
}
