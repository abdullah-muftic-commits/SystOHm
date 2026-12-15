import 'server-only';
import type { Tx } from './db';
import { sys } from './db';
import { SETTING_DEFAULTS, getSettings } from './settings';

/** Fill {{placeholders}} in an administrator-editable email template. */
export function renderTemplate(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
}

/** Queue an email; the background worker delivers it via SMTP (or captures it in the outbox when SMTP is not configured). */
export async function queueEmail(to: string, templateKey: keyof typeof SETTING_DEFAULTS.email_templates | string, vars: Record<string, string>, tx?: Tx) {
  const s = await getSettings();
  const tpl = s.email_templates[templateKey] ?? SETTING_DEFAULTS.email_templates.notification;
  const all = { platform: s.branding.platformName, action: s.branding.actionName, ...vars };
  const subject = renderTemplate(tpl.subject, all).slice(0, 250);
  const text = renderTemplate(tpl.body, all);
  const db = tx ?? sys;
  const [row] = await db<{ id: string }[]>`insert into email_outbox(to_email, subject, text_body, kind) values (${to}, ${subject}, ${text}, ${templateKey}) returning id`;
  await db`insert into jobs(kind, payload) values ('send_email', ${db.json({ id: row.id } as never)})`;
  return row.id;
}
