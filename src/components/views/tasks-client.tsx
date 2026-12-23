'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Plus, Check, GripVertical } from 'lucide-react';
import { moveTask, setTaskStatus, createTask } from '@/app/(app)/tasks/actions';
import type { TaskRow } from '@/lib/queries';
import { Dialog, ActionForm, SubmitButton, useToast } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, GroupTag, AvatarStack, Badge, btn } from '@/components/ui';
import { DueLabel } from '@/components/items';
import { useRealtime } from '@/components/shell/realtime';
import { cn } from '@/lib/utils';

type Status = { key: string; label: string; color: string };

/** Kanban board with drag-and-drop (and keyboard-accessible status menus on each card). */
export function TaskBoard({ tasks, statuses }: { tasks: TaskRow[]; statuses: Status[] }) {
  const [items, setItems] = useState(tasks);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  useEffect(() => setItems(tasks), [tasks]);
  useRealtime((e) => { if (e.t === 'task') router.refresh(); }, []);
  const drop = (status: string, beforeId: string | null, id: string | null = dragId) => {
    const t = items.find((x) => x.id === id);
    setDragId(null); setOver(null);
    if (!t) return;
    const col = items.filter((x) => x.taskStatus === status && x.id !== t.id);
    const idx = beforeId ? col.findIndex((x) => x.id === beforeId) : col.length;
    const prev = col[idx - 1]?.sortOrder ?? (col[0]?.sortOrder ?? 0) - 1;
    const next = col[idx]?.sortOrder ?? prev + 2;
    const order = (prev + next) / 2;
    const prevState = items;
    setItems((xs) => xs.map((x) => (x.id === t.id ? { ...x, taskStatus: status, sortOrder: order } : x)).sort((a, b) => a.sortOrder - b.sortOrder));
    start(async () => {
      const r = await moveTask(t.id, status, order);
      if (!r.ok) { setItems(prevState); toast('error', r.error); }
    });
  };
  return (
    <div className="relative -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-3" tabIndex={0} role="region" aria-label="Task board columns">
      {statuses.map((s) => {
        const col = items.filter((t) => t.taskStatus === s.key).sort((a, b) => a.sortOrder - b.sortOrder);
        return (
          <section key={s.key} aria-label={s.label} className={cn('flex w-72 shrink-0 snap-start flex-col rounded-2xl border bg-surface-2/50 transition-colors', over === s.key ? 'border-accent bg-accent-soft/40' : 'border-line')}
            onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(s.key); } }} onDragLeave={() => setOver((o) => (o === s.key ? null : o))}
            onDrop={(e) => { e.preventDefault(); drop(s.key, null); }}>
            <header className="flex items-center gap-2 px-3 pb-2 pt-3">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              <h3 className="text-sm font-medium text-ink">{s.label}</h3>
              <span className="ml-auto rounded-full bg-surface px-2 text-xs text-muted">{col.length}</span>
            </header>
            <div className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
              {col.map((t) => (
                <article key={t.id} draggable={t.level >= 3} onDragStart={(e) => { setDragId(t.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDragId(null); setOver(null); }}
                  onDragOver={(e) => { if (dragId && dragId !== t.id) e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(s.key, t.id); }}
                  className={cn('group rounded-xl border border-line bg-surface p-3 shadow-[0_1px_0_rgb(0_0_0/0.03)] transition-colors duration-150 hover:border-line-strong', dragId === t.id && 'rotate-1 opacity-50')}
                  style={{ borderLeft: `3px solid ${s.color}` }}>
                  <div className="flex items-start gap-1.5">
                    {t.level >= 3 && <GripVertical className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-grab text-muted/50 opacity-0 transition group-hover:opacity-100" aria-hidden />}
                    <Link href={`/tasks/${t.id}`} className={cn('flex-1 text-sm font-medium leading-snug hover:underline', t.taskStatus === 'completed' ? 'text-muted line-through' : 'text-ink')}>{t.title}</Link>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                    <GroupTag code={t.groupCode} color={t.groupColor} />
                    {t.priority === 'urgent' && <Badge tone="danger">Urgent</Badge>}{t.priority === 'high' && <Badge tone="accent">High</Badge>}
                    {t.checklistTotal > 0 && <span className={t.checklistDone === t.checklistTotal ? 'text-success' : ''}>☑ {t.checklistDone}/{t.checklistTotal}</span>}
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <DueLabel date={t.dueDate} done={t.taskStatus === 'completed'} />
                    <AvatarStack people={t.assignees} max={3} size={22} />
                  </div>
                  {t.level >= 3 && (
                    <label className="sr-only" htmlFor={`st-${t.id}`}>Status</label>
                  )}
                  {t.level >= 3 && (
                    <select id={`st-${t.id}`} value={t.taskStatus} onChange={(e) => drop(e.target.value, null, t.id)}
                      className="sr-only focus:not-sr-only focus:mt-2 focus:block focus:w-full focus:rounded-md focus:border focus:border-line focus:text-xs">
                      {statuses.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </select>
                  )}
                </article>
              ))}
              {col.length === 0 && <div className={cn('flex flex-1 items-center justify-center rounded-xl border border-dashed border-line p-4 text-xs text-muted', dragId && 'border-accent text-accent')}>{dragId ? 'Drop here' : 'Nothing here'}</div>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function TaskStatusDot({ id, status, color, canEdit }: { id: string; status: string; color: string; canEdit: boolean }) {
  const [done, setDone] = useState(status === 'completed');
  const [, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  return (
    <button type="button" disabled={!canEdit} aria-label={done ? 'Mark as not completed' : 'Mark as completed'}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); const nd = !done; setDone(nd); start(async () => { const r = await setTaskStatus(id, nd ? 'completed' : 'in_progress'); if (!r.ok) { setDone(!nd); toast('error', r.error); } router.refresh(); }); }}
      className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-[background-color,border-color,transform]', done ? 'scale-105 border-success bg-success text-white' : 'hover:bg-surface-2')}
      style={done ? undefined : { borderColor: color }}>
      {done && <Check className="h-3 w-3 animate-pop" strokeWidth={3} />}
    </button>
  );
}

export function NewTaskButton({ groups, defaultGroup, statuses, priorities, projects, openInitially, origin, label = 'New task', defaults, parentId, open: openProp, onOpenChange, hideTrigger }: {
  groups: { id: string; code: string; name: string }[]; defaultGroup: string | null; statuses: Status[]; priorities: { key: string; label: string }[];
  projects: { id: string; title: string }[]; openInitially?: boolean; origin?: { id?: string; messageId?: string }; label?: string; defaults?: { title?: string; description?: string; deliverableId?: string; milestoneId?: string; projectId?: string }; parentId?: string;
  open?: boolean; onOpenChange?: (o: boolean) => void; hideTrigger?: boolean;
}) {
  const [openInner, setOpenInner] = useState(!!openInitially);
  const open = openProp ?? openInner;
  const setOpen = onOpenChange ?? setOpenInner;
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="New task" trigger={hideTrigger ? undefined : <button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />{label}</button>}>
      <ActionForm action={createTask} onSuccess={(r) => { setOpen(false); const id = (r.data as { id?: string } | undefined)?.id; if (id && origin) router.push(`/tasks/${id}`); }} className="space-y-3">
        {parentId && <input type="hidden" name="parent_task_id" value={parentId} />}
        {origin?.id && <input type="hidden" name="origin_id" value={origin.id} />}
        {origin?.messageId && <input type="hidden" name="origin_message_id" value={origin.messageId} />}
        {defaults?.deliverableId && <input type="hidden" name="deliverable_id" value={defaults.deliverableId} />}
        {defaults?.milestoneId && <input type="hidden" name="milestone_id" value={defaults.milestoneId} />}
        <Field label="What needs doing?" required><Input name="title" required autoFocus defaultValue={defaults?.title} placeholder="e.g. Pilot the search strategy in Scopus" /></Field>
        <Field label="Details (optional)"><Textarea name="description" defaultValue={defaults?.description} className="min-h-16" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Working Group"><Select name="group_id" defaultValue={defaultGroup ?? ''}><option value="">None (personal)</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>
          <Field label="Status"><Select name="status" defaultValue="planned">{statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field>
          <Field label="Priority"><Select name="priority" defaultValue="normal">{priorities.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select></Field>
          <Field label="Start"><Input type="date" name="start_date" /></Field>
          <Field label="Due"><Input type="date" name="due_date" /></Field>
          <Field label="Repeats"><Select name="recurrence" defaultValue=""><option value="">Does not repeat</option><option value="weekly">Weekly</option><option value="biweekly">Every two weeks</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option></Select></Field>
        </div>
        <Field label="Assignees" hint="Leave empty to assign yourself. Assigning others requires the group’s assign-tasks permission."><PeoplePicker name="assignees" /></Field>
        {projects.length > 0 && <Field label="Project (optional)"><Select name="project_id" defaultValue={defaults?.projectId ?? ''}><option value="">—</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</Select></Field>}
        <div className="flex justify-end"><SubmitButton>Create task</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
