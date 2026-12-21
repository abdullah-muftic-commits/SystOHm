import { ViewPreference, ViewLink } from './view-preference';
import Link from 'next/link';
import { addDays, differenceInCalendarDays, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, parseISO, startOfMonth, startOfWeek, addMonths } from 'date-fns';
import { ListChecks, ChevronLeft, ChevronRight } from 'lucide-react';
import type { CurrentUser } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { listTasks, type TaskRow } from '@/lib/queries';
import { getSettings } from '@/lib/settings';
import { Card, EmptyState, GroupTag, AvatarStack, Badge } from '@/components/ui';
import { DueLabel } from '@/components/items';
import { cn } from '@/lib/utils';
import { TaskBoard, NewTaskButton, TaskStatusDot } from './tasks-client';

type View = 'list' | 'board' | 'calendar' | 'timeline';
const VIEWS: [View, string][] = [['list', 'List'], ['board', 'Board'], ['calendar', 'Calendar'], ['timeline', 'Timeline']];

/**
 * Tasks in four views. `scope` decides which tasks: personal ("mine"), one group, cross-WG, or everything visible.
 * Row-level security limits every query to tasks the user may see.
 */
export async function TasksView({ u, groupId, base, sp, defaultScope = 'mine' }: { u: CurrentUser; groupId?: string; base: string; sp: Record<string, string | undefined>; defaultScope?: string }) {
  const settings = await getSettings();
  const statuses = settings.task_statuses.items;
  const view = (VIEWS.some(([k]) => k === sp.view) ? sp.view : 'board') as View;
  const scope = groupId ? 'group' : (sp.scope ?? defaultScope);
  const showDone = sp.done === '1' || view === 'calendar' || view === 'timeline';
  const { tasks, projects } = await asUser(u.id, async (tx) => ({
    tasks: await listTasks(tx, { groupId, userId: scope === 'mine' ? u.id : undefined, crossGroup: scope === 'cross', includeDone: showDone, projectId: sp.project, limit: 800 }),
    projects: await tx<{ id: string; title: string }[]>`select id, title from resources where kind = 'project' and deleted_at is null and (${groupId ?? null}::uuid is null or owner_group_id = ${groupId ?? null}::uuid) order by title`,
  }));
  const filtered = tasks.filter((t) => (!sp.priority || t.priority === sp.priority) && (!sp.status || t.taskStatus === sp.status));
  const qs = (o: Record<string, string | null | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ view, scope: groupId ? null : scope, done: sp.done, project: sp.project, priority: sp.priority, month: sp.month, ...o })) if (v) p.set(k, v);
    const s = p.toString(); return s ? `${base}?${s}` : base;
  };
  const statusMeta = Object.fromEntries(statuses.map((s) => [s.key, s]));
  return (
    <div className="space-y-4">
      <ViewPreference section="tasks" userId={u.id} explicit={!!sp.view} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-xl border border-line bg-surface p-1 text-sm" role="tablist" aria-label="Task view">
          {VIEWS.map(([k, l]) => <ViewLink section="tasks" value={k} userId={u.id} key={k} role="tab" aria-selected={view === k} href={qs({ view: k })} className={cn('rounded-lg px-3 py-1 transition', view === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{l}</ViewLink>)}
        </div>
        {!groupId && (
          <div className="flex flex-wrap rounded-xl border border-line bg-surface p-1 text-sm">
            {[['mine', 'My tasks'], ['all', 'All I can see'], ['cross', 'Cross-WG']].map(([k, l]) => <Link key={k} href={qs({ scope: k })} className={cn('rounded-lg px-3 py-1 transition-colors', scope === k ? 'bg-primary-soft font-medium text-primary' : 'text-muted hover:text-ink')}>{l}</Link>)}
          </div>
        )}
        <form action={base} className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="view" value={view} />{!groupId && <input type="hidden" name="scope" value={scope} />}
          <select name="project" aria-label="Project" defaultValue={sp.project ?? ''} className="h-8 min-w-0 max-w-[min(12rem,100%)] rounded-lg border border-line bg-surface px-2 text-sm"><option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select>
          <select name="priority" aria-label="Priority" defaultValue={sp.priority ?? ''} className="h-8 rounded-lg border border-line bg-surface px-2 text-sm"><option value="">Any priority</option>{settings.task_priorities.items.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
          <button className="h-8 rounded-lg border border-line px-2 text-xs text-muted hover:text-ink">Apply</button>
        </form>
        {(view === 'list' || view === 'board') && <Link href={qs({ done: showDone ? null : '1' })} className="text-xs text-muted hover:text-ink">{showDone ? 'Hide completed' : 'Show completed'}</Link>}
        <div className="ml-auto"><NewTaskButton groups={u.groups.filter((g) => g.role !== 'observer').map((g) => ({ id: g.groupId, code: g.code, name: g.name }))} defaultGroup={groupId ?? null} statuses={statuses} priorities={settings.task_priorities.items} projects={projects} openInitially={sp.new === '1'} /></div>
      </div>

      {filtered.length === 0 && view === 'list' ? (
        <EmptyState icon={<ListChecks />} title={scope === 'mine' ? 'Nothing assigned to you' : 'No tasks here yet'}>Tasks can also be created from documents, discussions, meeting minutes and collaboration requests.</EmptyState>
      ) : view === 'board' ? (
        <>{filtered.length === 0 && <p className="text-sm text-muted">{scope === 'mine' ? 'Nothing is assigned to you here — drag-and-drop works once tasks exist. Try “All I can see”.' : 'No tasks yet.'}</p>}<TaskBoard tasks={filtered} statuses={statuses.filter((s) => showDone || s.key !== 'completed')} /></>
      ) : view === 'list' ? (
        <div className="space-y-5">
          {statuses.map((s) => {
            const items = filtered.filter((t) => t.taskStatus === s.key);
            if (!items.length) return null;
            return (
              <section key={s.key} className="animate-fade-in">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-ink"><span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}<span className="font-normal text-muted">{items.length}</span></h3>
                <Card className="divide-y divide-line overflow-hidden">{items.map((t) => <TaskLine key={t.id} t={t} color={s.color} />)}</Card>
              </section>
            );
          })}
        </div>
      ) : view === 'calendar' ? (
        <TaskCalendar tasks={filtered} month={sp.month} qs={qs} statusMeta={statusMeta} />
      ) : (
        <TaskTimeline tasks={filtered} statusMeta={statusMeta} />
      )}
    </div>
  );
}

function TaskLine({ t, color }: { t: TaskRow; color: string }) {
  return (
    <Link href={`/tasks/${t.id}`} className="group flex flex-wrap items-center gap-3 px-4 py-2.5 transition hover:bg-surface-2/60">
      <TaskStatusDot id={t.id} status={t.taskStatus} color={color} canEdit={t.level >= 3} />
      <span className="min-w-0 flex-[1_1_9rem]">
        <span className={cn('line-clamp-2 text-sm font-medium', t.taskStatus === 'completed' ? 'text-muted line-through' : 'text-ink')}>{t.title}</span>
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <GroupTag code={t.groupCode} color={t.groupColor} />
          {t.projectTitle && <span>{t.projectTitle}</span>}
          {t.checklistTotal > 0 && <span>☑ {t.checklistDone}/{t.checklistTotal}</span>}
          {t.priority === 'high' || t.priority === 'urgent' ? <Badge tone={t.priority === 'urgent' ? 'danger' : 'accent'}>{t.priority}</Badge> : null}
        </span>
      </span>
      <AvatarStack people={t.assignees} max={3} size={22} />
      <span className="ml-auto text-right sm:w-28"><DueLabel date={t.dueDate} done={t.taskStatus === 'completed'} /></span>
    </Link>
  );
}

function TaskCalendar({ tasks, month, qs, statusMeta }: { tasks: TaskRow[]; month?: string; qs: (o: Record<string, string | null>) => string; statusMeta: Record<string, { color: string; label: string }> }) {
  const base = month && /^\d{4}-\d{2}$/.test(month) ? parseISO(`${month}-01`) : startOfMonth(new Date());
  const days = eachDayOfInterval({ start: startOfWeek(startOfMonth(base), { weekStartsOn: 1 }), end: endOfWeek(endOfMonth(base), { weekStartsOn: 1 }) });
  const byDay = new Map<string, TaskRow[]>();
  for (const t of tasks) if (t.dueDate) byDay.set(t.dueDate, [...(byDay.get(t.dueDate) ?? []), t]);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <Link href={qs({ month: format(addMonths(base, -1), 'yyyy-MM') })} className="rounded-lg p-1 hover:bg-surface-2" aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Link>
        <h3 className="font-display text-lg">{format(base, 'MMMM yyyy')}</h3>
        <Link href={qs({ month: format(addMonths(base, 1), 'yyyy-MM') })} className="rounded-lg p-1 hover:bg-surface-2" aria-label="Next month"><ChevronRight className="h-4 w-4" /></Link>
      </div>
      <div className="grid grid-cols-7 border-b border-line bg-surface-2/50 text-center text-xs font-medium text-muted">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="py-2">{d}</div>)}</div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const key = format(d, 'yyyy-MM-dd'); const items = byDay.get(key) ?? [];
          return (
            <div key={key} className={cn('min-h-24 border-b border-r border-line p-1.5 text-xs', !isSameMonth(d, base) && 'bg-surface-2/40 text-muted')}>
              <div className={cn('mb-1 flex h-6 w-6 items-center justify-center rounded-full', isToday(d) ? 'bg-accent font-medium text-white' : 'text-muted')}>{format(d, 'd')}</div>
              <div className="space-y-1">
                {items.slice(0, 4).map((t) => (
                  <Link key={t.id} href={`/tasks/${t.id}`} className="block truncate rounded-md px-1.5 py-0.5 text-[11px] font-medium transition hover:brightness-95" title={t.title}
                    style={{ background: `color-mix(in oklab, ${statusMeta[t.taskStatus]?.color ?? '#999'} 16%, transparent)`, color: statusMeta[t.taskStatus]?.color }}>
                    {t.taskStatus === 'completed' ? '✓ ' : ''}{t.title}
                  </Link>
                ))}
                {items.length > 4 && <div className="text-[11px] text-muted">+{items.length - 4} more</div>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function TaskTimeline({ tasks, statusMeta }: { tasks: TaskRow[]; statusMeta: Record<string, { color: string; label: string }> }) {
  const dated = tasks.filter((t) => t.dueDate || t.startDate).map((t) => ({ t, s: parseISO(t.startDate ?? t.dueDate!), e: parseISO(t.dueDate ?? t.startDate!) }));
  if (!dated.length) return <EmptyState title="No dated tasks">Add start and due dates to see tasks on the timeline.</EmptyState>;
  const start = startOfWeek(dated.reduce((m, x) => (x.s < m ? x.s : m), dated[0].s), { weekStartsOn: 1 });
  const end = endOfWeek(dated.reduce((m, x) => (x.e > m ? x.e : m), dated[0].e), { weekStartsOn: 1 });
  const total = Math.max(7, differenceInCalendarDays(end, start) + 1);
  const weeks = Math.ceil(total / 7);
  const todayPct = (differenceInCalendarDays(new Date(), start) / total) * 100;
  return (
    <Card className="overflow-x-auto">
      <div className="min-w-[760px]">
        <div className="grid border-b border-line bg-surface-2/50 text-xs text-muted" style={{ gridTemplateColumns: `16rem repeat(${weeks}, minmax(0, 1fr))` }}>
          <div className="px-4 py-2 font-medium">Task</div>
          {Array.from({ length: weeks }, (_, i) => <div key={i} className="border-l border-line px-2 py-2">{format(addDays(start, i * 7), 'd MMM')}</div>)}
        </div>
        <div className="relative">
          {todayPct >= 0 && todayPct <= 100 && <div className="pointer-events-none absolute bottom-0 top-0 z-10 w-px bg-accent" style={{ left: `calc(16rem + (100% - 16rem) * ${todayPct / 100})` }} title="Today" />}
          {dated.sort((a, b) => +a.s - +b.s).map(({ t, s, e }) => {
            const left = (differenceInCalendarDays(s, start) / total) * 100;
            const width = Math.max(((differenceInCalendarDays(e, s) + 1) / total) * 100, 1.5);
            const c = statusMeta[t.taskStatus]?.color ?? '#999';
            return (
              <div key={t.id} className="grid items-center border-b border-line/70 hover:bg-surface-2/40" style={{ gridTemplateColumns: '16rem 1fr' }}>
                <Link href={`/tasks/${t.id}`} className="flex items-center gap-2 truncate px-4 py-2 text-sm text-ink hover:underline"><GroupTag code={t.groupCode} color={t.groupColor} /><span className="truncate">{t.title}</span></Link>
                <div className="relative h-9">
                  <Link href={`/tasks/${t.id}`} className="absolute top-1.5 flex h-6 items-center overflow-hidden rounded-md px-2 text-[11px] font-medium text-white shadow-sm transition hover:brightness-110 animate-[grow-x_.5s_ease-out]"
                    style={{ left: `${left}%`, width: `${width}%`, background: c, transformOrigin: 'left' }} title={`${t.title} · ${statusMeta[t.taskStatus]?.label}`}>
                    <span className="truncate">{t.assignees.map((a) => a.name.split(' ').slice(-1)[0]).join(', ')}</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}
