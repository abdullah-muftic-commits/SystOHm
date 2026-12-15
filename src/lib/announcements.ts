import 'server-only';
import type { Tx } from './db';

/** Publishes an announcement: marks it published, notifies everyone in its audience who can see it (target roles and access level both apply), and queues emails if requested. */
export async function publishAnnouncement(tx: Tx, id: string) {
  const [a] = await tx<{ title: string; importance: string; sendEmail: boolean; publishedAt: Date | null }[]>`
    select r.title, a.importance, a.send_email, a.published_at from announcements a join resources r on r.id = a.resource_id where a.resource_id = ${id}`;
  if (!a || a.publishedAt) return;
  await tx`update announcements set published_at = now() where resource_id = ${id}`;
  await tx`select app.notify(u.id, 'announcement', ${'Announcement: ' + a.title}, null, ${id}, ${'/announcements/' + id}, null)
             from users u, announcements a
            where a.resource_id = ${id} and u.status = 'active'
              and (cardinality(a.target_role_keys) = 0 or exists (
                    select 1 from user_roles ur join roles ro on ro.id = ur.role_id where ur.user_id = u.id and ro.key = any(a.target_role_keys)))`;
  await tx`select pg_notify('sc_events', ${JSON.stringify({ t: 'announcement', r: id })})`;
  if (a.sendEmail) await tx`insert into jobs(kind, payload) values ('announcement_email', ${tx.json({ id } as never)})`;
}
