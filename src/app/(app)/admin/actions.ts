'use server';
/**
 * No-code administration (section 31). Every action checks an explicit permission first, then writes
 * through the privileged connection with the actor recorded, so the change lands in the audit trail.
 * Platform settings keep their previous value in config_history and can be restored.
 */
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { DEFAULT_TYPEFACE, TYPEFACE_KEYS, type TypefaceKey } from '@/lib/typefaces';
import { requireMember, can, type CurrentUser } from '@/lib/auth';
import { asActor } from '@/lib/privileged';
import { run, str, optStr, list, UserError } from '@/lib/action';
import { audit, notify, broadcast } from '@/lib/events';
import { saveSetting, getSettings, SETTING_DEFAULTS, type SettingKey } from '@/lib/settings';
import { ACTION_PERMISSIONS, GROUP_PERMISSIONS } from '@/lib/permissions';
import { randomToken, sha256 } from '@/lib/crypto';
import { queueEmail } from '@/lib/email';
import { HOME_WIDGETS } from '@/lib/home-widgets';

const UUID = /^[0-9a-f-]{36}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const NAV_KEYS = ['home', 'catchup', 'inbox', 'messages', 'hub', 'calendar', 'tasks', 'repository', 'decisions', 'deliverables', 'maps', 'pages', 'databases', 'directory'];

async function admin(perm: string): Promise<CurrentUser> {
  const u = await requireMember();
  if (!can(u, perm)) throw new UserError('You do not have the administrative permission needed for this.');
  return u;
}
async function persist(u: CurrentUser, key: SettingKey, value: unknown) {
  await asActor(u.id, (tx) => saveSetting(tx, key, value, u.id));
  revalidatePath('/', 'layout');
}
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/* ----------------------------------------------------------------------------------------------- Settings */
export async function saveBranding(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const logo = str(fd, 'logo_data');
    if (logo && (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) || logo.length > 300_000)) throw new UserError('The logo must be a PNG, JPEG or WebP image under 200 KB.');
    const v = z.object({
      platformName: z.string().min(2).max(60), actionName: z.string().min(2).max(200), tagline: z.string().max(120),
      primaryColor: z.string().regex(HEX), accentColor: z.string().regex(HEX), logoText: z.string().min(1).max(2),
      typeface: z.enum(TYPEFACE_KEYS as [TypefaceKey, ...TypefaceKey[]]),
    }).parse({ platformName: str(fd, 'platformName'), actionName: str(fd, 'actionName'), tagline: str(fd, 'tagline'),
      primaryColor: str(fd, 'primaryColor'), accentColor: str(fd, 'accentColor'), logoText: str(fd, 'logoText'), typeface: str(fd, 'typeface') || DEFAULT_TYPEFACE });
    await persist(u, 'branding', { ...v, logoDataUrl: fd.get('remove_logo') === 'on' ? null : logo || (await getSettings()).branding.logoDataUrl || null });
  }, 'Branding saved');
}

export async function saveModules(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const on = new Set(list(fd, 'modules'));
    await persist(u, 'modules', Object.fromEntries(Object.keys(SETTING_DEFAULTS.modules).map((k) => [k, on.has(k)])));
  }, 'Modules saved');
}

export async function saveNavigation(items: string[]) {
  return run(async () => {
    const u = await admin('platform.configure');
    const clean = items.filter((k, i) => NAV_KEYS.includes(k) && items.indexOf(k) === i);
    if (!clean.includes('home')) clean.unshift('home');
    await persist(u, 'navigation', { items: clean });
  }, 'Navigation saved');
}

export async function saveCategories(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const items = [...new Set(lines(str(fd, 'items')).map((x) => x.slice(0, 80)))];
    if (!items.length) throw new UserError('Keep at least one category.');
    await persist(u, 'repository_categories', { items });
  }, 'Categories saved');
}

export async function saveMetadataFields(fields: { key: string; label: string; type: string; options?: string[] }[]) {
  return run(async () => {
    const u = await admin('platform.configure');
    const v = z.array(z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'must be lowercase letters, digits or _'), label: z.string().min(1).max(80),
      type: z.enum(['text', 'date', 'select', 'url']), options: z.array(z.string().max(80)).max(50).optional() })).max(30).parse(fields);
    if (new Set(v.map((f) => f.key)).size !== v.length) throw new UserError('Field keys must be unique.');
    await persist(u, 'metadata_fields', { items: v });
  }, 'Metadata fields saved');
}

export async function saveTaskSettings(statuses: { key: string; label: string; color: string }[], priorities: { key: string; label: string }[]) {
  return run(async () => {
    const u = await admin('platform.configure');
    const st = z.array(z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), label: z.string().min(1).max(40), color: z.string().regex(HEX) })).min(2).max(15).parse(statuses);
    const pr = z.array(z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), label: z.string().min(1).max(40) })).min(1).max(8).parse(priorities);
    if (!st.some((s) => s.key === 'completed')) throw new UserError('Keep a “completed” status: progress, reminders and contribution records depend on it.');
    // A status still used by tasks cannot disappear silently.
    const removed = SETTING_DEFAULTS.task_statuses.items.map((s) => s.key).concat((await getSettings()).task_statuses.items.map((s) => s.key)).filter((k) => !st.some((s) => s.key === k));
    if (removed.length) {
      const [r] = await asActor(u.id, (tx) => tx<{ n: number }[]>`select count(*)::int as n from tasks where task_status = any(${removed})`);
      if (r.n) throw new UserError(`${r.n} task(s) still use a status you removed. Move them first, or keep the status.`);
    }
    await asActor(u.id, async (tx) => { await saveSetting(tx, 'task_statuses', { items: st }, u.id); await saveSetting(tx, 'task_priorities', { items: pr }, u.id); });
    revalidatePath('/', 'layout');
  }, 'Task settings saved');
}

export async function saveWorkflow(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const approvers = ['group_leaders', 'group_leaders_and_coordinators', 'document_managers'].includes(str(fd, 'approvers')) ? str(fd, 'approvers') : 'group_leaders';
    await persist(u, 'approval_workflow', { requireReviewBeforeApproval: fd.get('requireReview') === 'on', approvers });
  }, 'Approval workflow saved');
}

export async function saveEmailTemplate(key: string, fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    if (!(key in SETTING_DEFAULTS.email_templates)) throw new UserError('Unknown template.');
    const subject = str(fd, 'subject').slice(0, 200), body = str(fd, 'body').slice(0, 10_000);
    if (!subject || !body) throw new UserError('Subject and text are required.');
    if ((key === 'invitation' || key === 'magic_link') && !body.includes('{{link}}')) throw new UserError('This template must contain {{link}}, or people cannot sign in.');
    const all = (await getSettings()).email_templates;
    await persist(u, 'email_templates', { ...all, [key]: { subject, body } });
  }, 'Email template saved');
}

export async function saveDataSettings(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const n = (k: string, min: number, max: number) => { const v = Number(str(fd, k)); if (!Number.isFinite(v) || v < min || v > max) throw new UserError(`${k}: choose a value between ${min} and ${max}.`); return Math.round(v); };
    const storage = { maxUploadMb: n('maxUploadMb', 1, 2048), quotaGb: n('quotaGb', 1, 100_000), blockedExtensions: [...new Set(str(fd, 'blockedExtensions').toLowerCase().split(/[\s,]+/).map((x) => x.replace(/^\./, '')).filter((x) => /^[a-z0-9]{1,10}$/.test(x)))] };
    const retention = { trashDays: n('trashDays', 1, 3650), deactivatedAccountDays: n('deactivatedAccountDays', 30, 3650), auditYears: n('auditYears', 1, 30), notificationDays: n('notificationDays', 7, 3650) };
    const registration = { requireApproval: fd.get('requireApproval') === 'on', allowSelfRegistration: false, institutionalEmailHint: fd.get('institutionalEmailHint') === 'on',
      allowedEmailDomains: str(fd, 'allowedEmailDomains').toLowerCase().split(/[\s,]+/).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) };
    await asActor(u.id, async (tx) => {
      await saveSetting(tx, 'storage', storage, u.id); await saveSetting(tx, 'retention', retention, u.id); await saveSetting(tx, 'registration', registration, u.id);
    });
    revalidatePath('/', 'layout');
  }, 'Storage, retention and registration saved');
}

export async function setArchivalMode(enabled: boolean) {
  return run(async () => {
    const u = await admin('platform.configure');
    await persist(u, 'archival_mode', { enabled });
    await asActor(u.id, (tx) => broadcast(tx, { t: 'perm' }));
  }, enabled ? 'Read-only archival mode is on' : 'Archival mode is off');
}

export async function saveAi(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const enabled = fd.get('enabled') === 'on';
    const provider = ['none', 'self_hosted', 'anthropic'].includes(str(fd, 'provider')) ? str(fd, 'provider') : 'none';
    const external = provider === 'anthropic';
    const endpoint = str(fd, 'endpoint').replace(/\/$/, '');
    // Self-hosted models may run on the same host or private network; anything else must use https.
    if (endpoint && !/^https:\/\/[^\s]+$/.test(endpoint) && !(provider === 'self_hosted' && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/[^\s]*)?$/.test(endpoint)))
      throw new UserError('The endpoint must be an https:// address (http:// is accepted only for a model on this server).');
    if (enabled && provider === 'none') throw new UserError('Choose a provider before enabling the assistant.');
    if (enabled && provider === 'self_hosted' && (!endpoint || !str(fd, 'model'))) throw new UserError('A self-hosted model needs an endpoint and a model name.');
    const confirmed = external && fd.get('dataProtectionConfirmed') === 'on';
    if (enabled && external && !confirmed) throw new UserError('An external provider may only be enabled after confirming that a data processing agreement and transfer safeguards are in place.');
    const max = ['public', 'internal', 'confidential', 'restricted'].includes(str(fd, 'maxClassification')) ? str(fd, 'maxClassification') : 'internal';
    if (external && max === 'restricted') throw new UserError('Restricted material is never sent to an external provider. Choose a lower level.');
    if (external && max === 'confidential' && fd.get('confidentialConfirmed') !== 'on') throw new UserError('Sending confidential material to an external provider needs the separate confirmation.');
    const prev = (await getSettings()).ai as { confirmedBy?: string | null; confirmedAt?: string | null; dataProtectionConfirmed?: boolean };
    await persist(u, 'ai', {
      enabled, provider, endpoint, model: str(fd, 'model').slice(0, 100), maxClassification: max, dataProtectionConfirmed: confirmed,
      confirmedBy: confirmed ? (prev.dataProtectionConfirmed ? prev.confirmedBy ?? u.id : u.id) : null,
      confirmedAt: confirmed ? (prev.dataProtectionConfirmed ? prev.confirmedAt ?? new Date().toISOString() : new Date().toISOString()) : null,
    });
}, 'Assistant settings saved');
}

export async function savePublicPages(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    await persist(u, 'pages', { privacyNotice: str(fd, 'privacyNotice').slice(0, 50_000), helpIntro: str(fd, 'helpIntro').slice(0, 10_000), guestWelcome: str(fd, 'guestWelcome').slice(0, 5_000) });
  }, 'Pages saved');
}

export async function saveDashboards(fd: FormData) {
  return run(async () => {
    const u = await admin('platform.configure');
    const allowed = SETTING_DEFAULTS.dashboards.coordinationWidgets;
    await persist(u, 'dashboards', { coordinationWidgets: list(fd, 'widgets').filter((w) => allowed.includes(w)), homeDefault: list(fd, 'home').filter((k) => HOME_WIDGETS.some((w) => w.key === k)) });
  }, 'Dashboards saved');
}

/** Restores a previous configuration by saving it again, so the restore itself is recorded and reversible. */
export async function restoreConfig(historyId: number, which: 'old' | 'new') {
  return run(async () => {
    const u = await admin('platform.configure');
    await asActor(u.id, async (tx) => {
      const [h] = await tx<{ key: string; oldValue: unknown; newValue: unknown }[]>`select key, old_value, new_value from config_history where id = ${historyId}`;
      if (!h) throw new UserError('This history entry does not exist.');
      if (!(h.key in SETTING_DEFAULTS)) throw new UserError('This setting can no longer be restored.');
      const value = which === 'old' ? h.oldValue : h.newValue;
      if (value === null || value === undefined) {
        const [prev] = await tx<{ value: unknown }[]>`delete from platform_settings where key = ${h.key} returning value`;
        await tx`insert into config_history(key, old_value, new_value, changed_by) values (${h.key}, ${prev ? tx.json(prev.value as never) : null}, null, ${u.id})`;
        await audit(tx, 'config.restored_default', { security: true, new: { key: h.key, from: historyId } });
      } else {
        await saveSetting(tx, h.key as SettingKey, value, u.id);
        await audit(tx, 'config.restored', { security: true, new: { key: h.key, from: historyId, which } });
      }
    });
    revalidatePath('/', 'layout');
  }, 'Configuration restored');
}

/* ----------------------------------------------------------------------------------------------- Users */
export async function setUserStatus(userId: string, status: 'active' | 'suspended' | 'deactivated') {
  return run(async () => {
    const u = await admin('users.manage');
    if (!UUID.test(userId)) throw new UserError('Unknown account.');
    if (userId === u.id) throw new UserError('You cannot change the status of your own account.');
    if (!['active', 'suspended', 'deactivated'].includes(status)) throw new UserError('Unknown status.');
    await asActor(u.id, async (tx) => {
      const [old] = await tx<{ status: string; email: string; roles: string[] }[]>`select u.status::text, u.email::text, coalesce((select array_agg(r.key) from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id), '{}') as roles from users u where id = ${userId} for update`;
      if (!old) throw new UserError('Unknown account.');
      if (old.roles.includes('super_admin') && status !== 'active') {
        const [n] = await tx<{ n: number }[]>`select count(*)::int as n from user_roles ur join roles r on r.id = ur.role_id join users x on x.id = ur.user_id where r.key = 'super_admin' and x.status = 'active' and x.id <> ${userId}`;
        if (!n.n) throw new UserError('This is the last active Super Administrator. Appoint another one first.');
      }
      await tx`update users set status = ${status}, approved_at = case when ${status} = 'active' and approved_at is null then now() else approved_at end,
                 approved_by = case when ${status} = 'active' and approved_by is null then ${u.id}::uuid else approved_by end,
                 deactivated_at = case when ${status} = 'deactivated' then now() when ${status} = 'active' then null else deactivated_at end where id = ${userId}`;
      if (status !== 'active') await tx`delete from sessions where user_id = ${userId}`;
      await audit(tx, old.status === 'pending_approval' && status === 'active' ? 'user.approved' : `user.${status}`, { security: true, old: { status: old.status }, new: { status, user: userId } });
      if (old.status === 'pending_approval' && status === 'active') {
        await notify(tx, [userId], { type: 'membership', title: 'Your account has been approved — welcome!', link: '/' });
        await queueEmail(old.email, 'notification', { title: 'Your account has been approved', body: 'You can now sign in and join your Working Groups.', link: `${process.env.APP_URL ?? ''}/login` }, tx);
      }
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/admin', 'layout');
  }, status === 'active' ? 'Account active' : status === 'suspended' ? 'Account suspended and signed out' : 'Account deactivated');
}

const COORD_ROLES = ['coordinator', 'coordinator_readonly'];
export async function setUserRoles(userId: string, fd: FormData) {
  return run(async () => {
    const u = await requireMember();
    const full = can(u, 'roles.manage');
    if (!full && !can(u, 'roles.assign_coordination')) throw new UserError('You cannot assign roles.');
    if (!UUID.test(userId)) throw new UserError('Unknown account.');
    const wanted = new Set(list(fd, 'roles'));
    await asActor(u.id, async (tx) => {
      const roles = await tx<{ id: string; key: string }[]>`select id, key from roles where scope = 'action'`;
      const current = new Set((await tx<{ key: string }[]>`select r.key from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = ${userId} and ur.group_id is null`).map((r) => r.key));
      const changes = roles.filter((r) => wanted.has(r.key) !== current.has(r.key));
      for (const r of changes) if (!full && !COORD_ROLES.includes(r.key)) throw new UserError('You can only appoint or remove coordination roles.');
      if (userId === u.id && current.has('super_admin') && !wanted.has('super_admin')) throw new UserError('You cannot remove your own Super Administrator role.');
      for (const r of changes) {
        if (wanted.has(r.key)) await tx`insert into user_roles(user_id, role_id, granted_by) values (${userId}, ${r.id}, ${u.id}) on conflict do nothing`;
        else await tx`delete from user_roles where user_id = ${userId} and role_id = ${r.id} and group_id is null`;
      }
      if (changes.length) {
        await audit(tx, 'user.roles_changed', { security: true, old: { roles: [...current] }, new: { user: userId, roles: roles.filter((r) => wanted.has(r.key)).map((r) => r.key) } });
        await notify(tx, [userId], { type: 'membership', title: 'Your roles on the platform were updated', link: '/settings' });
        await broadcast(tx, { t: 'perm' });
      }
    });
    revalidatePath('/admin', 'layout');
  }, 'Roles saved');
}

export async function setGuestExpiry(userId: string, fd: FormData) {
  return run(async () => {
    const u = await admin('users.manage');
    const d = str(fd, 'expires');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || new Date(d) <= new Date()) throw new UserError('Choose a future date.');
    await asActor(u.id, async (tx) => {
      await tx`update users set guest_expires_at = ${d}::date + interval '23 hours 59 minutes' where id = ${userId} and is_guest`;
      await tx`update resource_grants set expires_at = ${d}::date + interval '23 hours 59 minutes' where user_id = ${userId}`;
      await audit(tx, 'user.guest_expiry_changed', { security: true, new: { user: userId, expires: d } });
    });
    revalidatePath('/admin/users');
  }, 'Guest access extended');
}

/* ----------------------------------------------------------------------------------------------- Invitations */
type Invite = { email: string; name: string | null; groupId: string | null; groupRole: string; roleKeys: string[]; guest: boolean; guestExpires: string | null; message: string | null };

async function createInvitations(u: CurrentUser, invites: Invite[]) {
  const s = await getSettings();
  const domains = s.registration.allowedEmailDomains;
  const results: { email: string; status: 'sent' | 'skipped'; reason?: string }[] = [];
  await asActor(u.id, async (tx) => {
    const roleKeys = new Set((await tx<{ key: string }[]>`select key from roles where scope = 'action'`).map((r) => r.key));
    for (const inv of invites) {
      const email = inv.email.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { results.push({ email, status: 'skipped', reason: 'not a valid email address' }); continue; }
      if (domains.length && !inv.guest && !domains.some((d) => email.endsWith('@' + d))) { results.push({ email, status: 'skipped', reason: 'domain not allowed for members' }); continue; }
      const [exists] = await tx`select 1 from users where email = ${email}`;
      if (exists) { results.push({ email, status: 'skipped', reason: 'already has an account' }); continue; }
      if (inv.roleKeys.some((k) => !roleKeys.has(k))) { results.push({ email, status: 'skipped', reason: 'unknown role' }); continue; }
      if (inv.roleKeys.length && !can(u, 'roles.manage')) { results.push({ email, status: 'skipped', reason: 'you cannot assign platform roles' }); continue; }
      await tx`update invitations set status = 'revoked' where email = ${email} and status = 'pending'`;
      const token = randomToken();
      const expires = new Date(Date.now() + 14 * 86_400_000);
      await tx`insert into invitations(email, full_name, token_hash, invited_by, group_id, group_role, role_keys, is_guest, guest_expires_at, message, requires_approval, expires_at)
               values (${email}, ${inv.name}, ${sha256(token)}, ${u.id}, ${inv.guest ? null : inv.groupId}, ${inv.groupRole}, ${inv.roleKeys}, ${inv.guest},
                       ${inv.guest ? inv.guestExpires : null}, ${inv.message}, ${s.registration.requireApproval && !can(u, 'users.manage')}, ${expires})`;
      await queueEmail(email, 'invitation', { inviter: u.name, message: inv.message ?? '', link: `${process.env.APP_URL ?? ''}/invite/${token}`, expires: expires.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) }, tx);
      results.push({ email, status: 'sent' });
    }
    await audit(tx, 'invitation.created', { security: true, new: { sent: results.filter((r) => r.status === 'sent').map((r) => r.email), skipped: results.filter((r) => r.status === 'skipped').length } });
  });
  revalidatePath('/admin/users');
  return results;
}

function parseInvite(fd: FormData, email: string, name: string | null, groupId: string | null, groupRole: string): Invite {
  const guest = fd.get('guest') === 'on';
  const ge = str(fd, 'guest_expires');
  if (guest && (!/^\d{4}-\d{2}-\d{2}$/.test(ge) || new Date(ge) <= new Date())) throw new UserError('Guests need a future expiry date.');
  if (groupRole && !['member', 'observer', 'co_leader', 'leader'].includes(groupRole)) throw new UserError('Unknown group role.');
  return { email, name, groupId: groupId && UUID.test(groupId) ? groupId : null, groupRole: groupRole || 'member', roleKeys: list(fd, 'roles'), guest, guestExpires: guest ? ge : null, message: optStr(fd, 'message')?.slice(0, 2000) ?? null };
}

export async function inviteUser(fd: FormData) {
  return run(async () => {
    const u = await admin('users.invite');
    const inv = parseInvite(fd, str(fd, 'email'), optStr(fd, 'full_name'), optStr(fd, 'group_id'), str(fd, 'group_role'));
    if ((inv.groupRole === 'leader' || inv.groupRole === 'co_leader') && !can(u, 'groups.manage') && !can(u, 'roles.manage')) throw new UserError('Leadership appointments are made by the Chair or platform administrators.');
    const [r] = await createInvitations(u, [inv]);
    if (r.status === 'skipped') throw new UserError(`Not sent: ${r.reason}.`);
  }, 'Invitation sent');
}

/** CSV: email, full name, group code, group role. A header row is optional. */
export async function inviteCsv(fd: FormData) {
  return run(async () => {
    const u = await admin('users.invite');
    const raw = str(fd, 'csv');
    if (!raw) throw new UserError('Paste or upload a CSV first.');
    const rows = raw.split(/\r?\n/).map((l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''))).filter((r) => r[0] && !/^e-?mail$/i.test(r[0]));
    if (rows.length > 300) throw new UserError('Invite at most 300 people at a time.');
    const groups = await asActor(u.id, (tx) => tx<{ id: string; code: string }[]>`select id, code from groups where archived_at is null`);
    const leadOk = can(u, 'groups.manage') || can(u, 'roles.manage');
    const invites = rows.map(([email, name, code, role]) => {
      const g = code ? groups.find((x) => x.code.toLowerCase() === code.toLowerCase()) : null;
      const gr = (role || 'member').toLowerCase().replace(/[\s-]/g, '_');
      return parseInvite(fd, email, name || null, g?.id ?? null, ['member', 'observer', ...(leadOk ? ['leader', 'co_leader'] : [])].includes(gr) ? gr : 'member');
    });
    const res = await createInvitations(u, invites);
    return { sent: res.filter((r) => r.status === 'sent').length, skipped: res.filter((r) => r.status === 'skipped') };
  });
}

export async function revokeInvitation(id: string) {
  return run(async () => {
    const u = await admin('users.invite');
    await asActor(u.id, async (tx) => {
      const [r] = await tx<{ email: string }[]>`update invitations set status = 'revoked' where id = ${id} and status = 'pending' returning email::text`;
      if (!r) throw new UserError('This invitation is no longer pending.');
      await audit(tx, 'invitation.revoked', { security: true, new: { email: r.email } });
    });
    revalidatePath('/admin/users');
  }, 'Invitation revoked');
}

export async function resendInvitation(id: string) {
  return run(async () => {
    const u = await admin('users.invite');
    await asActor(u.id, async (tx) => {
      const [inv] = await tx<{ email: string; message: string | null }[]>`select email::text, message from invitations where id = ${id} and status = 'pending'`;
      if (!inv) throw new UserError('This invitation is no longer pending.');
      const token = randomToken();
      const expires = new Date(Date.now() + 14 * 86_400_000);
      await tx`update invitations set token_hash = ${sha256(token)}, expires_at = ${expires} where id = ${id}`;
      await queueEmail(inv.email, 'invitation', { inviter: u.name, message: inv.message ?? '', link: `${process.env.APP_URL ?? ''}/invite/${token}`, expires: expires.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) }, tx);
      await audit(tx, 'invitation.resent', { security: true, new: { email: inv.email } });
    });
    revalidatePath('/admin/users');
  }, 'Invitation sent again with a new link');
}

/* ----------------------------------------------------------------------------------------------- Groups */
export async function saveGroup(id: string | null, fd: FormData) {
  return run(async () => {
    const u = await admin('groups.manage');
    const v = z.object({ name: z.string().min(2).max(200), code: z.string().min(1).max(12).regex(/^[A-Za-z0-9-]+$/, 'letters, digits and - only'),
      kind: z.enum(['wg', 'committee', 'network']), color: z.string().regex(HEX), description: z.string().max(2000).nullable(), objectives: z.string().max(5000).nullable() })
      .parse({ name: str(fd, 'name'), code: str(fd, 'code'), kind: str(fd, 'kind') || 'wg', color: str(fd, 'color') || '#2F6B5E', description: optStr(fd, 'description'), objectives: optStr(fd, 'objectives') });
    await asActor(u.id, async (tx) => {
      const [dup] = await tx`select 1 from groups where lower(code) = lower(${v.code}) and id is distinct from ${id}::uuid and archived_at is null`;
      if (dup) throw new UserError('Another active group already uses this code.');
      if (id) {
        const [old] = await tx`select name, code, kind::text, color, description, objectives from groups where id = ${id} for update`;
        if (!old) throw new UserError('Group not found.');
        await tx`update groups set name = ${v.name}, code = ${v.code}, kind = ${v.kind}, color = ${v.color}, description = ${v.description}, objectives = ${v.objectives}, updated_at = now() where id = ${id}`;
        await audit(tx, 'group.updated', { groupId: id, security: true, old, new: v });
      } else {
        let slug = v.code.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'group';
        const [taken] = await tx`select 1 from groups where slug = ${slug}`;
        if (taken) slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
        const [{ n }] = await tx<{ n: number }[]>`select coalesce(max(sort_order), 0) + 1 as n from groups`;
        const [g] = await tx<{ id: string }[]>`insert into groups(slug, kind, code, name, description, objectives, color, sort_order) values (${slug}, ${v.kind}, ${v.code}, ${v.name}, ${v.description}, ${v.objectives}, ${v.color}, ${n}) returning id`;
        await audit(tx, 'group.created', { groupId: g.id, security: true, new: { ...v, slug } });
      }
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/', 'layout');
  }, id ? 'Group saved' : 'Group created');
}

export async function setGroupArchived(id: string, archived: boolean) {
  return run(async () => {
    const u = await admin('groups.manage');
    await asActor(u.id, async (tx) => {
      const [g] = await tx<{ code: string }[]>`update groups set archived_at = ${archived ? new Date() : null}, updated_at = now() where id = ${id} returning code`;
      if (!g) throw new UserError('Group not found.');
      await audit(tx, archived ? 'group.archived' : 'group.restored', { groupId: id, security: true, new: { code: g.code } });
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/', 'layout');
  }, archived ? 'Group archived — its content is kept and read-only for members' : 'Group restored');
}

export async function reorderGroups(ids: string[]) {
  return run(async () => {
    const u = await admin('groups.manage');
    await asActor(u.id, async (tx) => {
      for (const [i, id] of ids.filter((x) => UUID.test(x)).entries()) await tx`update groups set sort_order = ${i + 1} where id = ${id}`;
      await audit(tx, 'group.reordered', { new: { order: ids } });
    });
    revalidatePath('/', 'layout');
  }, 'Order saved');
}

/* ----------------------------------------------------------------------------------------------- Roles and the permission matrix */
const ALL_ACTION = ACTION_PERMISSIONS.map((p) => p.key as string);
const ALL_GROUP = GROUP_PERMISSIONS.map((p) => p.key as string);

export async function saveRolePermissions(roleId: string, perms: string[]) {
  return run(async () => {
    const u = await admin('roles.manage');
    await asActor(u.id, async (tx) => {
      const [r] = await tx<{ key: string; scope: string; permissions: string[] }[]>`select key, scope, permissions from roles where id = ${roleId} for update`;
      if (!r) throw new UserError('Role not found.');
      const allowed = r.scope === 'group' ? ALL_GROUP : ALL_ACTION;
      const next = [...new Set(perms.filter((p) => allowed.includes(p)))].sort();
      if (r.key === 'super_admin' && !['platform.configure', 'roles.manage', 'users.manage'].every((p) => next.includes(p))) throw new UserError('The Super Administrator must keep platform, role and account management, or nobody could undo this.');
      if (r.key === 'mc_member' && next.includes('content.confidential_access')) throw new UserError('MC membership must not grant automatic research access (section 4).');
      await tx`update roles set permissions = ${next}, updated_at = now() where id = ${roleId}`;
      await audit(tx, 'role.permissions_changed', { security: true, old: { role: r.key, permissions: r.permissions }, new: { role: r.key, permissions: next } });
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/admin', 'layout');
  }, 'Permissions saved');
}

export async function createRole(fd: FormData) {
  return run(async () => {
    const u = await admin('roles.manage');
    const name = str(fd, 'name').slice(0, 80);
    const scope = str(fd, 'scope') === 'group' ? 'group' : 'action';
    if (name.length < 2) throw new UserError('Give the role a name.');
    const key = 'custom_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    await asActor(u.id, async (tx) => {
      const [dup] = await tx`select 1 from roles where key = ${key}`;
      if (dup) throw new UserError('A role with this name already exists.');
      await tx`insert into roles(key, name, description, scope, permissions) values (${key}, ${name}, ${optStr(fd, 'description')}, ${scope}, '{}')`;
      await audit(tx, 'role.created', { security: true, new: { key, name, scope } });
    });
    revalidatePath('/admin/roles');
  }, 'Role created — now tick its permissions');
}

export async function deleteRole(roleId: string) {
  return run(async () => {
    const u = await admin('roles.manage');
    await asActor(u.id, async (tx) => {
      const [r] = await tx<{ key: string; isSystem: boolean; n: number }[]>`select key, is_system, (select count(*)::int from user_roles where role_id = roles.id) as n from roles where id = ${roleId}`;
      if (!r) throw new UserError('Role not found.');
      if (r.isSystem) throw new UserError('Built-in roles cannot be deleted. Remove their permissions instead.');
      if (r.n) throw new UserError(`${r.n} people still hold this role. Remove it from them first.`);
      await tx`delete from roles where id = ${roleId}`;
      await audit(tx, 'role.deleted', { security: true, old: { key: r.key } });
    });
    revalidatePath('/admin/roles');
  }, 'Role deleted');
}

export async function setCoordinatorAccess(userId: string, groupId: string, level: 'none' | 'read' | 'full', internal: boolean) {
  return run(async () => {
    const u = await requireMember();
    if (!can(u, 'roles.assign_coordination') && !can(u, 'roles.manage')) throw new UserError('Only the Chair, Vice-Chair or administrators set coordinator access.');
    if (!UUID.test(userId) || !UUID.test(groupId)) throw new UserError('Unknown person or group.');
    await asActor(u.id, async (tx) => {
      const [old] = await tx<{ level: string; includeInternal: boolean }[]>`select level, include_internal from coordinator_access where user_id = ${userId} and group_id = ${groupId}`;
      if (level === 'none') await tx`delete from coordinator_access where user_id = ${userId} and group_id = ${groupId}`;
      else await tx`insert into coordinator_access(user_id, group_id, level, include_internal, granted_by) values (${userId}, ${groupId}, ${level}, ${internal}, ${u.id})
                    on conflict (user_id, group_id) do update set level = excluded.level, include_internal = excluded.include_internal, granted_by = excluded.granted_by, granted_at = now()`;
      await audit(tx, 'coordinator.access_changed', { groupId, security: true, old: old ?? null, new: { user: userId, level, includeInternal: internal } });
      await broadcast(tx, { t: 'perm' });
    });
    revalidatePath('/admin/roles');
  }, 'Coordinator access saved');
}

/* ----------------------------------------------------------------------------------------------- Templates and data requests */
export async function updateTemplate(id: string, fd: FormData) {
  return run(async () => {
    const u = await admin('templates.manage');
    const name = str(fd, 'name').slice(0, 120);
    if (!name) throw new UserError('Give the template a name.');
    await asActor(u.id, async (tx) => {
      const [old] = await tx`select name, description from templates where id = ${id}`;
      if (!old) throw new UserError('Template not found.');
      await tx`update templates set name = ${name}, description = ${optStr(fd, 'description')} where id = ${id}`;
      await audit(tx, 'template.updated', { old, new: { name, description: optStr(fd, 'description') } });
    });
    revalidatePath('/admin/templates');
  }, 'Template saved');
}

export async function setTemplateArchived(id: string, archived: boolean) {
  return run(async () => {
    const u = await admin('templates.manage');
    await asActor(u.id, async (tx) => {
      const [t] = await tx<{ key: string }[]>`update templates set archived_at = ${archived ? new Date() : null} where id = ${id} returning key`;
      if (!t) throw new UserError('Template not found.');
      await audit(tx, archived ? 'template.archived' : 'template.restored', { new: { key: t.key } });
    });
    revalidatePath('/admin/templates');
  }, archived ? 'Template archived' : 'Template restored');
}

export async function handleDataRequest(id: string, fd: FormData) {
  return run(async () => {
    const u = await admin('users.manage');
    const status = str(fd, 'status');
    if (!['in_progress', 'completed', 'rejected'].includes(status)) throw new UserError('Choose a status.');
    const resolution = optStr(fd, 'resolution');
    if (status === 'rejected' && !resolution) throw new UserError('Explain why the request is refused; the person has a right to know.');
    await asActor(u.id, async (tx) => {
      const [r] = await tx<{ userId: string; requestType: string }[]>`update data_requests set status = ${status}, resolution = ${resolution}, handled_by = ${u.id}, handled_at = now() where id = ${id} returning user_id, request_type`;
      if (!r) throw new UserError('Request not found.');
      await audit(tx, 'privacy.request_handled', { security: true, new: { id, status, type: r.requestType } });
      await notify(tx, [r.userId], { type: 'system', title: `Your ${r.requestType} request is ${status.replace('_', ' ')}`, body: resolution ?? undefined, link: '/settings?tab=privacy' });
    });
    revalidatePath('/admin', 'layout');
  }, 'Request updated');
}

/** Saves an existing document, map, page or database (that the admin can read) as an application-wide template. */
export async function createTemplateFromResource(fd: FormData) {
  return run(async () => {
    const u = await admin('templates.manage');
    const rid = str(fd, 'resource_id');
    const name = str(fd, 'name').slice(0, 120);
    if (!UUID.test(rid)) throw new UserError('Choose an item to copy.');
    if (!name) throw new UserError('Give the template a name.');
    const { asUser } = await import('@/lib/db');
    // Read through RLS: an administrator can only turn into a template what they are allowed to see.
    const src = await asUser(u.id, async (tx) => {
      const [r] = await tx<{ kind: string; content: unknown }[]>`
        select r.kind::text,
               case r.kind when 'document' then (select d.content_json from documents d where d.resource_id = r.id)
                           when 'map' then (select m.snapshot || jsonb_build_object('mapType', m.map_type) from maps m where m.resource_id = r.id)
                           when 'page' then (select p.layout from pages p where p.resource_id = r.id)
                           when 'database' then (select jsonb_build_object('fields', db.fields, 'views', db.views) from databases db where db.resource_id = r.id) end as content
          from resources r where r.id = ${rid} and r.deleted_at is null`;
      return r;
    });
    if (!src || !['document', 'map', 'page', 'database'].includes(src.kind) || !src.content) throw new UserError('This item cannot be used as a template.');
    const key = `${src.kind}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)}_${Date.now().toString(36)}`;
    await asActor(u.id, async (tx) => {
      await tx`insert into templates(kind, key, name, description, content, created_by) values (${src.kind}, ${key}, ${name}, ${optStr(fd, 'description')}, ${tx.json(src.content as never)}, ${u.id})`;
      await audit(tx, 'template.created', { resourceId: rid, new: { key, name, kind: src.kind } });
    });
    revalidatePath('/admin/templates');
  }, 'Template created');
}

export async function previewMarkdown(text: string) {
  return run(async () => {
    await admin('platform.configure');
    const { renderMarkdown } = await import('@/lib/markdown');
    const s = await getSettings();
    // Same placeholder substitution as the public privacy page, so the preview matches what visitors see.
    const filled = text.slice(0, 50_000).replace(/\{\{(\w+)\}\}/g, (_, k: string) => String((s.retention as Record<string, unknown>)[k] ?? `{{${k}}}`));
    return renderMarkdown(filled);
  });
}
