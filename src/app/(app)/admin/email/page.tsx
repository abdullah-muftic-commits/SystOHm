import { Mail, Send } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { getSettings, SETTING_DEFAULTS } from '@/lib/settings';
import { Card, CardHeader, Badge, EmptyState, Notice } from '@/components/ui';
import { ago } from '@/lib/time';
import { TemplateEditor } from './client';

export default async function AdminEmail() {
  const u = await requireMember();
  const cfg = can(u, 'platform.configure'), health = can(u, 'system.health') || cfg;
  if (!cfg && !health) return <EmptyState title="Not available" />;
  const s = await getSettings();
  const outbox = health ? await sys<{ id: string; toEmail: string; subject: string; kind: string; status: string; error: string | null; createdAt: Date; sentAt: Date | null }[]>`
    select id, to_email::text, subject, kind, status, error, created_at, sent_at from email_outbox order by created_at desc limit 40` : [];
  const smtp = !!process.env.SMTP_HOST;
  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl font-semibold text-ink">Email &amp; notifications</h1>
      {!smtp && <Notice tone="info" title="Email is captured, not sent">No SMTP server is configured (SMTP_HOST), so outgoing emails are kept in the outbox below instead of being delivered. See the deployment guide.</Notice>}
      {cfg && (
        <Card><CardHeader icon={<Mail className="text-accent" />} title="Email templates" subtitle="Wording of every automatic email. Placeholders in {{double braces}} are filled in when the email is sent." />
          <div className="px-5 pb-5"><TemplateEditor templates={s.email_templates} defaults={SETTING_DEFAULTS.email_templates} /></div></Card>
      )}
      <Card>
        <CardHeader title="Notification defaults" subtitle="Members choose their own channels, digests and quiet hours in Settings → Notifications. These rules always apply:" />
        <ul className="list-inside list-disc space-y-1 px-5 pb-5 text-sm text-ink-2">
          <li>Related notifications are combined (for example several comments on one document) instead of one email per change.</li>
          <li>Quiet hours delay email and browser notifications; urgent announcements are still shown in the app.</li>
          <li>Digests are sent daily or weekly by the background worker and skip people with nothing new.</li>
        </ul>
      </Card>
      {health && (
        <Card id="outbox">
          <CardHeader icon={<Send className="text-primary" />} title="Outbox" subtitle="The 40 most recent emails. Content is visible to administrators only for troubleshooting." />
          {outbox.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No emails yet.</p> : (
            <ul className="divide-y divide-line">{outbox.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
                <Badge tone={m.status === 'sent' ? 'success' : m.status === 'failed' ? 'danger' : m.status === 'captured' ? 'info' : 'ochre'}>{m.status}</Badge>
                <span className="min-w-0 flex-1 truncate"><span className="text-ink">{m.subject}</span> <span className="text-muted">→ {m.toEmail}</span></span>
                <span className="text-xs text-muted">{m.kind} · {ago(m.sentAt ?? m.createdAt)}</span>
                {m.error && <span className="basis-full text-xs text-danger">{m.error}</span>}
              </li>
            ))}</ul>
          )}
        </Card>
      )}
    </div>
  );
}
