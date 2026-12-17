import { ViewPreference, ViewLink } from './view-preference';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, CalendarDays, Flag, Milestone, ListChecks, Download } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { calendarEvents, type CalEvent } from '@/lib/meetings';
import { listMeetings } from '@/lib/queries';
import { Card, CardHeader, EmptyState } from '@/components/ui';
import { MeetingItem } from '@/components/items';
import { NewMeetingButton, CalendarFeed } from './meetings-client';
import { fmtDateTime } from '@/lib/time';
import { MEETING_TYPES } from '@/lib/labels';
import { cn } from '@/lib/utils';

function monthStart(s?: string) {
  const m = s && /^\d{4}-\d{2}$/.test(s) ? s : new Date().toISOString().slice(0, 7);
  return new Date(`${m}-01T00:00:00Z`);
}
const ym = (d: Date) => d.toISOString().slice(0, 7);

export async function CalendarView({ u, groupId, base, sp, defaultView = 'month' }: { u: CurrentUser; groupId?: string; base: string; sp: Record<string, string | undefined>; defaultView?: 'month' | 'list' }) {
  const view = (sp.view ?? defaultView) === 'list' ? 'list' : 'month';
  const mine = sp.scope === 'mine';
  const m0 = monthStart(sp.month);
  const gridStart = new Date(m0); gridStart.setUTCDate(1 - ((m0.getUTCDay() + 6) % 7));
  const gridEnd = new Date(gridStart); gridEnd.setUTCDate(gridStart.getUTCDate() + 42);
  const data = await asUser(u.id, async (tx) => {
    const events = view === 'month' ? await calendarEvents(tx, u.id, gridStart, gridEnd, { groupId, mine }) : [];
    const upcoming = view === 'list' ? await listMeetings(tx, u.id, { from: new Date(Date.now() - 2 * 3600e3), groupId, mine, limit: 100 }) : [];
    const planning = await listMeetings(tx, u.id, { groupId, mine, limit: 20 }).then((r) => r.filter((x) => x.meetingStatus === 'planning'));
    const [pref] = await tx<{ hash: string | null }[]>`select calendar_feed_hash as hash from user_preferences where user_id = ${u.id}`;
    return { events, upcoming, planning, feed: !!pref?.hash };
  });
  const prev = new Date(m0); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const next = new Date(m0); next.setUTCMonth(next.getUTCMonth() + 1);
  const qs = (o: Record<string, string | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ view: sp.view, scope: sp.scope, month: sp.month, ...o })) if (v) p.set(k, v); const s = p.toString(); return s ? `${base}?${s}` : base; };
  const dayKey = (d: Date) => fmtDateTime(d, u.timezone, 'yyyy-MM-dd');
  const byDay = new Map<string, CalEvent[]>();
  for (const e of data.events) { const k = e.allDay ? new Date(e.start).toISOString().slice(0, 10) : dayKey(new Date(e.start)); byDay.set(k, [...(byDay.get(k) ?? []), e]); }
  const today = dayKey(new Date());
  const groups = u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }));
  const icon = (e: CalEvent) => e.kind === 'task' ? <ListChecks className="h-3 w-3 shrink-0" /> : e.kind === 'deliverable' ? <Flag className="h-3 w-3 shrink-0" /> : e.kind === 'milestone' ? <Milestone className="h-3 w-3 shrink-0" /> : null;
  return (
    <div className="space-y-4">
      <ViewPreference section="calendar" userId={u.id} explicit={!!sp.view} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-xl border border-line bg-surface p-1 text-sm">
          {[['month', 'Month'], ['list', 'Upcoming']].map(([k, l]) => <ViewLink section="calendar" value={k} userId={u.id} key={k} href={qs({ view: k })} className={cn('rounded-lg px-3 py-1', view === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{l}</ViewLink>)}
        </div>
        {!groupId && <div className="flex flex-wrap rounded-xl border border-line bg-surface p-1 text-sm">
          {[['', 'Everything I can see'], ['mine', 'Only mine']].map(([k, l]) => <Link key={k} href={qs({ scope: k || undefined })} className={cn('rounded-lg px-3 py-1', (sp.scope ?? '') === k ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:text-ink')}>{l}</Link>)}
        </div>}
        {view === 'month' && (
          <div className="flex items-center gap-1">
            <Link href={qs({ month: ym(prev) })} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
            <h2 className="min-w-36 text-center font-display text-lg font-semibold text-ink">{m0.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2>
            <Link href={qs({ month: ym(next) })} className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-ink" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
            <Link href={qs({ month: undefined })} className="ml-1 rounded-lg border border-line px-2 py-1 text-xs text-muted hover:text-ink">Today</Link>
          </div>
        )}
        <span className="text-xs text-muted">Times in {u.timezone.replace('_', ' ')}</span>
        {groups.length > 0 && <div className="ml-auto"><NewMeetingButton groups={groups} defaultGroup={groupId ?? null} tz={u.timezone} openInitially={sp.new === '1'} defaultDate={sp.date} /></div>}
      </div>

      {data.planning.length > 0 && (
        <Card className="border-ochre/40 bg-ochre/5 p-4">
          <p className="mb-2 text-sm font-medium text-ink">Finding a time</p>
          <div className="flex flex-wrap gap-2">{data.planning.map((m) => <Link key={m.id} href={`/meetings/${m.id}`} className="rounded-lg border border-ochre/40 bg-surface px-3 py-1.5 text-sm hover:shadow-sm">{m.title}<span className="ml-2 text-xs text-ochre">Give your availability →</span></Link>)}</div>
        </Card>
      )}

      {view === 'month' ? (
        <Card className="overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line bg-surface-2/60 text-center text-[11px] font-medium uppercase tracking-wider text-muted">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }, (_, i) => {
              const d = new Date(gridStart); d.setUTCDate(gridStart.getUTCDate() + i);
              const k = d.toISOString().slice(0, 10);
              const inMonth = d.getUTCMonth() === m0.getUTCMonth();
              const ev = byDay.get(k) ?? [];
              return (
                <div key={k} className={cn('group relative min-h-28 border-b border-r border-line p-1.5 [&:nth-child(7n)]:border-r-0', !inMonth && 'bg-surface-2/40', k === today && 'bg-primary-soft/40')}>
                  <div className="mb-1 flex items-center justify-between">
                    <span className={cn('grid h-6 w-6 place-items-center rounded-full text-xs', k === today ? 'bg-accent font-semibold text-white' : inMonth ? 'text-ink' : 'text-muted')}>{d.getUTCDate()}</span>
                    {groups.length > 0 && <Link href={qs({ new: '1', date: k })} className="hidden rounded px-1 text-xs text-muted hover:text-primary group-hover:block" aria-label={`New meeting on ${k}`}>+</Link>}
                  </div>
                  <ul className="space-y-0.5">
                    {ev.slice(0, 4).map((e) => (
                      <li key={e.kind + e.id}>
                        <Link href={e.href} title={`${e.title}${e.meetingType ? ' · ' + MEETING_TYPES[e.meetingType] : ''}`}
                          className={cn('flex items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-[11px] leading-tight transition hover:brightness-95', e.kind === 'meeting' ? 'text-white' : 'border border-dashed text-ink-2')}
                          style={e.kind === 'meeting' ? { background: e.groupColor ? `color-mix(in oklab, ${e.groupColor} 70%, black)` : 'var(--primary)' } : { borderColor: e.groupColor ?? 'var(--border-strong)' }}>
                          {icon(e)}{!e.allDay && e.kind === 'meeting' && <span className="font-mono">{fmtDateTime(e.start, u.timezone, 'HH:mm')}</span>}<span className="truncate">{e.title}</span>
                          {e.kind === 'meeting' && e.rsvp === 'invited' && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-white"><span className="sr-only">Reply needed</span></span>}
                        </Link>
                      </li>
                    ))}
                    {ev.length > 4 && <li className="px-1.5 text-[11px] text-muted">+{ev.length - 4} more</li>}
                  </ul>
                </div>
              );
            })}
          </div>
        </Card>
      ) : data.upcoming.length === 0 ? <EmptyState icon={<CalendarDays />} title="Nothing scheduled">Upcoming meetings and events appear here.</EmptyState> : (
        <Card className="divide-y divide-line p-1">{data.upcoming.map((m) => <MeetingItem key={m.id} m={m} tz={u.timezone} />)}</Card>
      )}
      <div className="flex flex-wrap gap-4 text-xs text-muted">
        <span className="flex items-center gap-1"><span className="h-2.5 w-4 rounded bg-primary" />Meetings (group colour)</span>
        <span className="flex items-center gap-1"><ListChecks className="h-3 w-3" />Task due</span>
        <span className="flex items-center gap-1"><Flag className="h-3 w-3" />Deliverable due</span>
        <span className="flex items-center gap-1"><Milestone className="h-3 w-3" />Milestone</span>
      </div>
      {!groupId && <Card><CardHeader title="Add to your own calendar" icon={<Download />} /><div className="px-5 pb-5"><CalendarFeed enabled={data.feed} /></div></Card>}
    </div>
  );
}
