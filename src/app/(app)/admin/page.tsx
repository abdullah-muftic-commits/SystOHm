import Link from 'next/link';
import { UserCheck, Users, MailOpen, HardDrive, Clock, AlertTriangle, ShieldCheck, ArrowRight, Activity, Inbox, Hourglass } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { sys } from '@/lib/db';
import { Card, CardHeader, Avatar, Badge, Notice } from '@/components/ui';
import { ActionButton } from '@/components/ui-client';
import { ago } from '@/lib/time';
import { cn } from '@/lib/utils';
import { setUserStatus } from './actions';
import { adminSections } from './sections';

const fmtBytes = (n: number) => (n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

export default async function AdminOverview() {
  const u = await requireMember();
  const manage = can(u, 'users.manage');
  // Aggregate figures only; read with the privileged connection after the layout's permission check.
  const [k] = await sys<{ active: number; pending: number; guests: number; guestsExpiring: number; invites: number; groups: number; bytes: number; emailQueued: number; emailFailed: number;
    jobsFailed: number; lastJob: Date | null; workerSeen: Date | null; workerRunning: boolean; requests: number; dbBytes: number; archival: boolean }[]>`
    select (select count(*)::int from users where status = 'active' and not is_guest) as active,
           (select count(*)::int from users where status = 'pending_approval') as pending,
           (select count(*)::int from users where is_guest and status = 'active' and (guest_expires_at is null or guest_expires_at > now())) as guests,
           (select count(*)::int from users where is_guest and status = 'active' and guest_expires_at between now() and now() + interval '14 days') as guests_expiring,
           (select count(*)::int from invitations where status = 'pending' and expires_at > now()) as invites,
           (select count(*)::int from groups where archived_at is null) as groups,
           (select coalesce(sum(size_bytes), 0)::float from file_versions) as bytes,
           (select count(*)::int from email_outbox where status = 'queued') as email_queued,
           (select count(*)::int from email_outbox where status = 'failed') as email_failed,
           (select count(*)::int from jobs where failed_at is not null and failed_at > now() - interval '7 days') as jobs_failed,
           (select max(done_at) from jobs) as last_job,
           (select seen_at from worker_status) as worker_seen,
           coalesce((select seen_at > now() - interval '5 minutes' from worker_status), false) as worker_running,
           (select count(*)::int from data_requests where status in ('open','in_progress')) as requests,
           pg_database_size(current_database())::float as db_bytes,
           coalesce((select (value->>'enabled')::boolean from platform_settings where key = 'archival_mode'), false) as archival`;
  const pending = manage ? await sys<{ id: string; email: string; fullName: string; createdAt: Date; institution: string | null; invitedBy: string | null }[]>`
    select u.id, u.email::text, p.full_name, u.created_at, inst.name as institution, (select app.display_name(i.invited_by) from invitations i where i.accepted_user_id = u.id limit 1) as invited_by
      from users u join profiles p on p.user_id = u.id left join institutions inst on inst.id = p.institution_id where u.status = 'pending_approval' order by u.created_at limit 10` : [];
  const changes = can(u, 'platform.configure') ? await sys<{ id: number; key: string; changedAt: Date; by: string | null }[]>`
    select id, key, changed_at, app.display_name(changed_by) as by from config_history order by id desc limit 6` : [];
  const sections = adminSections((p) => can(u, p)).filter((s) => s.key !== 'overview');

  const tiles = [
    { label: 'Active members', value: k.active, icon: Users, tone: 'text-primary', href: '/admin/users' },
    { label: 'Awaiting approval', value: k.pending, icon: UserCheck, tone: k.pending ? 'text-accent' : 'text-muted', href: '/admin/users?status=pending_approval' },
    { label: 'Pending invitations', value: k.invites, icon: MailOpen, tone: 'text-ochre', href: '/admin/users?tab=invitations' },
    { label: 'Active guests', value: k.guests, icon: Hourglass, tone: 'text-info', href: '/admin/users?status=guest', sub: k.guestsExpiring ? `${k.guestsExpiring} expire within 14 days` : undefined },
    { label: 'Files stored', value: fmtBytes(k.bytes), icon: HardDrive, tone: 'text-ink-2', href: '/admin/data', sub: `Database ${fmtBytes(k.dbBytes)}` },
    { label: 'Privacy requests', value: k.requests, icon: Inbox, tone: k.requests ? 'text-danger' : 'text-muted', href: '/admin/data#requests' },
  ];

  return (
    <div className="space-y-6">
      <h1 className="font-display text-3xl text-ink">Overview</h1>
      {k.archival && <Notice tone="warning" title="Read-only archival mode is on">Members can read and export, but nothing can be changed. Turn it off under Data &amp; privacy.</Notice>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((t, i) => (
          <Link key={t.label} href={t.href} className="group rounded-2xl border border-line bg-surface p-4 shadow-soft transition hover:border-line-strong hover:shadow-lift">
            <t.icon className={cn('mb-2 h-5 w-5 transition', t.tone)} />
            <div className="font-display text-2xl tabular-nums text-ink">{t.value}</div>
            <div className="text-xs text-muted">{t.label}</div>
            {t.sub && <div className="mt-1 text-[11px] text-accent">{t.sub}</div>}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
        {manage && (
          <Card>
            <CardHeader icon={<UserCheck className="text-accent" />} title="Accounts awaiting approval" subtitle="People who accepted an invitation. Approve them to give access, or deactivate the account." />
            {pending.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">Nobody is waiting. 🎉</p> : (
              <ul className="divide-y divide-line">{pending.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <Avatar id={p.id} name={p.fullName} size={34} />
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium text-ink">{p.fullName}</div>
                    <div className="truncate text-xs text-muted">{p.email}{p.institution ? ` · ${p.institution}` : ''} · {ago(p.createdAt)}{p.invitedBy ? ` · invited by ${p.invitedBy}` : ''}</div></div>
                  <ActionButton action={setUserStatus.bind(null, p.id, 'active')} variant="primary" size="xs">Approve</ActionButton>
                  <ActionButton action={setUserStatus.bind(null, p.id, 'deactivated')} variant="ghost" size="xs" confirm={`Deactivate the account of ${p.fullName}?`}>Decline</ActionButton>
                </li>
              ))}</ul>
            )}
          </Card>
        )}
        <Card>
          <CardHeader icon={<Activity className="text-primary" />} title="System health" />
          <ul className="space-y-2.5 px-5 pb-5 text-sm">
            <Health ok={k.workerRunning} label="Background worker" detail={k.workerRunning ? `running · ${k.lastJob ? `last job ${ago(k.lastJob)}` : 'no jobs yet'}` : k.workerSeen ? `not running, last seen ${ago(k.workerSeen)}` : 'not running'}
              hint="Emails, digests and reminders wait until it runs. In the demo, run “npm run demo”; on a server, start the worker service." />
            <Health ok={k.emailFailed === 0} label="Email delivery" detail={`${k.emailQueued} queued · ${k.emailFailed} failed`} href="/admin/email#outbox" />
            <Health ok={k.jobsFailed === 0} label="Jobs" detail={`${k.jobsFailed} failed in the last 7 days`} />
            {can(u, 'security.audit_view') && <li className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-success" /><Link href="/audit?verify=1" className="text-primary hover:underline">Verify the audit chain</Link></li>}
          </ul>
        </Card>
      </div>

      {changes.length > 0 && (
        <Card>
          <CardHeader icon={<Clock className="text-ochre" />} title="Recent configuration changes" action={<Link href="/admin/history" className="text-xs text-primary hover:underline">All changes</Link>} />
          <ul className="grid grid-cols-1 gap-1 px-4 pb-4 sm:grid-cols-2">{changes.map((c) => (
            <li key={c.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm"><Badge>{c.key.replace(/_/g, ' ')}</Badge><span className="truncate text-muted">{c.by ?? 'System'} · {ago(c.changedAt)}</span></li>
          ))}</ul>
        </Card>
      )}

      <section>
        <h2 className="mb-3 font-display text-xl text-ink">What you can change</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {sections.map((s, i) => (
            <Link key={s.key} href={s.href} className="group flex items-center gap-3 rounded-xl border border-line bg-surface p-4 transition hover:border-accent/40 hover:bg-accent-soft/40">
              <div className="min-w-0 flex-1"><div className="font-medium text-ink">{s.label}</div><div className="text-xs text-muted">{s.hint}</div></div>
              <ArrowRight className="h-4 w-4 text-muted transition group-hover:translate-x-1 group-hover:text-accent" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

function Health({ ok, label, detail, hint, href }: { ok: boolean; label: string; detail: string; hint?: string; href?: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-success" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ochre" />}
      <span><span className="font-medium text-ink">{href ? <Link href={href} className="hover:underline">{label}</Link> : label}</span> <span className="text-muted">· {detail}</span>
        {!ok && hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </li>
  );
}
