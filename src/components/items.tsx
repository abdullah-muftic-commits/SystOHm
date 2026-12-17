import Link from 'next/link';
import { TaskStatusDot } from './views/tasks-client';
import { FileText, File, Folder, MessagesSquare, ListChecks, CalendarDays, Gavel, Flag, Network, Megaphone, Waypoints, LayoutTemplate, Database, FolderKanban, Lock, Pin, Clock, Video, MapPin, Milestone, Users } from 'lucide-react';
import { cn, resourceHref, KIND_LABEL, formatBytes } from '@/lib/utils';
import { ago, fmtDay, daysUntil, fmtDateTime } from '@/lib/time';
import { TASK_STATUS, DOC_STATUS, MEETING_TYPES } from '@/lib/labels';
import type { TaskRow, MeetingRow, ResourceListRow, ActivityRow } from '@/lib/queries';
import { Avatar, Badge, GroupTag, AvatarStack } from './ui';

export const KIND_ICON: Record<string, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  document: FileText, file: File, folder: Folder, channel: MessagesSquare, task: ListChecks, project: FolderKanban, meeting: CalendarDays,
  decision: Gavel, deliverable: Flag, milestone: Milestone, map: Network, announcement: Megaphone, collab_request: Waypoints, page: LayoutTemplate, database: Database, person: Users,
};

export function KindIcon({ kind, className, color }: { kind: string; className?: string; color?: string | null }) {
  const I = KIND_ICON[kind] ?? FileText;
  return <I className={cn('h-4 w-4', className)} style={color ? { color } : undefined} />;
}

export function DueLabel({ date, done }: { date: string | null; done?: boolean }) {
  if (!date) return null;
  const d = daysUntil(date)!;
  const text = d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : d < 0 ? `${-d} day${d === -1 ? '' : 's'} overdue` : d < 7 ? `Due in ${d} days` : `Due ${fmtDay(date)}`;
  return <span className={cn('inline-flex items-center gap-1 text-xs', done ? 'text-muted' : d < 0 ? 'font-medium text-danger' : d <= 2 ? 'font-medium text-accent' : 'text-muted')}><Clock className="h-3 w-3" />{text}</span>;
}

export function StatusBadge({ status, map = TASK_STATUS }: { status: string; map?: Record<string, { label: string; tone: 'neutral' | 'info' | 'accent' | 'ochre' | 'primary' | 'success' | 'danger' }> }) {
  const s = map[status] ?? { label: status.replace(/_/g, ' '), tone: 'neutral' as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function DocStatus({ status, locked }: { status: string; locked?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      <StatusBadge status={status} map={DOC_STATUS} />
      {locked && <Badge tone="success"><Lock className="h-3 w-3" />Locked</Badge>}
    </span>
  );
}

export function TaskItem({ t, showGroup = true, interactive = false }: { t: TaskRow; showGroup?: boolean; interactive?: boolean }) {
  const done = t.taskStatus === 'completed';
  return (
    <div className="row-archival group flex items-start gap-3 rounded-sm px-3 py-2.5">
      {interactive && t.level >= 3 && <TaskStatusDot id={t.id} status={t.taskStatus} canEdit color="var(--primary)" />}
      <Link className="flex min-w-0 flex-1 items-start gap-3" href={`/tasks/${t.id}`}>
      {(!interactive || t.level < 3) && <span className={cn('mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-sm border-[1.5px] transition-colors duration-200', done ? 'border-success bg-success text-white' : 'border-line-strong group-hover:border-primary')}>
        {done && <svg viewBox="0 0 12 12" className="h-2.5 w-2.5"><path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>}
      </span>}
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm font-medium leading-snug', done ? 'text-muted line-through' : 'text-ink')}>{t.title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {showGroup && <GroupTag code={t.groupCode} color={t.groupColor} />}
          <StatusBadge status={t.taskStatus} />
          {(t.priority === 'high' || t.priority === 'urgent') && <Badge tone={t.priority === 'urgent' ? 'danger' : 'accent'}>{t.priority === 'urgent' ? 'Urgent' : 'High'}</Badge>}
          <DueLabel date={t.dueDate} done={done} />
          {t.checklistTotal > 0 && <span className="text-xs text-muted">☑ {t.checklistDone}/{t.checklistTotal}</span>}
          {t.projectTitle && <span className="truncate text-xs text-muted">· {t.projectTitle}</span>}
        </span>
      </span>
      {t.responsibleName && <Avatar id={t.responsibleId ?? undefined} name={t.responsibleName} size={24} />}
      </Link>
    </div>
  );
}

export function MeetingItem({ m, tz }: { m: MeetingRow; tz: string }) {
  const start = m.startsAt ? new Date(m.startsAt) : null;
  return (
    <Link href={`/meetings/${m.id}`} className="row-archival group flex items-center gap-3 rounded-sm px-3 py-2.5">
      <span className="flex w-12 shrink-0 flex-col items-center rounded-sm border border-line bg-surface py-1 text-center transition-colors duration-200 group-hover:border-primary/50">
        <span className="font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-accent">{start ? fmtDateTime(start, tz, 'MMM') : '—'}</span>
        <span className="font-mono text-lg leading-none tabular-nums text-ink">{start ? fmtDateTime(start, tz, 'd') : '?'}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{m.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {m.meetingType === 'deadline' ? <span>Deadline · {start ? fmtDateTime(start, tz, 'EEE HH:mm') : ''}</span> : <span>{start ? fmtDateTime(start, tz, 'EEE HH:mm') : 'Time not set'}{m.endsAt && m.meetingType !== 'deadline' ? `–${fmtDateTime(m.endsAt, tz, 'HH:mm')}` : ''} <span>({tz.split('/').pop()?.replace('_', ' ')})</span></span>}
          {m.videoUrl && <Video className="h-3 w-3" />}
          {m.location && <span className="inline-flex items-center gap-0.5"><MapPin className="h-3 w-3" />{m.location}</span>}
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        <GroupTag code={m.groupCode} color={m.groupColor} />
        {m.meetingStatus === 'planning' && <Badge tone="ochre">Finding a time</Badge>}
        {m.rsvp === 'invited' && <Badge tone="accent">Reply needed</Badge>}
      </span>
    </Link>
  );
}

export function ResourceItem({ r, compact }: { r: ResourceListRow; compact?: boolean }) {
  return (
    <Link href={resourceHref(r.kind, r.id)} className="row-archival group flex items-center gap-3 rounded-sm px-3 py-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border border-line bg-surface text-muted transition-colors duration-200 group-hover:text-primary">
        <KindIcon kind={r.kind} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          {r.pinned && <Pin className="h-3 w-3 text-accent" />}
          <span className="truncate text-sm font-medium text-ink">{r.title}</span>
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          <GroupTag code={r.groupCode} color={r.groupColor} />
          {r.sharedGroups?.length ? <span title="Shared with these groups (same resource, no copies)">↔ {r.sharedGroups.join(', ')}</span> : null}
          {!compact && r.kind === 'document' && <DocStatus status={r.status} locked={r.locked} />}
          {r.size != null && <span>{formatBytes(Number(r.size))}</span>}
          <span>Updated {ago(r.updatedAt)}{r.updatedByName ? ` by ${r.updatedByName}` : ''}</span>
        </span>
      </span>
    </Link>
  );
}

const VERB_TONE: Record<string, string> = { created: 'bg-primary', edited: 'bg-info', approved: 'bg-success', completed: 'bg-success', uploaded: 'bg-ochre', shared: 'bg-accent', published: 'bg-accent', deleted: 'bg-danger' };

export function ActivityFeed({ items, tz, empty = 'Nothing yet.' }: { items: ActivityRow[]; tz: string; empty?: string }) {
  if (!items.length) return <p className="px-3 py-4 text-sm text-muted">{empty}</p>;
  return (
    <ol className="relative space-y-0.5 stagger">
      {items.map((a) => (
        <li key={a.id} className="relative flex gap-3 rounded-sm px-3 py-2 transition-colors duration-200 hover:bg-surface-2/60">
          <span className="relative mt-0.5">
            <Avatar id={a.actorId ?? undefined} name={a.actorName} size={28} />
            <span className={cn('absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-surface', VERB_TONE[a.verb] ?? 'bg-muted')} />
          </span>
          <span className="min-w-0 flex-1 text-sm leading-snug">
            <span className="font-medium text-ink">{a.actorName ?? 'Someone'}</span>{' '}
            <span className="text-ink-2">{a.summary}</span>
            {a.resourceId && a.resourceKind && a.resourceTitle && !a.summary.includes(a.resourceTitle) && (
              <> · <Link href={resourceHref(a.resourceKind, a.resourceId)} className="text-primary underline-grow">{a.resourceTitle}</Link></>
            )}
            {a.resourceId && a.resourceKind && a.resourceTitle && a.summary.includes(a.resourceTitle) && (
              <> · <Link href={resourceHref(a.resourceKind, a.resourceId)} className="text-primary underline-grow">Open</Link></>
            )}
            <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
              <GroupTag code={a.groupCode} color={a.groupColor} />
              <time dateTime={new Date(a.createdAt).toISOString()} title={fmtDateTime(a.createdAt, tz)}>{ago(a.createdAt)}</time>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function PeopleLine({ people }: { people: { id: string; name: string }[] }) {
  if (!people.length) return <span className="text-muted">—</span>;
  return <span className="inline-flex items-center gap-2"><AvatarStack people={people} size={22} /><span className="text-sm text-ink-2">{people.map((p) => p.name).join(', ')}</span></span>;
}

export function KindLabel({ kind }: { kind: string }) {
  return <>{KIND_LABEL[kind] ?? kind}</>;
}

export { MEETING_TYPES };
