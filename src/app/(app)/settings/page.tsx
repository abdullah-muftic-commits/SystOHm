import { BrowserNotifyCheckbox } from '@/components/browser-notify';
import Link from 'next/link';
import { requireUser } from '@/lib/auth';
import { asUser, sys } from '@/lib/db';
import { COMMON_TIMEZONES, fmtDateTime, ago } from '@/lib/time';
import { PageHeader, Card, CardHeader, Field, Input, Textarea, Select, Checkbox, Tabs, Notice, Badge } from '@/components/ui';
import { ActionForm, SubmitButton, ActionButton } from '@/components/ui-client';
import { updateProfile, updateNotifications, changePassword, revokeSession, createDataRequest } from './actions';
import { MfaSetup } from './mfa';

export const metadata = { title: 'Settings' };

const VIS = [['members', 'All Action members'], ['groups', 'People in my groups'], ['private', 'Only me']] as const;

export default async function Settings({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const u = await requireUser();
  const tab = (await searchParams).tab ?? 'profile';
  const [p] = await asUser(u.id, (tx) => tx<Record<string, any>[]>`
    select p.*, i.name as institution_name from profiles p left join institutions i on i.id = p.institution_id where p.user_id = ${u.id}`);
  const [prefs] = await asUser(u.id, (tx) => tx<Record<string, any>[]>`select * from user_preferences where user_id = ${u.id}`);
  const sessions = await sys<{ id: string; createdAt: Date; lastUsedAt: Date; ip: string | null; userAgent: string | null }[]>`
    select id, created_at, last_used_at, ip, user_agent from sessions where user_id = ${u.id} and revoked_at is null and expires_at > now() order by last_used_at desc`;
  const requests = await asUser(u.id, (tx) => tx<{ id: string; requestType: string; status: string; createdAt: Date; resolution: string | null }[]>`
    select id, request_type, status, created_at, resolution from data_requests where user_id = ${u.id} order by created_at desc`);
  const vis = (p.fieldVisibility ?? {}) as Record<string, string>;
  const links = (p.links ?? []) as { label: string; url: string }[];
  const types = (prefs.notificationTypes ?? {}) as Record<string, boolean>;
  const VisSel = ({ f }: { f: string }) => (
    <Select name={`vis_${f}`} defaultValue={vis[f] ?? 'members'} className="h-8 w-auto text-xs" aria-label={`Who can see ${f}`}>
      {VIS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </Select>
  );
  return (
    <div className="max-w-4xl">
      <PageHeader title="Settings" subtitle="Your profile, notifications, security and personal data." />
      <Tabs active={tab} items={[
        { key: 'profile', href: '/settings', label: 'Profile' }, { key: 'notifications', href: '/settings?tab=notifications', label: 'Notifications' },
        { key: 'security', href: '/settings?tab=security', label: 'Security' }, { key: 'privacy', href: '/settings?tab=privacy', label: 'Privacy & data' },
      ]} />

      {tab === 'profile' && (
        <ActionForm action={updateProfile} className="space-y-6">
          <Card className="p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[120px_1fr]">
              <Field label="Title"><Input name="academic_title" defaultValue={p.academicTitle ?? ''} placeholder="Dr., Prof." /></Field>
              <Field label="Full name" required><Input name="full_name" defaultValue={p.fullName} required /></Field>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Institution"><Input name="institution" defaultValue={p.institutionName ?? ''} /></Field>
              <Field label="Country"><Input name="country" defaultValue={p.country ?? ''} /></Field>
              <Field label="Academic discipline"><Input name="discipline" defaultValue={p.discipline ?? ''} placeholder="e.g. Veterinary epidemiology" /></Field>
              <Field label="Time zone" hint="Meetings and timestamps are shown in this time zone.">
                <Select name="timezone" defaultValue={p.timezone}>{[...new Set([p.timezone, ...COMMON_TIMEZONES])].map((t) => <option key={t}>{t}</option>)}</Select>
              </Field>
            </div>
            <div className="mt-4 grid gap-4">
              <Field label="Areas of expertise" hint="Comma-separated. Used by the expertise directory, e.g. Epidemiology, Participatory modelling."><Input name="expertise" defaultValue={(p.expertise ?? []).join(', ')} /></Field>
              <Field label="Research interests" hint="Comma-separated."><Input name="research_interests" defaultValue={(p.researchInterests ?? []).join(', ')} /></Field>
              <Field label="Methods & technical skills" hint="Comma-separated, e.g. R, Vensim, NVivo."><Input name="skills" defaultValue={(p.skills ?? []).join(', ')} /></Field>
              <Field label="Action-specific responsibilities"><Input value={p.responsibilities ?? '—'} disabled /></Field>
              <Checkbox name="available_for_collab" defaultChecked={p.availableForCollab} label="I am open to new collaborations" hint="Shown in the directory so colleagues can find you." />
            </div>
          </Card>
          <Card className="p-6">
            <h2 className="font-medium">Optional details and who can see them</h2>
            <p className="mt-1 text-sm text-muted">Guests and external collaborators never see the member directory.</p>
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap items-end gap-3"><Field label="Email address" className="flex-1"><Input value={u.email} disabled /></Field><VisSel f="email" /></div>
              <div className="flex flex-wrap items-end gap-3"><Field label="ORCID iD" className="flex-1"><Input name="orcid" defaultValue={p.orcid ?? ''} placeholder="0000-0000-0000-0000" /></Field><VisSel f="orcid" /></div>
              <div className="flex flex-wrap items-end gap-3"><Field label="Institutional website" className="flex-1"><Input name="website" type="url" defaultValue={p.website ?? ''} placeholder="https://" /></Field><VisSel f="website" /></div>
              <div className="flex flex-wrap items-end gap-3"><Field label="Languages" className="flex-1"><Input name="languages" defaultValue={(p.languages ?? []).join(', ')} /></Field><VisSel f="languages" /></div>
              <div>
                <div className="flex items-center justify-between"><span className="text-sm font-medium text-ink-2">Professional profile links</span><VisSel f="links" /></div>
                {[1, 2, 3].map((i) => (
                  <div key={i} className="mt-2 grid grid-cols-[1fr_2fr] gap-2">
                    <Input name={`link_label_${i}`} defaultValue={links[i - 1]?.label ?? ''} placeholder="Label (e.g. Google Scholar)" aria-label={`Link ${i} label`} />
                    <Input name={`link_url_${i}`} defaultValue={links[i - 1]?.url ?? ''} placeholder="https://" aria-label={`Link ${i} URL`} />
                  </div>
                ))}
              </div>
              <div><div className="flex items-center justify-between"><label htmlFor="profile-bio" className="text-sm font-medium text-ink-2">Short biography</label><VisSel f="bio" /></div>
                <Textarea id="profile-bio" name="bio" className="mt-2" defaultValue={p.bio ?? ''} maxLength={3000} /></div>
            </div>
          </Card>
          <div className="flex justify-end"><SubmitButton>Save profile</SubmitButton></div>
        </ActionForm>
      )}

      {tab === 'notifications' && (
        <ActionForm action={updateNotifications}>
          <Card className="space-y-5 p-6">
            <Checkbox name="email" defaultChecked={prefs.emailNotifications} label="Email me about important items" hint="Mentions, assignments, review requests and important announcements. Related updates are combined into one email." />
            <BrowserNotifyCheckbox defaultChecked={prefs.browserNotifications} />
            <Field label="Summary email"><Select name="digest" defaultValue={prefs.digest}><option value="daily">Daily summary</option><option value="weekly">Weekly summary (Mondays)</option><option value="off">No summary emails</option></Select></Field>
            <div className="rounded-xl border border-line p-4">
              <Checkbox name="quiet" defaultChecked={prefs.quietHours?.enabled} label="Quiet hours" hint="No emails are sent during quiet hours (in your time zone); they are delivered afterwards." />
              <div className="mt-3 flex gap-3"><Field label="From"><Input type="time" name="quiet_start" defaultValue={prefs.quietHours?.start ?? '20:00'} /></Field><Field label="Until"><Input type="time" name="quiet_end" defaultValue={prefs.quietHours?.end ?? '08:00'} /></Field></div>
            </div>
            <div>
              <h3 className="text-sm font-medium">Notify me about</h3>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[['mention', 'Mentions of me'], ['task_assigned', 'Tasks assigned to me'], ['task_due', 'Approaching deadlines'], ['review_request', 'Review requests'], ['announcement', 'Announcements'],
                  ['collab_request', 'Collaboration requests'], ['meeting', 'Meeting invitations and reminders'], ['comment', 'Comments on my items'], ['decision', 'Decisions and votes'],
                  ['message', 'Replies in threads I follow'], ['dm', 'Direct messages']].map(([k, l]) => <Checkbox key={k} name={`type_${k}`} defaultChecked={types[k] ?? true} label={l} />)}
              </div>
            </div>
            <p className="text-xs text-muted">Follow individual documents, projects or groups with the “Follow” button on each page.</p>
            <div className="flex justify-end"><SubmitButton>Save preferences</SubmitButton></div>
          </Card>
        </ActionForm>
      )}

      {tab === 'security' && (
        <div className="space-y-5">
          <Card><CardHeader title="Two-step verification (optional)" subtitle="Adds a code from an authenticator app when signing in with a password or email link." />
            <div className="px-5 pb-5"><MfaSetup enabled={u.mfaEnabled} /></div></Card>
          <Card><CardHeader title="Password" subtitle="You can always sign in with an emailed link instead." />
            <ActionForm action={changePassword} resetOnSuccess className="grid grid-cols-1 gap-3 px-5 pb-5 sm:grid-cols-3">
              <Field label="Current password"><Input type="password" name="current" autoComplete="current-password" /></Field>
              <Field label="New password"><Input type="password" name="new" autoComplete="new-password" required /></Field>
              <Field label="Repeat new password"><Input type="password" name="confirm" autoComplete="new-password" required /></Field>
              <div className="sm:col-span-3 flex justify-end"><SubmitButton>Change password</SubmitButton></div>
            </ActionForm></Card>
          <Card><CardHeader title="Active sessions" />
            <ul className="divide-y divide-line px-5 pb-3">
              {sessions.map((s) => (
                <li key={s.id} className="flex items-center gap-3 py-3 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate text-ink">{s.userAgent ?? 'Unknown device'}</span>
                    <span className="text-xs text-muted">Signed in {fmtDateTime(s.createdAt, u.timezone)} · last active {ago(s.lastUsedAt)}{s.ip ? ` · ${s.ip}` : ''}</span></span>
                  {s.id === u.sessionId ? <Badge tone="success">This device</Badge> : <ActionButton action={revokeSession.bind(null, s.id)} size="xs" variant="danger-ghost">Sign out</ActionButton>}
                </li>
              ))}
            </ul></Card>
        </div>
      )}

      {tab === 'privacy' && (
        <div className="space-y-5">
          <Notice tone="info" title="Your data">
            SystOHm Connect stores the profile information you provide, the content you create and a record of significant actions (the audit trail) needed for transparency and continuity.
            It does not track private behaviour unrelated to platform operation. Read the <Link href="/privacy">privacy notice</Link>.
          </Notice>
          <Card><CardHeader title="Download my data" subtitle="A ZIP archive with your profile, memberships, your messages, documents you created, tasks and your contribution record (JSON and Markdown)." />
            <div className="px-5 pb-5"><a href="/api/export/me" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-fg">Download my data</a></div></Card>
          <Card><CardHeader title="Request correction, restriction or deletion" subtitle="Requests are handled by the platform administrators under the Action's data protection arrangements." />
            <ActionForm action={createDataRequest} resetOnSuccess className="space-y-3 px-5 pb-5">
              <Field label="Request"><Select name="type"><option value="rectification">Correct my data</option><option value="restriction">Restrict processing</option><option value="deletion">Delete my account and personal data</option></Select></Field>
              <Field label="Details"><Textarea name="details" placeholder="Describe what you would like us to do." /></Field>
              <SubmitButton variant="secondary">Send request</SubmitButton>
            </ActionForm>
            {requests.length > 0 && <ul className="border-t border-line px-5 py-3 text-sm">{requests.map((r) => <li key={r.id} className="flex justify-between py-1"><span>{r.requestType} · {ago(r.createdAt)}</span><Badge tone={r.status === 'completed' ? 'success' : 'ochre'}>{r.status}</Badge></li>)}</ul>}
          </Card>
        </div>
      )}
    </div>
  );
}
