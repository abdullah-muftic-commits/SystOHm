'use server';

import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { verify as verifyTotp } from 'otplib';
import { z } from 'zod';
import { sys } from '@/lib/db';
import { createSession, destroySession, hashPassword, verifyPassword, passwordProblems, rateLimit, readSession, securityAudit, clientInfo, getCurrentUser } from '@/lib/auth';
import { randomToken, sha256 } from '@/lib/crypto';
import { queueEmail } from '@/lib/email';
import { run, str, UserError, type ActionResult } from '@/lib/action';
import { getSettings } from '@/lib/settings';

const emailSchema = z.string().trim().toLowerCase().email('Please enter a valid email address.').max(254);

async function throttle(key: string, limit = 8, windowS = 600) {
  const { ip } = await clientInfo();
  if (!(await rateLimit(`${key}:${ip ?? 'unknown'}`, limit, windowS))) throw new UserError('Too many attempts. Please wait a few minutes and try again.');
}

export async function signIn(fd: FormData): Promise<ActionResult> {
  const r = await run(async () => {
    const email = emailSchema.parse(str(fd, 'email'));
    const password = str(fd, 'password');
    await throttle('login');
    await throttle(`login-email:${email}`, 6, 900);
    const [u] = await sys<{ id: string; passwordHash: string | null; status: string; mfaEnabled: boolean; lockedUntil: Date | null; isGuest: boolean; guestExpiresAt: Date | null }[]>`
      select id, password_hash, status, mfa_enabled, locked_until, is_guest, guest_expires_at from users where email = ${email}`;
    const generic = 'The email address or password is not correct.';
    if (!u || !u.passwordHash) { await securityAudit(null, 'auth.login_failed', { email }); throw new UserError(generic); }
    if (u.lockedUntil && new Date(u.lockedUntil) > new Date()) throw new UserError('This account is temporarily locked after several failed attempts. Try again in 15 minutes or use an email sign-in link.');
    if (!(await verifyPassword(u.passwordHash, password))) {
      await sys`update users set failed_logins = failed_logins + 1,
                locked_until = case when failed_logins + 1 >= 8 then now() + interval '15 minutes' else locked_until end where id = ${u.id}`;
      await securityAudit(u.id, 'auth.login_failed', { email });
      throw new UserError(generic);
    }
    if (u.status === 'pending_approval') throw new UserError('Your account is waiting for approval by an administrator. You will receive an email once it is approved.');
    if (u.status !== 'active') throw new UserError('This account is not active. Please contact the platform administrators.');
    if (u.isGuest && u.guestExpiresAt && new Date(u.guestExpiresAt) < new Date()) throw new UserError('Your guest access has expired.');
    await createSession(u.id, !u.mfaEnabled);
    await securityAudit(u.id, 'auth.login', { method: 'password', mfaPending: u.mfaEnabled });
    return { mfa: u.mfaEnabled };
  });
  if (r.ok) redirect((r.data as { mfa: boolean }).mfa ? '/login/mfa' : (str(fd, 'next').startsWith('/') && !str(fd, 'next').startsWith('//') ? str(fd, 'next') : '/'));
  return r;
}

export async function requestMagicLink(fd: FormData): Promise<ActionResult> {
  return run(async () => {
    const email = emailSchema.parse(str(fd, 'email'));
    await throttle('magic', 5, 900);
    const [u] = await sys<{ id: string; status: string }[]>`select id, status from users where email = ${email}`;
    // Always answer the same way so the form cannot be used to discover who is a member.
    if (u && u.status === 'active') {
      const token = randomToken(32);
      await sys`insert into auth_tokens(user_id, email, purpose, token_hash, expires_at) values (${u.id}, ${email}, 'magic_link', ${sha256(token)}, now() + interval '15 minutes')`;
      await queueEmail(email, 'magic_link', { link: `${process.env.APP_URL}/auth/magic?token=${token}` });
      await securityAudit(u.id, 'auth.magic_link_requested', {});
    }
  }, 'If this address belongs to an active account, a sign-in link is on its way. It expires in 15 minutes.');
}

export async function verifyMfa(fd: FormData): Promise<ActionResult> {
  const r = await run(async () => {
    const s = await readSession();
    if (!s) throw new UserError('Your session expired. Please sign in again.');
    await throttle(`mfa:${s.userId}`, 6, 600);
    const code = str(fd, 'code').replace(/\s/g, '');
    const [u] = await sys<{ mfaSecret: string; mfaRecoveryCodes: string[] | null }[]>`select mfa_secret, mfa_recovery_codes from users where id = ${s.userId}`;
    let ok = false;
    if (/^\d{6}$/.test(code)) ok = (await verifyTotp({ secret: u.mfaSecret, token: code, epochTolerance: 30 } as never) as { valid: boolean }).valid;
    else if (u.mfaRecoveryCodes?.includes(sha256(code.toUpperCase()))) {
      ok = true;
      await sys`update users set mfa_recovery_codes = array_remove(mfa_recovery_codes, ${sha256(code.toUpperCase())}) where id = ${s.userId}`;
    }
    if (!ok) { await securityAudit(s.userId, 'auth.mfa_failed', {}); throw new UserError('That code is not valid. Check your authenticator app and try again.'); }
    await sys`update sessions set mfa_verified = true where id = ${s.sessionId}`;
    await securityAudit(s.userId, 'auth.mfa_verified', {});
  });
  if (r.ok) redirect('/');
  return r;
}

export async function signOut() {
  const u = await getCurrentUser();
  await destroySession();
  if (u) await securityAudit(u.id, 'auth.logout', {});
  redirect('/login');
}

export async function setTheme(theme: 'light' | 'dark' | 'system') {
  (await cookies()).set('sc_theme', theme, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
  const u = await getCurrentUser();
  if (u) await sys`update user_preferences set theme = ${theme} where user_id = ${u.id}`;
}

/** Accept an invitation: creates the account, applies memberships and roles in one transaction. */
export async function acceptInvitation(fd: FormData): Promise<ActionResult> {
  const r = await run(async () => {
    const token = str(fd, 'token');
    const fullName = str(fd, 'full_name');
    const password = str(fd, 'password');
    const timezone = str(fd, 'timezone') || 'Europe/Brussels';
    if (fullName.length < 2) throw new UserError('Please enter your full name.');
    if (password) { const p = passwordProblems(password); if (p) throw new UserError(p); }
    if (!fd.get('privacy')) throw new UserError('Please confirm that you have read the privacy notice.');
    await throttle('invite', 10, 600);
    const settings = await getSettings();
    const pwHash = password ? await hashPassword(password) : null;
    return sys.begin(async (tx) => {
      const [inv] = await tx<{ id: string; email: string; invitedBy: string | null; groupId: string | null; groupRole: string; roleKeys: string[]; isGuest: boolean;
        guestExpiresAt: Date | null; guestResourceIds: string[]; requiresApproval: boolean }[]>`
        select id, email::text, invited_by, group_id, group_role, role_keys, is_guest, guest_expires_at, guest_resource_ids, requires_approval
          from invitations where token_hash = ${sha256(token)} and status = 'pending' and expires_at > now() for update`;
      if (!inv) throw new UserError('This invitation link is invalid, has expired or has already been used.');
      const [existing] = await tx<{ id: string }[]>`select id from users where email = ${inv.email}`;
      if (existing) throw new UserError('An account with this email already exists. Please sign in instead.');
      const needsApproval = inv.requiresApproval && settings.registration.requireApproval && !inv.isGuest;
      const [u] = await tx<{ id: string }[]>`
        insert into users(email, password_hash, status, is_guest, guest_expires_at, approved_at, approved_by)
        values (${inv.email}, ${pwHash}, ${needsApproval ? 'pending_approval' : 'active'}, ${inv.isGuest}, ${inv.guestExpiresAt},
                ${needsApproval ? null : new Date()}, ${needsApproval ? null : inv.invitedBy}) returning id`;
      await tx`insert into profiles(user_id, full_name, timezone, institution_id) values (${u.id}, ${fullName.slice(0, 200)}, ${timezone}, null)`;
      await tx`insert into user_preferences(user_id) values (${u.id})`;
      if (inv.groupId && !inv.isGuest) await tx`insert into group_memberships(group_id, user_id, role, added_by) values (${inv.groupId}, ${u.id}, ${inv.groupRole}, ${inv.invitedBy}) on conflict do nothing`;
      for (const k of inv.roleKeys) await tx`insert into user_roles(user_id, role_id, granted_by) select ${u.id}, id, ${inv.invitedBy} from roles where key = ${k} and scope = 'action' on conflict do nothing`;
      for (const rid of inv.guestResourceIds) await tx`insert into resource_grants(resource_id, user_id, level, granted_by, expires_at) values (${rid}, ${u.id}, 'comment', ${inv.invitedBy}, ${inv.guestExpiresAt}) on conflict do nothing`;
      await tx`update invitations set status = 'accepted', accepted_at = now(), accepted_user_id = ${u.id} where id = ${inv.id}`;
      await tx`select set_config('app.user_id', ${u.id}, true)`;
      await tx`select app.audit('membership.invitation_accepted', null, ${inv.groupId}, null, ${tx.json({ email: inv.email, guest: inv.isGuest, pendingApproval: needsApproval } as never)}, null, true, null)`;
      return { userId: u.id, needsApproval };
    });
  });
  if (!r.ok) return r;
  const d = r.data as { userId: string; needsApproval: boolean };
  if (d.needsApproval) redirect('/pending');
  await createSession(d.userId, true);
  redirect('/?welcome=1');
}

/** Demo-only: switch to another fictional demo account to experience a different role. Disabled when DEMO_MODE is off. */
export async function demoSwitch(fd: FormData): Promise<ActionResult> {
  const r = await run(async () => {
    if (process.env.DEMO_MODE !== 'true') throw new UserError('The demonstration role switcher is disabled on this server.');
    const current = await getCurrentUser();
    const isLoginPage = !current;
    if (current && !current.isDemo) throw new UserError('Only demonstration accounts can switch roles.');
    const id = str(fd, 'user_id');
    const [u] = await sys<{ id: string }[]>`select id from users where id = ${id} and is_demo and status = 'active'`;
    if (!u) throw new UserError('Unknown demonstration account.');
    if (!isLoginPage) await destroySession();
    await createSession(u.id, true);
    await securityAudit(u.id, 'auth.demo_switch', { from: current?.id ?? null });
  });
  if (r.ok) redirect('/');
  return r;
}

