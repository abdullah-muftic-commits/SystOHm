/**
 * Background work for SystOHm Connect, run by `server/worker.ts` (never by request handlers).
 *
 * Queued jobs (table `jobs`):  send_email · announcement_email · publish_announcement · extract_text
 * Periodic housekeeping:       notification emails · summary digests · task and meeting reminders ·
 *                              trash purge · retention · expired sessions, tokens and invitations
 *
 * Everything runs on the privileged `sys` connection because there is no signed-in user. Each step
 * therefore applies the same visibility rules explicitly: notifications go through app.notify (which
 * drops recipients who cannot see the resource), and emails only repeat what the recipient can already
 * read in the application. No content is sent to any external service other than the configured SMTP server.
 */
import nodemailer from 'nodemailer';
import { formatInTimeZone } from 'date-fns-tz';
import { sys, type Tx } from './db';
import { getSettings } from './settings';
import { queueEmail } from './email';
import { publishAnnouncement } from './announcements';
import { extractText } from './extract';
import { deleteObject, getObject } from './storage';

export type Job = { id: number; kind: string; payload: Record<string, unknown>; attempts: number; maxAttempts: number };
const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/* ------------------------------------------------------------------------------------------ email */

let transport: ReturnType<typeof nodemailer.createTransport> | null | undefined;
function mailer() {
  if (transport !== undefined) return transport;
  transport = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true' || process.env.SMTP_PORT === '465',
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
      })
    : null;
  return transport;
}

/** Delivers one outbox email. Without SMTP_HOST it is kept in the outbox as "captured" (visible in Admin → Email). */
async function sendEmail(id: string) {
  const [m] = await sys<{ toEmail: string; subject: string; textBody: string; htmlBody: string | null; status: string }[]>`
    select to_email, subject, text_body, html_body, status from email_outbox where id = ${id}`;
  if (!m || m.status === 'sent' || m.status === 'captured') return;
  const t = mailer();
  if (!t) { await sys`update email_outbox set status = 'captured' where id = ${id}`; return; }
  try {
    await t.sendMail({ from: process.env.SMTP_FROM || 'SystOHm Connect <no-reply@localhost>', to: m.toEmail, subject: m.subject, text: m.textBody, html: m.htmlBody ?? undefined });
    await sys`update email_outbox set status = 'sent', sent_at = now(), error = null where id = ${id}`;
  } catch (e) {
    await sys`update email_outbox set error = ${String((e as Error).message).slice(0, 500)} where id = ${id}`;
    throw e;
  }
}

/** Emails an announcement to its audience: active members who can see it, have email on and have not turned announcements off. */
async function announcementEmail(id: string) {
  await sys.begin(async (tx) => {
    const [a] = await tx<{ title: string; body: string; emailSentAt: Date | null; publishedAt: Date | null; deleted: boolean }[]>`
      select r.title, a.body, a.email_sent_at, a.published_at, r.deleted_at is not null as deleted
        from announcements a join resources r on r.id = a.resource_id where a.resource_id = ${id} for update of a`;
    if (!a || a.emailSentAt || !a.publishedAt || a.deleted) return;
    const recipients = await tx<{ email: string }[]>`
      select u.email from users u
        join announcements a on a.resource_id = ${id}
        left join user_preferences p on p.user_id = u.id
       where u.status = 'active' and app.level_for(${id}, u.id) >= 1
         and coalesce(p.email_notifications, true) and coalesce((p.notification_types ->> 'announcement')::boolean, true)
         and (cardinality(a.target_role_keys) = 0 or exists (
               select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.key = any(a.target_role_keys)))`;
    for (const r of recipients) await queueEmail(r.email, 'announcement', { title: a.title, body: a.body, link: `${appUrl()}/announcements/${id}` }, tx);
    await tx`update announcements set email_sent_at = now() where resource_id = ${id}`;
  });
}

/** Extracts searchable text from a large uploaded file and adds it to the item's search index. */
async function extractJob(versionId: string) {
  const [v] = await sys<{ resourceId: string; storageKey: string; filename: string; isCurrent: boolean }[]>`
    select v.resource_id, v.storage_key, v.filename,
           v.version_number = (select max(version_number) from file_versions where resource_id = v.resource_id) as is_current
      from file_versions v where v.id = ${versionId}`;
  if (!v) return;
  const text = await extractText(await getObject(v.storageKey), v.filename);
  if (text === null) return;
  await sys.begin(async (tx) => {
    await tx`update file_versions set extracted_text = ${text} where id = ${versionId}`;
    if (v.isCurrent) await tx`update resources set search_text = concat_ws(E'\n', description, ${text}) where id = ${v.resourceId}`;
  });
}

export async function runJob(job: Job) {
  const p = job.payload;
  switch (job.kind) {
    case 'send_email': return sendEmail(String(p.id));
    case 'announcement_email': return announcementEmail(String(p.id));
    case 'publish_announcement': return sys.begin((tx) => publishAnnouncement(tx, String(p.id)));
    case 'extract_text': return extractJob(String(p.versionId));
    default: throw new Error(`Unknown job kind: ${job.kind}`);
  }
}

/* --------------------------------------------------------------------------- time-zone helpers */

const local = (tz: string, fmt: string, at = new Date()) => {
  try { return formatInTimeZone(at, tz, fmt); } catch { return formatInTimeZone(at, 'Europe/Brussels', fmt); }
};
export function inQuietHours(q: { enabled?: boolean; start?: string; end?: string } | null | undefined, tz: string, at = new Date()) {
  if (!q?.enabled || !q.start || !q.end || q.start === q.end) return false;
  const t = local(tz, 'HH:mm', at);
  return q.start < q.end ? t >= q.start && t < q.end : t >= q.start || t < q.end;
}

/* ----------------------------------------------------------------------- notification emails */

/** Types that warrant an email of their own; everything else waits for the summary. Announcements are emailed by their author's choice. */
const IMMEDIATE = ['mention', 'task_assigned', 'review_request', 'collab_request', 'meeting', 'decision', 'dm', 'approval', 'membership'];

/**
 * Emails unread, important notifications that have waited ten minutes (so people who are online see them
 * in the app instead). Several pending notifications for one person become a single email.
 */
export async function emailNotifications(now = new Date()) {
  const rows = await sys<{ id: string; userId: string; email: string; type: string; title: string; body: string | null; link: string | null; count: number;
                          timezone: string; quietHours: { enabled?: boolean; start?: string; end?: string } | null; types: Record<string, boolean> | null }[]>`
    select n.id, n.user_id, u.email, n.type, n.title, n.body, n.link, n.count, coalesce(pr.timezone, 'Europe/Brussels') as timezone,
           p.quiet_hours, p.notification_types as types
      from notifications n
      join users u on u.id = n.user_id and u.status = 'active'
      left join user_preferences p on p.user_id = n.user_id
      left join profiles pr on pr.user_id = n.user_id
     where n.emailed_at is null and n.read_at is null and n.type = any(${IMMEDIATE})
       and n.updated_at < ${now}::timestamptz - interval '10 minutes' and n.created_at > ${now}::timestamptz - interval '3 days'
       and coalesce(p.email_notifications, true)
       and (n.resource_id is null or app.level_for(n.resource_id, n.user_id) >= 1)
     order by n.user_id, n.created_at`;
  const byUser = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) {
    if (r.types && r.types[r.type] === false) continue;
    if (inQuietHours(r.quietHours, r.timezone, now)) continue;
    byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  }
  let sent = 0;
  for (const [, items] of byUser) {
    await sys.begin(async (tx) => {
      const link = (l: string | null) => `${appUrl()}${l ?? '/inbox'}`;
      if (items.length === 1) {
        const n = items[0];
        await queueEmail(n.email, 'notification', { title: n.title, body: [n.body, n.count > 1 ? `(${n.count} updates)` : ''].filter(Boolean).join(' '), link: link(n.link) }, tx);
      } else {
        const body = items.map((n) => `• ${n.title}${n.count > 1 ? ` (${n.count})` : ''}\n  ${link(n.link)}`).join('\n');
        await queueEmail(items[0].email, 'notification', { title: `${items.length} updates waiting for you`, body, link: `${appUrl()}/inbox` }, tx);
      }
      await tx`update notifications set emailed_at = now() where id = any(${items.map((i) => i.id)})`;
      sent++;
    });
  }
  return sent;
}

/* ------------------------------------------------------------------------------------ digests */

/** Daily (or Monday-only weekly) summary from 07:00 in each person's own time zone, skipped when there is nothing to report. */
export async function sendDigests(now = new Date()) {
  const users = await sys<{ id: string; email: string; digest: 'daily' | 'weekly'; lastDigestAt: Date | null; timezone: string;
                           quietHours: { enabled?: boolean; start?: string; end?: string } | null }[]>`
    select u.id, u.email, p.digest, p.last_digest_at, coalesce(pr.timezone, 'Europe/Brussels') as timezone, p.quiet_hours
      from users u join user_preferences p on p.user_id = u.id left join profiles pr on pr.user_id = u.id
     where u.status = 'active' and p.digest in ('daily', 'weekly') and coalesce(p.email_notifications, true)`;
  let sent = 0;
  for (const u of users) {
    if (local(u.timezone, 'HH:mm', now) < '07:00' || inQuietHours(u.quietHours, u.timezone, now)) continue;
    const today = local(u.timezone, 'yyyy-MM-dd', now);
    if (u.lastDigestAt && local(u.timezone, 'yyyy-MM-dd', u.lastDigestAt) === today) continue;
    if (u.digest === 'weekly' && (local(u.timezone, 'i', now) !== '1' || (u.lastDigestAt && now.getTime() - u.lastDigestAt.getTime() < 6 * 86400_000))) continue;
    const since = u.lastDigestAt ?? new Date(now.getTime() - (u.digest === 'weekly' ? 7 : 1) * 86400_000);
    const notes = await sys<{ title: string; count: number }[]>`
      select n.title, n.count from notifications n
       where n.user_id = ${u.id} and n.read_at is null and n.updated_at > ${since}
         and (n.resource_id is null or app.level_for(n.resource_id, n.user_id) >= 1)
       order by n.updated_at desc limit 25`;
    const tasks = await sys<{ title: string; dueDate: string }[]>`
      select r.title, to_char(t.due_date, 'YYYY-MM-DD') as due_date from tasks t join resources r on r.id = t.resource_id
       where r.deleted_at is null and t.completed_at is null and t.due_date between current_date and current_date + 7
         and (t.responsible_id = ${u.id} or exists (select 1 from task_assignees a where a.task_id = t.resource_id and a.user_id = ${u.id}))
         and app.level_for(r.id, ${u.id}) >= 1
       order by t.due_date limit 15`;
    // Always record the run, so an empty day does not cause repeated checks or a late catch-up email.
    await sys.begin(async (tx) => {
      if (notes.length || tasks.length) {
        const items = [
          notes.length ? `Unread updates (${notes.length}${notes.length === 25 ? '+' : ''}):\n${notes.map((n) => `• ${n.title}${n.count > 1 ? ` (${n.count})` : ''}`).join('\n')}` : '',
          tasks.length ? `Your tasks due in the next 7 days:\n${tasks.map((t) => `• ${t.dueDate} — ${t.title}`).join('\n')}` : '',
        ].filter(Boolean).join('\n\n');
        await queueEmail(u.email, 'digest', { period: u.digest === 'weekly' ? 'weekly' : 'daily', items, link: `${appUrl()}/catch-up` }, tx);
        sent++;
      }
      await tx`update user_preferences set last_digest_at = ${now} where user_id = ${u.id}`;
    });
  }
  return sent;
}

/* ---------------------------------------------------------------------------------- reminders */

async function notifyAll(tx: Tx, userIds: string[], type: string, title: string, resourceId: string, link: string) {
  for (const id of new Set(userIds)) {
    await tx`select app.notify(${id}, ${type}, ${title}, null, ${resourceId}, ${link}, null)`;
    await tx`select pg_notify('sc_events', ${JSON.stringify({ t: 'notification', u: id })})`;
  }
}

/** Notifies the responsible person and assignees the day before an open task is due (again if the date changes). */
export async function taskReminders() {
  const due = await sys<{ id: string; title: string; people: string[] }[]>`
    select r.id, r.title, array_remove(array_append(array(select user_id from task_assignees a where a.task_id = t.resource_id), t.responsible_id), null) as people
      from tasks t join resources r on r.id = t.resource_id
     where r.deleted_at is null and t.completed_at is null
       and t.due_date = (now() at time zone 'Europe/Brussels')::date + 1
       and (t.reminder_sent_at is null or t.reminder_sent_at < (t.due_date - 2)::timestamptz)`;
  for (const t of due) await sys.begin(async (tx) => {
    await notifyAll(tx, t.people, 'task_due', `Due tomorrow: ${t.title}`, t.id, `/tasks/${t.id}`);
    await tx`update tasks set reminder_sent_at = now() where resource_id = ${t.id}`;
  });
  return due.length;
}

/** Reminds participants who have not declined, once, in the 24 hours before a scheduled meeting. */
export async function meetingReminders() {
  const soon = await sys<{ id: string; title: string; startsAt: Date; people: string[] }[]>`
    select r.id, r.title, m.starts_at, array(select user_id from meeting_participants p where p.meeting_id = m.resource_id and p.rsvp <> 'no') as people
      from meetings m join resources r on r.id = m.resource_id
     where r.deleted_at is null and m.meeting_status = 'scheduled' and m.meeting_type <> 'deadline'
       and m.starts_at > now() and m.starts_at <= now() + interval '24 hours'
       and (m.reminder_sent_at is null or m.reminder_sent_at < m.starts_at - interval '2 days')`;
  for (const m of soon) await sys.begin(async (tx) => {
    await notifyAll(tx, m.people, 'meeting', `Coming up: ${m.title}`, m.id, `/meetings/${m.id}`);
    await tx`update meetings set reminder_sent_at = now() where resource_id = ${m.id}`;
  });
  return soon.length;
}

/* ---------------------------------------------------------------------------- retention, purge */

/** Permanently deletes items that have been in the trash longer than the configured period, with their stored files. */
export async function purgeTrash() {
  const s = await getSettings();
  const days = Math.max(1, Number(s.retention.trashDays) || 30);
  const old = await sys<{ id: string; title: string; kind: string; groupId: string | null }[]>`
    select id, title, kind::text, owner_group_id as group_id from resources
     where deleted_at is not null and deleted_at < now() - make_interval(days => ${days})
       and not exists (select 1 from resources c where c.id <> resources.id and c.deleted_at is null and c.parent_id = resources.id)
     order by deleted_at limit 200`;
  let purged = 0;
  for (const r of old) {
    try {
      const keys = await sys.begin(async (tx) => {
        const ks = (await tx<{ storageKey: string }[]>`select storage_key from file_versions where resource_id = ${r.id}`).map((k) => k.storageKey);
        await tx`select app.audit('resource.purged', ${r.id}, ${r.groupId}, ${tx.json({ title: r.title, kind: r.kind } as never)}, null, null, false, null)`;
        await tx`delete from resources where id = ${r.id}`;
        return ks;
      });
      for (const k of keys) await deleteObject(k).catch(() => {});
      purged++;
    } catch (e) {
      console.warn('[worker] could not purge', r.id, (e as Error).message);
    }
  }
  return purged;
}

/**
 * Applies the retention periods from Admin → Data & privacy: old notifications are removed and
 * deactivated accounts are anonymised. Audit records are kept (append-only); they retain the name
 * recorded at the time, as documented in the privacy notice.
 */
export async function applyRetention() {
  const s = await getSettings();
  const notifDays = Math.max(7, Number(s.retention.notificationDays) || 180);
  const accountDays = Math.max(30, Number(s.retention.deactivatedAccountDays) || 365);
  const notes = await sys`delete from notifications where updated_at < now() - make_interval(days => ${notifDays})`;
  const users = await sys<{ id: string; avatarKey: string | null }[]>`
    select u.id, p.avatar_key from users u left join profiles p on p.user_id = u.id
     where u.status = 'deactivated' and u.anonymised_at is null and u.is_demo = false
       and u.deactivated_at < now() - make_interval(days => ${accountDays})`;
  for (const u of users) {
    await sys.begin(async (tx) => {
      await tx`update profiles set full_name = 'Former member', academic_title = null, avatar_key = null, country = null, discipline = null,
                 research_interests = '{}', expertise = '{}', skills = '{}', languages = '{}', responsibilities = null, orcid = null,
                 website = null, links = '[]', bio = null, available_for_collab = false, updated_at = now() where user_id = ${u.id}`;
      await tx`update users set email = ${`former-${u.id}@anonymised.invalid`}, password_hash = null, mfa_enabled = false, mfa_secret = null,
                 mfa_recovery_codes = null, anonymised_at = now() where id = ${u.id}`;
      await tx`delete from sessions where user_id = ${u.id}`;
      await tx`delete from auth_tokens where user_id = ${u.id}`;
      await tx`select app.audit('user.anonymised', null, null, null, ${tx.json({ userId: u.id, afterDays: accountDays } as never)}, null, true, null)`;
    });
    if (u.avatarKey) await deleteObject(u.avatarKey).catch(() => {});
  }
  return { notifications: notes.count, anonymised: users.length };
}

/** Removes expired sessions and sign-in links, expires stale invitations, and trims old job and rate-limit rows. */
export async function housekeeping() {
  await sys`delete from sessions where expires_at < now()
             or user_id in (select id from users where is_guest and guest_expires_at is not null and guest_expires_at <= now())`;
  await sys`delete from auth_tokens where expires_at < now() - interval '1 day'`;
  await sys`update invitations set status = 'expired' where status = 'pending' and expires_at < now()`;
  await sys`delete from rate_limits where window_start < now() - interval '1 day'`;
  await sys`delete from jobs where (done_at is not null and done_at < now() - interval '30 days') or (failed_at is not null and failed_at < now() - interval '90 days')`;
}
