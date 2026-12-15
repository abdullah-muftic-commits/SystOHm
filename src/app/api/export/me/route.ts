import { ZipArchive } from 'archiver';
import { PassThrough, Readable } from 'node:stream';
import { getCurrentUser } from '@/lib/auth';
import { asUser, sys } from '@/lib/db';
import { audit } from '@/lib/events';
import { jsonToMarkdown } from '@/lib/editor/convert';

export const dynamic = 'force-dynamic';

/**
 * Personal data export (right of access / portability). Contains the requester's own records.
 * Content written jointly with others (documents) is included only where the requester can still open it,
 * so the export never discloses material they are no longer authorised to see.
 */
export async function GET() {
  const u = await getCurrentUser();
  if (!u) return new Response('Unauthorized', { status: 401 });
  const own = async () => {
    const [account] = await sys`select id, email::text, status, is_guest, guest_expires_at, mfa_enabled, created_at, approved_at, last_seen_at from users where id = ${u.id}`;
    const [profile] = await sys`select p.*, i.name as institution from profiles p left join institutions i on i.id = p.institution_id where p.user_id = ${u.id}`;
    if (profile) delete (profile as Record<string, unknown>).searchVector;
    const [preferences] = await sys`select theme, email_notifications, browser_notifications, digest, quiet_hours, notification_types, home_layout from user_preferences where user_id = ${u.id}`;
    const memberships = await sys`select g.code, g.name, m.role::text, m.responsibilities, m.joined_at from group_memberships m join groups g on g.id = m.group_id where m.user_id = ${u.id}`;
    const roles = await sys`select r.key, r.name, g.code as group_code, ur.expires_at from user_roles ur join roles r on r.id = ur.role_id left join groups g on g.id = ur.group_id where ur.user_id = ${u.id}`;
    const sessions = await sys`select created_at, last_used_at, expires_at, ip, user_agent, revoked_at from sessions where user_id = ${u.id} order by created_at desc`;
    const messages = await sys`select m.id, r.title as channel, m.body, m.created_at, m.edited_at, m.deleted_at from messages m join resources r on r.id = m.channel_id where m.author_id = ${u.id} order by m.created_at`;
    const comments = await sys`select c.id, r.title as on_item, c.body, c.created_at, c.deleted_at from comments c join resources r on r.id = c.resource_id where c.created_by = ${u.id} order by c.created_at`;
    const notifications = await sys`select type, title, created_at, read_at from notifications where user_id = ${u.id} order by created_at desc limit 2000`;
    const dataRequests = await sys`select request_type, details, status, created_at, handled_at, resolution from data_requests where user_id = ${u.id}`;
    const auditAboutMe = await sys`select occurred_at, event_type, resource_title, ip from audit_log where actor_id = ${u.id} order by id`;
    return { account, profile, preferences, memberships, roles, sessions, messages, comments, notifications, dataRequests, auditAboutMe };
  };
  const visible = () => asUser(u.id, async (tx) => {
    const docs = await tx<{ id: string; title: string; contentJson: unknown; createdAt: Date; updatedAt: Date }[]>`
      select r.id, r.title, d.content_json, r.created_at, r.updated_at from documents d join resources r on r.id = d.resource_id
       where r.deleted_at is null and (r.created_by = ${u.id} or exists (select 1 from document_contributors c where c.resource_id = r.id and c.user_id = ${u.id}))`;
    const tasks = await tx`select r.title, t.task_status, t.due_date, t.completed_at from tasks t join resources r on r.id = t.resource_id
                             where r.deleted_at is null and (t.responsible_id = ${u.id} or r.created_by = ${u.id} or exists (select 1 from task_assignees a where a.task_id = r.id and a.user_id = ${u.id}))`;
    const credits = await tx`select r.title, r.kind::text, c.credit_role, c.note, c.recorded_at from contribution_credits c join resources r on r.id = c.resource_id where c.user_id = ${u.id}`;
    const votes = await tx`select r.title, v.vote, v.comment, v.voted_at from decision_votes v join resources r on r.id = v.decision_id where v.user_id = ${u.id}`;
    await audit(tx, 'privacy.data_exported', { security: true, new: { documents: docs.length } });
    return { docs, tasks, credits, votes };
  });
  const [a, b] = await Promise.all([own(), visible()]);

  const pass = new PassThrough();
  const zip = new ZipArchive({ zlib: { level: 9 } });
  zip.pipe(pass);
  const j = (v: unknown) => JSON.stringify(v, null, 2);
  zip.append(`SystOHm Connect — personal data export
Generated: ${new Date().toISOString()}
Account: ${u.name}

Files
- account.json, profile.json, preferences.json: your account and profile as stored
- memberships.json, roles.json: your groups and roles
- sessions.json: sign-in sessions (dates, IP address, browser)
- messages.json, comments.json: text you wrote (including items you later deleted, which are kept for the audit period)
- documents/: documents you created or edited that you can still open, as Markdown
- tasks.json, contributions.json, votes.json, notifications.json, data-requests.json
- activity-log.json: audit entries for actions you performed

Documents written jointly with others are included only if you still have access to them.
To ask for correction, restriction or deletion, use Settings → Privacy & data.
`, { name: 'README.txt' });
  for (const [k, v] of Object.entries({ account: a.account, profile: a.profile, preferences: a.preferences, memberships: a.memberships, roles: a.roles, sessions: a.sessions, messages: a.messages,
    comments: a.comments, notifications: a.notifications, 'data-requests': a.dataRequests, 'activity-log': a.auditAboutMe, tasks: b.tasks, contributions: b.credits, votes: b.votes })) zip.append(j(v), { name: `${k}.json` });
  const used = new Set<string>();
  for (const d of b.docs) {
    let name = d.title.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 80) || d.id;
    while (used.has(name)) name += '_';
    used.add(name);
    zip.append(`# ${d.title}\n\n${d.contentJson ? jsonToMarkdown(d.contentJson) : ''}\n`, { name: `documents/${name}.md` });
  }
  void zip.finalize();
  return new Response(Readable.toWeb(pass) as ReadableStream, {
    headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="systohm-my-data-${new Date().toISOString().slice(0, 10)}.zip"`, 'cache-control': 'no-store' },
  });
}
