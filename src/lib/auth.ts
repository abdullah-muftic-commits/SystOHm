import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import { sys } from './db';
import { randomToken, sha256 } from './crypto';

export const SESSION_COOKIE = 'sc_session';
const SESSION_DAYS = 14;

export type GroupMembership = {
  groupId: string; slug: string; code: string; name: string; kind: string; color: string;
  role: 'leader' | 'co_leader' | 'member' | 'observer';
};

export type CurrentUser = {
  id: string;
  sessionId: string;
  email: string;
  name: string;
  fullName: string;
  academicTitle: string | null;
  avatarKey: string | null;
  timezone: string;
  isGuest: boolean;
  isDemo: boolean;
  mfaEnabled: boolean;
  perms: string[];
  roleKeys: string[];
  groups: GroupMembership[];
  groupPerms: Record<string, string[]>;
  coordinatorAccess: { groupId: string; level: 'read' | 'full'; includeInternal: boolean }[];
  previousSeenAt: Date | null;
  catchUpFrom: Date | null;
  theme: string;
  browserNotifications: boolean;
};

export async function hashPassword(pw: string) {
  return argonHash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
}
export async function verifyPassword(hash: string, pw: string) {
  try { return await argonVerify(hash, pw); } catch { return false; }
}

export function passwordProblems(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (!/[a-zA-Z]/.test(pw) || !/[0-9\W]/.test(pw)) return 'Use a mix of letters and numbers or symbols.';
  return null;
}

export async function clientInfo() {
  const h = await headers();
  return {
    ip: (h.get('x-forwarded-for') || h.get('x-real-ip') || '').split(',')[0].trim() || null,
    userAgent: h.get('user-agent')?.slice(0, 300) || null,
  };
}

/** Creates a session row and sets the httpOnly cookie. */
export async function createSession(userId: string, mfaVerified: boolean) {
  const token = randomToken(32);
  const { ip, userAgent } = await clientInfo();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await sys`insert into sessions(user_id, token_hash, expires_at, mfa_verified, ip, user_agent)
            values (${userId}, ${sha256(token)}, ${expires}, ${mfaVerified}, ${ip}, ${userAgent})`;
  // Remember the previous visit for "Catch up"
  await sys`update users set previous_seen_at = coalesce(last_seen_at, previous_seen_at),
                             catch_up_from = coalesce(last_seen_at, now() - interval '7 days'),
                             last_seen_at = now(), failed_logins = 0, locked_until = null
            where id = ${userId}`;
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' && !process.env.INSECURE_COOKIES,
    path: '/', expires,
  });
}

export async function destroySession() {
  const c = await cookies();
  const token = c.get(SESSION_COOKIE)?.value;
  if (token) await sys`update sessions set revoked_at = now() where token_hash = ${sha256(token)}`;
  c.delete(SESSION_COOKIE);
}

type SessionRow = { sessionId: string; userId: string; mfaVerified: boolean; mfaEnabled: boolean; lastUsedAt: Date };

/** Looks up the session; returns null for revoked, expired, suspended, deactivated or expired-guest accounts. */
export const readSession = cache(async (): Promise<SessionRow | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await sys<SessionRow[]>`
    select s.id as session_id, s.user_id, s.mfa_verified, u.mfa_enabled, s.last_used_at
      from sessions s join users u on u.id = s.user_id
     where s.token_hash = ${sha256(token)} and s.revoked_at is null and s.expires_at > now()
       and u.status = 'active' and (not u.is_guest or u.guest_expires_at is null or u.guest_expires_at > now())`;
  const s = rows[0];
  if (!s) return null;
  if (Date.now() - new Date(s.lastUsedAt).getTime() > 5 * 60_000) {
    await sys`update sessions set last_used_at = now() where id = ${s.sessionId}`;
    await sys`update users set last_seen_at = now() where id = ${s.userId}`;
  }
  return s;
});

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const s = await readSession();
  if (!s || (s.mfaEnabled && !s.mfaVerified)) return null;
  return loadUser(s.userId, s.sessionId);
});

export async function loadUser(userId: string, sessionId = ''): Promise<CurrentUser | null> {
  const [u] = await sys<{
    id: string; email: string; isGuest: boolean; isDemo: boolean; mfaEnabled: boolean; previousSeenAt: Date | null; catchUpFrom: Date | null;
    fullName: string; academicTitle: string | null; avatarKey: string | null; timezone: string; theme: string | null; browserNotifications: boolean | null;
  }[]>`
    select u.id, u.email::text, u.is_guest, u.is_demo, u.mfa_enabled, u.previous_seen_at, u.catch_up_from,
           p.full_name, p.academic_title, p.avatar_key, p.timezone, pr.theme, pr.browser_notifications
      from users u join profiles p on p.user_id = u.id
      left join user_preferences pr on pr.user_id = u.id
     where u.id = ${userId}`;
  if (!u) return null;
  const roles = await sys<{ key: string; permissions: string[]; groupId: string | null }[]>`
    select r.key, r.permissions, ur.group_id from user_roles ur join roles r on r.id = ur.role_id
     where ur.user_id = ${userId} and (ur.expires_at is null or ur.expires_at > now())`;
  const groups = await sys<GroupMembership[]>`
    select g.id as group_id, g.slug, g.code, g.name, g.kind::text, g.color, m.role::text
      from group_memberships m join groups g on g.id = m.group_id
     where m.user_id = ${userId} and g.archived_at is null order by g.sort_order, g.code`;
  const coord = await sys<{ groupId: string; level: 'read' | 'full'; includeInternal: boolean }[]>`
    select group_id, level, include_internal from coordinator_access where user_id = ${userId}`;
  const perms = u.isGuest ? [] : [...new Set(roles.filter((r) => !r.groupId).flatMap((r) => r.permissions))];
  const groupPerms: Record<string, string[]> = {};
  for (const r of roles.filter((r) => r.groupId)) groupPerms[r.groupId!] = [...(groupPerms[r.groupId!] ?? []), ...r.permissions];
  return {
    id: u.id, sessionId, email: u.email, fullName: u.fullName, academicTitle: u.academicTitle,
    name: [u.academicTitle, u.fullName].filter(Boolean).join(' '), avatarKey: u.avatarKey, timezone: u.timezone || 'UTC',
    isGuest: u.isGuest, isDemo: u.isDemo, mfaEnabled: u.mfaEnabled, perms, roleKeys: roles.map((r) => r.key), groups, groupPerms,
    coordinatorAccess: coord.filter(() => perms.includes('coordination.access_groups')),
    previousSeenAt: u.previousSeenAt, catchUpFrom: u.catchUpFrom, theme: u.theme ?? 'system', browserNotifications: !!u.browserNotifications,
  };
}

export async function requireUser(): Promise<CurrentUser> {
  const s = await readSession();
  if (s && s.mfaEnabled && !s.mfaVerified) redirect('/login/mfa');
  const u = await getCurrentUser();
  if (!u) redirect('/login');
  return u;
}

export async function requireMember(): Promise<CurrentUser> {
  const u = await requireUser();
  if (u.isGuest) redirect('/guest');
  return u;
}

export function can(u: CurrentUser, perm: string) {
  return !u.isGuest && u.perms.includes(perm);
}

export function groupRole(u: CurrentUser, groupId: string | null | undefined) {
  return u.groups.find((g) => g.groupId === groupId)?.role ?? null;
}

export function isLeader(u: CurrentUser, groupId: string | null | undefined) {
  const r = groupRole(u, groupId);
  return r === 'leader' || r === 'co_leader';
}

export function canGroup(u: CurrentUser, groupId: string | null | undefined, perm: string) {
  if (!groupId || u.isGuest) return false;
  return isLeader(u, groupId) || (u.groupPerms[groupId] ?? []).includes(perm);
}

/** Coordinator full access to a group's workspace counts as workspace contribution rights. */
export function coordLevel(u: CurrentUser, groupId: string) {
  return u.coordinatorAccess.find((c) => c.groupId === groupId) ?? null;
}

export function requirePerm(u: CurrentUser, perm: string) {
  if (!can(u, perm)) throw new PermissionDenied();
}

export class PermissionDenied extends Error {
  constructor(msg = 'You do not have permission to do this.') { super(msg); this.name = 'PermissionDenied'; }
}

/** Simple fixed-window rate limiting stored in PostgreSQL (works across processes). */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const [r] = await sys<{ count: number }[]>`
    insert into rate_limits(key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then now() else rate_limits.window_start end
    returning count`;
  return r.count <= limit;
}

/** Records a security-sensitive event in the audit log (with actor taken from the given user id). */
export async function securityAudit(userId: string | null, event: string, data: Record<string, unknown> = {}) {
  const { ip } = await clientInfo().catch(() => ({ ip: null }));
  await sys.begin(async (tx) => {
    if (userId) await tx`select set_config('app.user_id', ${userId}, true)`;
    await tx`select app.audit(${event}, null, null, null, ${tx.json(data as never)}, null, true, ${ip})`;
  });
}
