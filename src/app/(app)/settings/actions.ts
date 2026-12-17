'use server';

import { revalidatePath } from 'next/cache';
import { generateSecret, generateURI, verify as verifyTotp } from 'otplib';
import QRCode from 'qrcode';
import { randomBytes } from 'node:crypto';
import { requireUser, hashPassword, verifyPassword, passwordProblems, securityAudit } from '@/lib/auth';
import { asUser, sys } from '@/lib/db';
import { run, str, csv, optStr, UserError } from '@/lib/action';
import { sha256 } from '@/lib/crypto';
import { COMMON_TIMEZONES } from '@/lib/time';

export async function saveHomeLayout(layout: { hidden: string[]; order: string[] } | null) {
  return run(async () => {
    const u = await requireUser();
    const clean = layout && { hidden: layout.hidden.slice(0, 30).map(String), order: layout.order.slice(0, 30).map(String) };
    await asUser(u.id, (tx) => tx`update user_preferences set home_layout = ${clean ? tx.json(clean as never) : null}, updated_at = now() where user_id = ${u.id}`);
  });
}

export async function updateProfile(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const fullName = str(fd, 'full_name');
    if (fullName.length < 2) throw new UserError('Please enter your full name.');
    const tz = str(fd, 'timezone');
    if (tz && !COMMON_TIMEZONES.includes(tz)) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { throw new UserError('Unknown time zone.'); } }
    const orcid = optStr(fd, 'orcid');
    if (orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid)) throw new UserError('ORCID iD must look like 0000-0002-1825-0097.');
    const url = (v: string | null) => { if (!v) return null; if (!/^https?:\/\//i.test(v)) throw new UserError('Links must start with http:// or https://'); return v.slice(0, 300); };
    const links = [1, 2, 3].map((i) => ({ label: str(fd, `link_label_${i}`), url: url(optStr(fd, `link_url_${i}`)) })).filter((l) => l.url);
    const vis: Record<string, string> = {};
    for (const f of ['email', 'orcid', 'website', 'links', 'bio', 'languages']) {
      const v = str(fd, `vis_${f}`);
      vis[f] = ['members', 'groups', 'private'].includes(v) ? v : 'members';
    }
    const instName = str(fd, 'institution');
    const country = optStr(fd, 'country');
    await asUser(u.id, async (tx) => {
      let instId: string | null = null;
      if (instName) {
        const [i] = await tx<{ id: string }[]>`select id from institutions where lower(name) = lower(${instName}) and country is not distinct from ${country}`;
        if (i) instId = i.id;
        else {
          instId = crypto.randomUUID();
          await tx`insert into institutions(id, name, country) values (${instId}, ${instName.slice(0, 200)}, ${country})`;
        }
      }
      const [old] = await tx`select full_name, academic_title, institution_id, country, discipline, expertise, timezone from profiles where user_id = ${u.id}`;
      await tx`update profiles set full_name = ${fullName.slice(0, 200)}, academic_title = ${optStr(fd, 'academic_title')}, institution_id = ${instId}, country = ${country},
                 discipline = ${optStr(fd, 'discipline')}, research_interests = ${csv(fd, 'research_interests').slice(0, 30)}, expertise = ${csv(fd, 'expertise').slice(0, 30)},
                 skills = ${csv(fd, 'skills').slice(0, 30)}, languages = ${csv(fd, 'languages').slice(0, 15)}, orcid = ${orcid}, website = ${url(optStr(fd, 'website'))},
                 links = ${tx.json(links as never)}, timezone = ${tz || 'UTC'}, bio = ${optStr(fd, 'bio')?.slice(0, 3000) ?? null},
                 available_for_collab = ${fd.get('available_for_collab') === 'on'}, field_visibility = ${tx.json(vis as never)}
               where user_id = ${u.id}`;
      await tx`select app.audit('profile.updated', null, null, ${tx.json(old as never)}, ${tx.json({ fullName, timezone: tz } as never)}, null, false, null)`;
    });
    revalidatePath('/', 'layout');
  }, 'Profile saved');
}

export async function updateNotifications(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const types: Record<string, boolean> = {};
    for (const t of ['mention', 'task_assigned', 'task_due', 'review_request', 'announcement', 'collab_request', 'meeting', 'comment', 'decision', 'message', 'dm']) {
      types[t] = fd.get(`type_${t}`) === 'on';
    }
    const digest = str(fd, 'digest');
    await asUser(u.id, (tx) => tx`
      update user_preferences set email_notifications = ${fd.get('email') === 'on'}, browser_notifications = ${fd.get('browser') === 'on'},
             digest = ${['off', 'daily', 'weekly'].includes(digest) ? digest : 'daily'},
             quiet_hours = ${tx.json({ enabled: fd.get('quiet') === 'on', start: str(fd, 'quiet_start') || '20:00', end: str(fd, 'quiet_end') || '08:00' } as never)},
             notification_types = ${tx.json(types as never)}, updated_at = now()
       where user_id = ${u.id}`);
  }, 'Notification preferences saved');
}

export async function changePassword(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const [row] = await sys<{ passwordHash: string | null }[]>`select password_hash from users where id = ${u.id}`;
    if (row.passwordHash && !(await verifyPassword(row.passwordHash, str(fd, 'current')))) throw new UserError('Your current password is not correct.');
    const next = str(fd, 'new');
    const p = passwordProblems(next);
    if (p) throw new UserError(p);
    if (next !== str(fd, 'confirm')) throw new UserError('The new passwords do not match.');
    await sys`update users set password_hash = ${await hashPassword(next)} where id = ${u.id}`;
    await sys`update sessions set revoked_at = now() where user_id = ${u.id} and id <> ${u.sessionId} and revoked_at is null`;
    await securityAudit(u.id, 'auth.password_changed', { otherSessionsRevoked: true });
  }, 'Password updated. Other sessions were signed out.');
}

export async function startMfa() {
  return run(async () => {
    const u = await requireUser();
    const secret = generateSecret();
    await sys`update users set mfa_secret = ${secret} where id = ${u.id} and not mfa_enabled`;
    const uri = generateURI({ issuer: 'SystOHm Connect', label: u.email, secret });
    return { secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 200 }) };
  });
}

export async function confirmMfa(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const [row] = await sys<{ mfaSecret: string | null }[]>`select mfa_secret from users where id = ${u.id}`;
    if (!row.mfaSecret) throw new UserError('Start the setup again.');
    const res = await verifyTotp({ secret: row.mfaSecret, token: str(fd, 'code').replace(/\s/g, ''), epochTolerance: 30 } as never) as { valid: boolean };
    if (!res.valid) throw new UserError('That code is not valid. Check the time on your phone and try again.');
    const codes = Array.from({ length: 8 }, () => randomBytes(5).toString('hex').toUpperCase());
    await sys`update users set mfa_enabled = true, mfa_recovery_codes = ${codes.map((c) => sha256(c))} where id = ${u.id}`;
    await sys`update sessions set mfa_verified = true where id = ${u.sessionId}`;
    await securityAudit(u.id, 'auth.mfa_enabled', {});
    return { codes };
  }, 'Two-step verification is on');
}

export async function disableMfa(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const [row] = await sys<{ passwordHash: string | null }[]>`select password_hash from users where id = ${u.id}`;
    if (row.passwordHash && !(await verifyPassword(row.passwordHash, str(fd, 'password')))) throw new UserError('Your password is not correct.');
    await sys`update users set mfa_enabled = false, mfa_secret = null, mfa_recovery_codes = null where id = ${u.id}`;
    await securityAudit(u.id, 'auth.mfa_disabled', {});
  }, 'Two-step verification is off');
}

export async function revokeSession(id: string) {
  return run(async () => {
    const u = await requireUser();
    await sys`update sessions set revoked_at = now() where id = ${id} and user_id = ${u.id}`;
    await securityAudit(u.id, 'auth.session_revoked', { session: id });
  }, 'Session signed out');
}

export async function createDataRequest(fd: FormData) {
  return run(async () => {
    const u = await requireUser();
    const type = str(fd, 'type');
    if (!['deletion', 'rectification', 'restriction', 'export'].includes(type)) throw new UserError('Choose a request type.');
    await asUser(u.id, async (tx) => {
      await tx`insert into data_requests(user_id, request_type, details) values (${u.id}, ${type}, ${optStr(fd, 'details')})`;
      await tx`select app.audit('privacy.request_created', null, null, null, ${tx.json({ type } as never)}, null, true, null)`;
    });
    revalidatePath('/settings');
  }, 'Your request was sent to the platform administrators.');
}
