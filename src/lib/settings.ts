import { DEFAULT_TYPEFACE } from './typefaces';
import 'server-only';
import { cache } from 'react';
import { sys, type Tx } from './db';

/** Defaults for every no-code configurable setting. Stored values override these key by key. */
export const SETTING_DEFAULTS = {
  branding: {
    platformName: 'SystOHm Connect',
    actionName: 'COST Action CA25122 – Systems Thinking for One Health implementation (SystOHm)',
    tagline: 'Collaboration and knowledge workspace',
    primaryColor: '#0F766E',
    accentColor: '#A13D22',
    logoText: 'S',
    typeface: DEFAULT_TYPEFACE as string,
    logoDataUrl: null as string | null,
  },
  modules: {
    messages: true, hub: true, repository: true, documents: true, tasks: true, calendar: true, decisions: true,
    deliverables: true, directory: true, maps: true, pages: true, databases: true, coordination: true, contributions: true, assistant: false,
  } as Record<string, boolean>,
  navigation: {
    items: ['home', 'catchup', 'messages', 'hub', 'calendar', 'tasks', 'repository', 'decisions', 'deliverables', 'maps', 'pages', 'databases', 'directory'],
  },
  repository_categories: {
    items: [
      'Literature and references', 'Research protocols', 'Methodological frameworks', 'Systems thinking tools',
      'Research datasets', 'Survey instruments', 'Meeting documentation', 'Manuscripts', 'Training materials',
      'Policy documents', 'COST administrative resources', 'Deliverables and reports',
    ],
  },
  metadata_fields: { items: [] as { key: string; label: string; type: 'text' | 'date' | 'select' | 'url'; options?: string[] }[] },
  task_statuses: {
    items: [
      { key: 'proposed', label: 'Proposed', color: '#9A8F80' },
      { key: 'planned', label: 'Planned', color: '#6B8BA4' },
      { key: 'in_progress', label: 'In progress', color: '#C8643B' },
      { key: 'awaiting_input', label: 'Awaiting input', color: '#B98A23' },
      { key: 'under_review', label: 'Under review', color: '#7A5A9A' },
      { key: 'completed', label: 'Completed', color: '#3F7D57' },
      { key: 'on_hold', label: 'On hold', color: '#8A8178' },
    ],
  },
  task_priorities: { items: [{ key: 'low', label: 'Low' }, { key: 'normal', label: 'Normal' }, { key: 'high', label: 'High' }, { key: 'urgent', label: 'Urgent' }] },
  approval_workflow: { requireReviewBeforeApproval: true, approvers: 'group_leaders' },
  registration: { requireApproval: true, allowedEmailDomains: [] as string[], allowSelfRegistration: false, institutionalEmailHint: true },
  storage: { maxUploadMb: 100, quotaGb: 200, blockedExtensions: ['exe', 'bat', 'cmd', 'com', 'scr', 'js', 'vbs', 'msi', 'dll', 'ps1', 'jar', 'sh'] },
  retention: { trashDays: 30, deactivatedAccountDays: 365, auditYears: 10, notificationDays: 180 },
  email_templates: {
    invitation: { subject: 'You are invited to {{platform}}', body: '{{inviter}} has invited you to join {{platform}}, the collaboration workspace of {{action}}.\n\n{{message}}\n\nAccept the invitation: {{link}}\n\nThis link expires on {{expires}}.' },
    magic_link: { subject: 'Your sign-in link for {{platform}}', body: 'Use this link to sign in. It expires in 15 minutes and can be used once.\n\n{{link}}\n\nIf you did not request it, you can ignore this email.' },
    digest: { subject: '{{platform}} — your {{period}} summary', body: 'Here is what happened while you were away.\n\n{{items}}\n\nOpen {{platform}}: {{link}}' },
    notification: { subject: '{{title}}', body: '{{body}}\n\n{{link}}' },
    announcement: { subject: '[{{platform}}] {{title}}', body: '{{body}}\n\nRead it in {{platform}}: {{link}}' },
  } as Record<string, { subject: string; body: string }>,
  archival_mode: { enabled: false },
  ai: { enabled: false, provider: 'none', endpoint: '', model: '', dataProtectionConfirmed: false, maxClassification: 'internal' } as { enabled: boolean; provider: string; endpoint: string; model: string; dataProtectionConfirmed: boolean; maxClassification: string; confirmedBy?: string | null; confirmedAt?: string | null },
  sso: { enabled: false, issuer: '', clientId: '', label: 'Institutional sign-in' },
  pages: {
    privacyNotice: `## Who is responsible

**Data controller:** _[To be completed by the Action's organisers — name and contact details of the organisation or person responsible for this platform.]_

**Contact for data protection questions:** _[e-mail address]_

SystOHm Connect is the internal collaboration workspace of COST Action CA25122 (SystOHm). It is not operated by the COST Association, and it is not the official e-COST system.

## What we process and why

| Data | Purpose | Legal basis (to be confirmed by the controller) |
|---|---|---|
| Name, e-mail, institution, country, role in the Action | Account, membership of Working Groups, directory | Legitimate interest in coordinating the Action / performance of the network's tasks |
| Optional profile fields (expertise, bio, ORCID, links) | Helping members find each other | Consent — you can remove them at any time |
| Content you create (messages, documents, comments, tasks) | Collaboration | Legitimate interest |
| Sign-in records, IP address, browser, audit entries | Security and accountability | Legitimate interest / legal obligations |

We do **not** use your data for advertising, sell it, or profile private behaviour unrelated to the platform. Contribution records are kept to give fair credit, never to rank people.

## Who can see your data

Visibility follows the permissions set in the platform. You choose who sees optional profile fields (Settings → Profile). Administrators can see account data needed to run the platform; their actions are recorded in the audit trail.

## Third parties

E-mail delivery, file storage and hosting providers act as processors. _[List them here, with their locations and the transfer safeguards used.]_ The optional AI assistant is switched off unless an administrator enables it with a provider covered by appropriate data protection arrangements.

## How long we keep it

Deleted items stay in the bin for {{trashDays}} days. Deactivated accounts are anonymised after {{deactivatedAccountDays}} days. Audit records are kept for {{auditYears}} years. Notifications are removed after {{notificationDays}} days. At the end of the Action, data is archived or deleted according to the archival plan.

## Your rights

You can download your data at any time (Settings → Privacy & data) and ask for correction, restriction or deletion there. Where legal or accountability obligations require us to keep a record (for example, decisions or the audit trail), we will explain why. You may also lodge a complaint with your data protection authority.

_Technical safeguards in this software support data protection; they do not, on their own, make any deployment compliant with the GDPR. The controller remains responsible for completing this notice and the related records._`,
    helpIntro: '',
    guestWelcome: 'Welcome. You have been given access to specific items only. If something you expected is missing, ask the person who invited you.',
  },
  dashboards: { coordinationWidgets: ['groups', 'stuck', 'deadlines', 'requests', 'reviews', 'meetings', 'decisions', 'updates'], homeDefault: [] as string[] },
};

export type SettingKey = keyof typeof SETTING_DEFAULTS;
export type Settings = typeof SETTING_DEFAULTS;

export const getSettings = cache(async (): Promise<Settings> => {
  const rows = await sys<{ key: string; value: unknown }[]>`select key, value from platform_settings`;
  const out = structuredClone(SETTING_DEFAULTS) as Record<string, unknown>;
  for (const r of rows) {
    const def = out[r.key];
    out[r.key] = def && typeof def === 'object' && !Array.isArray(def) && r.value && typeof r.value === 'object'
      ? { ...(def as object), ...(r.value as object) } : r.value;
  }
  return out as Settings;
});

/** Saves a setting, recording the previous configuration for audit and restoration. */
export async function saveSetting(tx: Tx, key: SettingKey, value: unknown, userId: string) {
  const [prev] = await tx<{ value: unknown }[]>`select value from platform_settings where key = ${key}`;
  await tx`insert into platform_settings(key, value, updated_by) values (${key}, ${tx.json(value as never)}, ${userId})
           on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`;
  await tx`insert into config_history(key, old_value, new_value, changed_by)
           values (${key}, ${prev ? tx.json(prev.value as never) : null}, ${tx.json(value as never)}, ${userId})`;
  await tx`select set_config('app.user_id', ${userId}, true)`;
  await tx`select app.audit('config.changed', null, null, ${prev ? tx.json({ key, value: prev.value } as never) : null}, ${tx.json({ key, value } as never)}, null, true, null)`;
}
