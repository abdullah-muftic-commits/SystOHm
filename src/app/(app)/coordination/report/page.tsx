import Link from 'next/link';
import { FileBarChart, Download, ChevronLeft, ChevronRight, AlertTriangle, CheckCircle2, CalendarDays, Gavel, FileCheck2, GitPullRequestArrow, MessageSquare, ShieldCheck } from 'lucide-react';
import { requireMember, can } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { loadReport, reportRange } from '@/lib/coordination';
import { audit } from '@/lib/events';
import { Card, PageHeader, GroupTag, Badge, Progress, EmptyState, btn } from '@/components/ui';
import { ActivityFeed } from '@/components/items';
import { PrintButton } from './print-button';
import { cn } from '@/lib/utils';
import { fmtDateTime } from '@/lib/time';

export const metadata = { title: 'Coordination report' };
const DAY = 86_400_000;

export default async function ReportPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const u = await requireMember();
  if (!can(u, 'coordination.reports')) {
    return <div className="mx-auto max-w-2xl pt-10"><EmptyState icon={<ShieldCheck className="h-8 w-8" />} title="Reports are for authorised coordinators">Ask a platform administrator if you need them for your role.</EmptyState></div>;
  }
  const type = ['weekly', 'monthly', 'period'].includes(sp.type ?? '') ? sp.type! : 'weekly';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(sp.at ?? '') ? new Date(`${sp.at}T12:00:00Z`) : new Date();
  const d = await asUser(u.id, async (tx) => {
    const periods = await tx<{ code: string; name: string; startsOn: Date; endsOn: Date }[]>`select code, name, starts_on, ends_on from grant_periods order by starts_on`;
    const range = reportRange(type, periods, sp.period, anchor);
    const data = await loadReport(tx, range.from, range.to);
    await audit(tx, 'coordination.report_viewed', { new: { type: range.type, from: range.from, to: range.to } });
    return { periods, range, ...data };
  });
  const { range } = d;
  const shift = (n: number) => {
    const base = type === 'monthly' ? new Date(Date.UTC(range.from.getUTCFullYear(), range.from.getUTCMonth() + n, 15)) : new Date(range.from.getTime() + n * 7 * DAY + DAY);
    return `/coordination/report?type=${type}&at=${base.toISOString().slice(0, 10)}`;
  };
  const totals = d.groups.reduce((a, g) => ({ done: a.done + g.tasksCompleted.length, created: a.created + g.tasksCreated, overdue: a.overdue + g.overdue, meetings: a.meetings + g.meetings.length,
    decisions: a.decisions + g.decisions.filter((x) => x.status === 'approved').length, approvals: a.approvals + g.docsApproved.length, req: a.req + g.requestsOpened, reqClosed: a.reqClosed + g.requestsClosed, msgs: a.msgs + g.messages }),
    { done: 0, created: 0, overdue: 0, meetings: 0, decisions: 0, approvals: 0, req: 0, reqClosed: 0, msgs: 0 });
  const dl = new URLSearchParams({ type, ...(sp.at ? { at: sp.at } : {}), ...(range.period ? { period: range.period } : {}) }).toString();
  const f = (x: Date) => x.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  return (
    <div className="mx-auto max-w-5xl">
      <nav className="no-print mb-3 text-xs text-muted"><Link href="/coordination" className="hover:text-ink">Coordination centre</Link></nav>
      <PageHeader eyebrow="Coordination report" icon={<FileBarChart className="h-7 w-7 text-accent" />} title={range.label}
        subtitle={<>COST Action CA25122 (SystOHm) · {f(range.from)} – {f(new Date(range.to.getTime() - DAY))} · prepared {fmtDateTime(new Date(), u.timezone)} by {u.name}</>}
        actions={<div className="no-print flex gap-2"><PrintButton /><a href={`/api/coordination/report?${dl}`} className={btn('primary')}><Download className="h-4 w-4" />Markdown</a></div>} />

      <div className="no-print mb-6 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-line bg-surface p-0.5 text-sm">
          {[['weekly', 'Weekly'], ['monthly', 'Monthly'], ['period', 'Grant period']].map(([k, l]) => (
            <Link key={k} href={`/coordination/report?type=${k}`} className={cn('rounded-md px-3 py-1 transition', type === k ? 'bg-surface-3 font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}>{l}</Link>
          ))}
        </div>
        {type === 'period' ? (
          <div className="flex gap-1.5">{d.periods.map((p) => <Link key={p.code} href={`/coordination/report?type=period&period=${p.code}`} className={cn('rounded-sm border px-3 py-1 text-xs', range.period === p.code ? 'border-accent/50 bg-accent/10 text-accent' : 'border-line text-muted hover:text-ink')}>{p.code}</Link>)}</div>
        ) : (
          <div className="flex items-center gap-1">
            <Link href={shift(-1)} className={btn('ghost', 'icon-sm')} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Link>
            <Link href={`/coordination/report?type=${type}`} className={btn('ghost', 'sm')}>Current</Link>
            <Link href={shift(1)} className={btn('ghost', 'icon-sm')} aria-label="Next"><ChevronRight className="h-4 w-4" /></Link>
          </div>
        )}
        <span className="ml-auto text-xs text-muted">Contains only what you are allowed to see. Communication figures are message volumes.</span>
      </div>

      <section className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {([['Tasks completed', totals.done, CheckCircle2, 'text-success'], ['New tasks', totals.created, CheckCircle2, 'text-ink-2'], ['Overdue now', totals.overdue, AlertTriangle, totals.overdue ? 'text-danger' : 'text-ink-2'],
          ['Meetings', totals.meetings, CalendarDays, 'text-primary'], ['Decisions approved', totals.decisions, Gavel, 'text-success'], ['Versions approved', totals.approvals, FileCheck2, 'text-primary'],
          ['Requests opened / closed', `${totals.req} / ${totals.reqClosed}`, GitPullRequestArrow, 'text-accent'], ['Messages', totals.msgs, MessageSquare, 'text-ochre']] as const).map(([l, v, I, c], i) => (
          <Card key={l} className="print-break p-3 animate-rise" style={{ animationDelay: `${i * 35}ms` }}>
            <I className={cn('mb-1.5 h-4 w-4', c)} /><div className="font-display text-2xl font-semibold tabular-nums text-ink">{v}</div><div className="text-[11px] leading-tight text-muted">{l}</div>
          </Card>
        ))}
      </section>

      <h2 className="mb-3 font-display text-xl font-semibold text-ink">By Working Group</h2>
      <div className="mb-8 space-y-4">
        {d.groups.map((g) => (
          <Card key={g.id} className="print-break overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3" style={{ background: `color-mix(in oklab, ${g.color} 7%, var(--surface))` }}>
              <GroupTag code={g.code} color={g.color} /><h3 className="font-semibold text-ink">{g.name}</h3>
              <span className="ml-auto flex flex-wrap gap-x-4 text-xs text-muted">
                <span><strong className="text-ink">{g.tasksCompleted.length}</strong> done</span><span><strong className="text-ink">{g.tasksCreated}</strong> new</span>
                <span className={g.overdue ? 'text-danger' : ''}><strong>{g.overdue}</strong> overdue</span><span><strong className="text-ink">{g.messages}</strong> messages</span>
                <span><strong className="text-ink">{g.requestsOpened}</strong> requests opened</span>
              </span>
            </div>
            <div className="grid gap-x-6 gap-y-4 p-5 text-sm sm:grid-cols-2">
              <Block title="Completed tasks" empty="None in this period">{g.tasksCompleted.map((t) => <li key={t.id}><Link href={`/tasks/${t.id}`} className="hover:text-primary">{t.title}</Link></li>)}</Block>
              <Block title="Meetings" empty="None in this period">{g.meetings.map((m) => <li key={m.id}><Link href={`/meetings/${m.id}`} className="hover:text-primary">{m.title}</Link> <span className="text-xs text-muted">· {fmtDateTime(m.startsAt, u.timezone, 'd MMM')}{m.status === 'cancelled' ? ' · cancelled' : ''}</span></li>)}</Block>
              <Block title="Decisions" empty="None in this period">{g.decisions.map((x) => <li key={x.id}><Link href={`/decisions/${x.id}`} className="hover:text-primary">{x.title}</Link> <Badge tone={x.status === 'approved' ? 'success' : 'ochre'}>{x.status}</Badge></li>)}</Block>
              <Block title="Approved document versions" empty="None in this period">{g.docsApproved.map((x) => <li key={x.id}><Link href={`/docs/${x.id}`} className="hover:text-primary">{x.title}</Link></li>)}</Block>
              {g.deliverables.length > 0 && (
                <div className="sm:col-span-2">
                  <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">Deliverables</div>
                  <ul className="space-y-2">{g.deliverables.map((x) => (
                    <li key={x.id} className="grid grid-cols-[1fr_9rem] items-center gap-3">
                      <span><Link href={`/deliverables/${x.id}`} className="hover:text-primary">{x.code} · {x.title}</Link><span className="block text-xs text-muted">{x.due ? `Due ${new Date(x.due).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'No due date'} · {x.progress?.basis ?? ''}</span></span>
                      <span className="flex items-center gap-2"><Progress value={x.progress?.percent ?? 0} tone="accent" className="flex-1" /><span className="w-9 text-right text-xs tabular-nums text-muted">{x.progress?.percent ?? 0}%</span></span>
                    </li>
                  ))}</ul>
                </div>
              )}
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="print-break">
          <h2 className="mb-3 font-display text-xl font-semibold text-ink">Issues to follow up</h2>
          <Card>
            {d.signals.length === 0 ? <p className="p-5 text-sm text-muted">No open issues.</p> : (
              <ul className="divide-y divide-line">{d.signals.map((s) => (
                <li key={s.key} className="flex gap-3 px-5 py-3 text-sm">
                  <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', s.severity === 'high' ? 'bg-danger' : s.severity === 'medium' ? 'bg-accent' : 'bg-ochre')} />
                  <span><span className="font-medium text-ink">{s.title}</span><span className="block text-xs text-muted">{s.detail}{s.contacts.length ? ` Contact: ${s.contacts.map((c) => c.name).join(', ')}.` : ''}</span></span>
                </li>
              ))}</ul>
            )}
          </Card>
        </section>
        <section className="print-break">
          <h2 className="mb-3 font-display text-xl font-semibold text-ink">Activity in this period</h2>
          <Card className="max-h-[36rem] overflow-y-auto p-1.5 print:max-h-none">
            <ActivityFeed items={d.feed} tz={u.timezone} empty="No recorded activity in this period." />
          </Card>
        </section>
      </div>
      <p className="mt-8 border-t border-line pt-4 text-xs text-muted">
        This report is generated from records on SystOHm Connect and is limited to the viewer&apos;s permissions. Activity figures describe work recorded on the platform; they are not a measure of scientific contribution.
      </p>
    </div>
  );
}

function Block({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted">{title}</div>
      {children.length ? <ul className="list-inside list-disc space-y-1 text-ink-2 marker:text-line-strong">{children}</ul> : <p className="text-xs text-muted">{empty}</p>}
    </div>
  );
}
