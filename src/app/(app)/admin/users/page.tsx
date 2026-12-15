import Link from 'next/link';
import { Users, MailOpen, Search, RotateCw, X, Ban, PlayCircle, UserX } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { Card, Avatar, Badge, GroupTag, EmptyState, Tabs, Input, Select, btn } from '@/components/ui';
import { ActionButton } from '@/components/ui-client';
import { ago } from '@/lib/time';
import { cn } from '@/lib/utils';
import { setUserStatus, revokeInvitation, resendInvitation } from '../actions';
import { InviteDialog, RolesDialog, GuestExpiryDialog } from './client';

const STATUS: Record<string, { label: string; tone: 'success' | 'accent' | 'danger' | 'neutral' | 'ochre' }> = {
  active: { label: 'Active', tone: 'success' }, pending_approval: { label: 'Awaiting approval', tone: 'accent' }, suspended: { label: 'Suspended', tone: 'danger' },
  deactivated: { label: 'Deactivated', tone: 'neutral' }, invited: { label: 'Invited', tone: 'ochre' },
};
const COORD_ROLES = ['coordinator', 'coordinator_readonly'];

export default async function AdminUsers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  const manage = can(u, 'users.manage'), invite = can(u, 'users.invite'), rolesAll = can(u, 'roles.manage'), rolesCoord = can(u, 'roles.assign_coordination');
  if (!manage && !invite) return <EmptyState title="You cannot manage people">Ask a platform administrator.</EmptyState>;
  const tab = sp.tab === 'invitations' ? 'invitations' : 'people';
  const q = (sp.q ?? '').trim().slice(0, 100);
  const status = ['active', 'pending_approval', 'suspended', 'deactivated', 'guest'].includes(sp.status ?? '') ? sp.status! : null;
  const groupId = /^[0-9a-f-]{36}$/.test(sp.group ?? '') ? sp.group! : null;
  const role = sp.role && /^[a-z_]+$/.test(sp.role) ? sp.role : null;

  const groups = await sys<{ id: string; code: string; name: string; color: string }[]>`select id, code, name, color from groups where archived_at is null order by sort_order`;
  const roles = await sys<{ key: string; name: string; description: string | null }[]>`select key, name, description from roles where scope = 'action' order by is_system desc, name`;
  const people = tab === 'people' ? await sys<{ id: string; email: string; fullName: string; institution: string | null; country: string | null; status: string; isGuest: boolean; guestExpiresAt: Date | null;
    lastSeenAt: Date | null; mfaEnabled: boolean; createdAt: Date; roles: string[]; groups: { code: string; color: string; role: string }[] }[]>`
    select u.id, u.email::text, p.full_name, inst.name as institution, p.country, u.status::text, u.is_guest, u.guest_expires_at, u.last_seen_at, u.mfa_enabled, u.created_at,
           coalesce((select array_agg(r.key order by r.key) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and ur.group_id is null), '{}') as roles,
           coalesce((select json_agg(json_build_object('code', g.code, 'color', g.color, 'role', m.role) order by g.sort_order) from group_memberships m join groups g on g.id = m.group_id where m.user_id = u.id and g.archived_at is null), '[]') as groups
      from users u join profiles p on p.user_id = u.id left join institutions inst on inst.id = p.institution_id
     where (${q} = '' or p.full_name ilike ${'%' + q + '%'} or u.email ilike ${'%' + q + '%'} or coalesce(inst.name, '') ilike ${'%' + q + '%'})
       and (${status}::text is null or (${status} = 'guest' and u.is_guest) or u.status::text = ${status})
       and (${groupId}::uuid is null or exists (select 1 from group_memberships m where m.user_id = u.id and m.group_id = ${groupId}::uuid))
       and (${role}::text is null or exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.key = ${role}))
     order by (u.status = 'pending_approval') desc, p.full_name limit 200` : [];
  const invites = tab === 'invitations' ? await sys<{ id: string; email: string; fullName: string | null; status: string; createdAt: Date; expiresAt: Date; by: string | null; code: string | null; color: string | null; groupRole: string; isGuest: boolean }[]>`
    select i.id, i.email::text, i.full_name, case when i.status = 'pending' and i.expires_at < now() then 'expired' else i.status end as status, i.created_at, i.expires_at,
           app.display_name(i.invited_by) as by, g.code, g.color, i.group_role::text, i.is_guest
      from invitations i left join groups g on g.id = i.group_id order by (i.status = 'pending') desc, i.created_at desc limit 200` : [];
  const [counts] = await sys<{ pending: number; invites: number }[]>`select (select count(*)::int from users where status = 'pending_approval') as pending, (select count(*)::int from invitations where status = 'pending' and expires_at > now()) as invites`;
  const assignable = rolesAll ? roles.map((r) => r.key) : rolesCoord ? COORD_ROLES : [];
  const roleName = new Map(roles.map((r) => [r.key, r.name]));

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="font-display text-3xl font-semibold text-ink">People &amp; invitations</h1>
          <p className="mt-1 text-sm text-muted">Membership is by invitation only. e-COST membership is not synchronised automatically — invite people here.</p></div>
        {invite && <InviteDialog groups={groups} roles={roles} canRoles={rolesAll} canLead={can(u, 'groups.manage') || rolesAll} />}
      </div>
      <Tabs active={tab} items={[
        { key: 'people', href: '/admin/users', label: <><Users className="h-4 w-4" />People</>, count: counts.pending || undefined },
        { key: 'invitations', href: '/admin/users?tab=invitations', label: <><MailOpen className="h-4 w-4" />Invitations</>, count: counts.invites || undefined },
      ]} />
      {tab === 'people' ? (
        <>
          <form className="mb-4 flex flex-wrap items-center gap-2" method="get">
            <div className="relative min-w-56 flex-1"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" /><Input name="q" defaultValue={q} placeholder="Name, email or institution" className="pl-9" /></div>
            <Select name="status" defaultValue={status ?? ''} className="w-44"><option value="">Any status</option>{Object.entries(STATUS).filter(([k]) => k !== 'invited').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}<option value="guest">Guests</option></Select>
            <Select name="group" defaultValue={groupId ?? ''} className="w-36"><option value="">Any group</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</Select>
            <Select name="role" defaultValue={role ?? ''} className="w-44"><option value="">Any role</option>{roles.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select>
            <button className={btn('secondary')}>Filter</button>
            {(q || status || groupId || role) && <Link href="/admin/users" className={btn('ghost')}>Clear</Link>}
          </form>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-line bg-surface-2/60 text-left text-xs uppercase tracking-wider text-muted">
                  <tr><th className="px-4 py-2.5 font-medium">Person</th><th className="px-3 py-2.5 font-medium">Groups</th><th className="px-3 py-2.5 font-medium">Platform roles</th><th className="px-3 py-2.5 font-medium">Status</th><th className="px-3 py-2.5" /></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {people.map((p) => (
                    <tr key={p.id} className={cn('transition hover:bg-surface-2/40', p.status === 'pending_approval' && 'bg-accent-soft/30')}>
                      <td className="max-w-[16rem] px-4 py-2.5"><Link href={`/people/${p.id}`} className="flex min-w-0 items-center gap-2.5" title={`${p.email}${p.institution ? ` · ${p.institution}` : ''}`}><Avatar id={p.id} name={p.fullName} size={30} />
                        <span className="min-w-0"><span className="block truncate font-medium text-ink">{p.fullName}</span><span className="block truncate text-xs text-muted">{p.email}</span>{p.institution && <span className="block truncate text-xs text-muted">{p.institution}</span>}</span></Link></td>
                      <td className="min-w-[7.5rem] px-3 py-2.5"><div className="flex flex-wrap gap-1">{p.groups.map((g) => <GroupTag key={g.code} code={g.role === 'leader' || g.role === 'co_leader' ? `${g.code} ★` : g.code} color={g.color} />)}</div></td>
                      <td className="px-3 py-2.5"><div className="flex flex-wrap gap-1">{p.isGuest && <Badge tone="ochre">Guest{p.guestExpiresAt ? ` until ${new Date(p.guestExpiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</Badge>}
                        {p.roles.filter((r) => r !== 'member').map((r) => <Badge key={r} tone={r === 'super_admin' ? 'danger' : 'info'}>{roleName.get(r) ?? r}</Badge>)}</div></td>
                      <td className="px-3 py-2.5"><Badge tone={STATUS[p.status]?.tone}>{STATUS[p.status]?.label ?? p.status}</Badge>{p.mfaEnabled && <span className="ml-1 text-[10px] text-success" title="Two-step verification on">2FA</span>}
                        <span className="mt-0.5 block whitespace-nowrap text-[11px] text-muted">seen {p.lastSeenAt ? ago(p.lastSeenAt) : 'never'}</span></td>
                      <td className="px-3 py-2.5"><div className="flex items-center justify-end gap-0.5">
                        {p.status === 'pending_approval' && manage && <ActionButton action={setUserStatus.bind(null, p.id, 'active')} variant="primary" size="xs">Approve</ActionButton>}
                        {assignable.length > 0 && !p.isGuest && <RolesDialog userId={p.id} name={p.fullName} roles={roles} current={p.roles} assignable={assignable} />}
                        {p.isGuest && manage && <GuestExpiryDialog userId={p.id} name={p.fullName} current={p.guestExpiresAt ? new Date(p.guestExpiresAt).toISOString() : null} />}
                        {manage && p.id !== u.id && p.status === 'active' && <ActionButton action={setUserStatus.bind(null, p.id, 'suspended')} variant="ghost" size="xs" title="Suspend (signs them out)" confirm={`Suspend ${p.fullName}? They will be signed out immediately.`}><Ban className="h-3.5 w-3.5" /></ActionButton>}
                        {manage && p.id !== u.id && (p.status === 'suspended' || p.status === 'deactivated') && <ActionButton action={setUserStatus.bind(null, p.id, 'active')} variant="ghost" size="xs" title="Reactivate"><PlayCircle className="h-3.5 w-3.5" /></ActionButton>}
                        {manage && p.id !== u.id && p.status !== 'deactivated' && <ActionButton action={setUserStatus.bind(null, p.id, 'deactivated')} variant="ghost" size="xs" title="Deactivate" confirm={`Deactivate ${p.fullName}? Their content stays; personal data is anonymised after the retention period.`}><UserX className="h-3.5 w-3.5" /></ActionButton>}
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {people.length === 0 && <p className="p-6 text-center text-sm text-muted">Nobody matches these filters.</p>}
          </Card>
          <p className="mt-2 text-xs text-muted">★ marks group leaders and co-leaders. Leadership is changed in each group&apos;s <em>Customise → Members</em> page.</p>
        </>
      ) : (
        <Card className="overflow-hidden">
          {invites.length === 0 ? <p className="p-6 text-center text-sm text-muted">No invitations yet.</p> : (
            <ul className="divide-y divide-line">{invites.map((i) => (
              <li key={i.id} className={cn('flex flex-wrap items-center gap-3 px-5 py-3', i.status !== 'pending' && 'opacity-60')}>
                <MailOpen className="h-4 w-4 text-muted" />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-ink">{i.fullName ?? i.email}</div>
                  <div className="truncate text-xs text-muted">{i.fullName ? `${i.email} · ` : ''}by {i.by ?? 'system'} · {ago(i.createdAt)}{i.status === 'pending' ? ` · expires ${ago(i.expiresAt)}` : ''}</div></div>
                {i.isGuest ? <Badge tone="ochre">Guest</Badge> : i.code && <GroupTag code={`${i.code} · ${i.groupRole.replace('_', '-')}`} color={i.color} />}
                <Badge tone={i.status === 'pending' ? 'accent' : i.status === 'accepted' ? 'success' : 'neutral'}>{i.status}</Badge>
                {i.status === 'pending' && invite && <>
                  <ActionButton action={resendInvitation.bind(null, i.id)} variant="ghost" size="xs" title="Send again with a new link"><RotateCw className="h-3.5 w-3.5" /></ActionButton>
                  <ActionButton action={revokeInvitation.bind(null, i.id)} variant="ghost" size="xs" title="Revoke" confirm="Revoke this invitation? The link stops working."><X className="h-3.5 w-3.5" /></ActionButton>
                </>}
                {i.status === 'expired' && invite && <ActionButton action={resendInvitation.bind(null, i.id)} variant="ghost" size="xs" title="Send again">Resend</ActionButton>}
              </li>
            ))}</ul>
          )}
        </Card>
      )}
    </div>
  );
}
