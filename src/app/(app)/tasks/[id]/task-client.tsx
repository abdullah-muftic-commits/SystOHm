'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Plus, X, Trash, Check } from 'lucide-react';
import { ActionForm, SubmitButton, useToast } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Card, Field, Input, Select, Textarea, Avatar, Badge, btn } from '@/components/ui';
import { patternColors } from '@/lib/pattern';
import { updateTask, updateChecklist, addDependency, removeDependency } from '../actions';
import { cn } from '@/lib/utils';

type Vals = { status: string; priority: string; start: string | null; due: string | null; recurrence: string | null; responsible: { id: string; name: string } | null; assignees: { id: string; name: string }[]; deliverableId: string | null; milestoneId: string | null };

export function TaskEditor({ id, canEdit, description, statuses, priorities, values, targets }: {
  id: string; canEdit: boolean; description: string | null; statuses: { key: string; label: string; color: string }[]; priorities: { key: string; label: string }[]; values: Vals; targets: { id: string; kind: string; title: string }[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  if (!canEdit) return (
    <Card className="space-y-3 p-5 text-sm">
      {description && <p className="whitespace-pre-wrap text-ink-2">{description}</p>}
      <div className="flex flex-wrap gap-4 text-muted">
        <span>Status: <b className="text-ink">{statuses.find((s) => s.key === values.status)?.label}</b></span>
        <span>Priority: <b className="text-ink">{values.priority}</b></span>
        {values.due && <span>Due: <b className="text-ink">{values.due}</b></span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{values.assignees.map((a) => <span key={a.id} className="flex items-center gap-1.5 rounded-full bg-surface-2 py-0.5 pl-0.5 pr-2 text-xs"><Avatar id={a.id} name={a.name} size={18} />{a.name}</span>)}</div>
    </Card>
  );
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Status">
        {statuses.map((s) => (
          <button key={s.key} role="radio" aria-checked={values.status === s.key}
            onClick={() => start(async () => { const r = await (await import('../actions')).setTaskStatus(id, s.key); if (!r.ok) toast('error', r.error); router.refresh(); })}
            className={cn('flex items-center gap-1.5 rounded-sm border px-3 py-1 text-xs font-medium transition', values.status === s.key ? 'text-white' : 'border-line text-ink-2 hover:border-line-strong')}
            style={values.status === s.key ? { background: patternColors(s.color).shade, borderColor: patternColors(s.color).shade } : undefined}>
            {values.status === s.key && <Check className="h-3 w-3" />}{s.label}
          </button>
        ))}
      </div>
      <ActionForm action={updateTask.bind(null, id)} className="space-y-3" success="Saved">
        <input type="hidden" name="assignees_present" value="1" /><input type="hidden" name="responsible_present" value="1" />
        <Field label="Description"><Textarea name="description" defaultValue={description ?? ''} placeholder="Add details, acceptance criteria or links…" className="min-h-20" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <Field label="Priority"><Select name="priority" defaultValue={values.priority}>{priorities.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</Select></Field>
          <Field label="Start"><Input type="date" name="start_date" defaultValue={values.start ?? ''} /></Field>
          <Field label="Due"><Input type="date" name="due_date" defaultValue={values.due ?? ''} /></Field>
          <Field label="Repeats"><Select name="recurrence" defaultValue={values.recurrence ?? ''}><option value="">No</option><option value="weekly">Weekly</option><option value="biweekly">Every 2 weeks</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option></Select></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Responsible"><PeoplePicker name="responsible_id" single initial={values.responsible ? [values.responsible] : []} /></Field>
          <Field label="Assignees"><PeoplePicker name="assignees" initial={values.assignees} /></Field>
          <Field label="Contributes to deliverable"><Select name="deliverable_id" defaultValue={values.deliverableId ?? ''}><option value="">—</option>{targets.filter((t) => t.kind === 'deliverable').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select></Field>
          <Field label="Milestone"><Select name="milestone_id" defaultValue={values.milestoneId ?? ''}><option value="">—</option>{targets.filter((t) => t.kind === 'milestone').map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select></Field>
        </div>
        <div className="flex justify-end"><SubmitButton size="sm">Save changes</SubmitButton></div>
      </ActionForm>
    </Card>
  );
}

export function Checklist({ id, items, canEdit }: { id: string; items: { text: string; done: boolean }[]; canEdit: boolean }) {
  const [list, setList] = useState(items);
  const [text, setText] = useState('');
  const [, start] = useTransition();
  const toast = useToast();
  useEffect(() => setList(items), [items]);
  const save = (n: typeof list) => { setList(n); start(async () => { const r = await updateChecklist(id, n); if (!r.ok) toast('error', r.error); }); };
  const done = list.filter((i) => i.done).length;
  return (
    <div>
      {list.length > 0 && <div className="mb-3 flex items-center gap-3"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-success transition-all duration-500" style={{ width: `${(done / list.length) * 100}%` }} /></div><span className="text-xs text-muted">{done}/{list.length}</span></div>}
      <ul className="space-y-1">
        {list.map((it, i) => (
          <li key={i} className="group flex items-center gap-2.5 rounded-lg px-1 py-1 hover:bg-surface-2/60">
            <input type="checkbox" checked={it.done} disabled={!canEdit} onChange={() => save(list.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))} className="h-4 w-4 accent-[var(--success)]" aria-label={it.text} />
            <span className={cn('flex-1 text-sm transition', it.done ? 'text-muted line-through' : 'text-ink')}>{it.text}</span>
            {canEdit && <button onClick={() => save(list.filter((_, j) => j !== i))} className="text-muted opacity-0 transition hover:text-danger group-hover:opacity-100" aria-label="Remove item"><X className="h-3.5 w-3.5" /></button>}
          </li>
        ))}
      </ul>
      {canEdit && <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { save([...list, { text, done: false }]); setText(''); } }}>
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add an item…" className="h-8" /><button aria-label="Add checklist item" className={btn('secondary', 'sm')}><Plus className="h-4 w-4" /></button>
      </form>}
    </div>
  );
}

export function Dependencies({ id, canEdit, deps }: { id: string; canEdit: boolean; deps: { id: string; title: string; taskStatus: string; dir: 'needs' | 'blocks' }[] }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ id: string; title: string }[]>([]);
  const [, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  useEffect(() => {
    if (q.length < 2) { setRes([]); return; }
    const t = setTimeout(async () => { const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&kind=task`); if (r.ok) setRes(((await r.json()).results ?? []).filter((x: { id: string }) => x.id !== id).slice(0, 6)); }, 200);
    return () => clearTimeout(t);
  }, [q, id]);
  const needs = deps.filter((d) => d.dir === 'needs'), blocks = deps.filter((d) => d.dir === 'blocks');
  return (
    <div className="space-y-3 text-sm">
      <div>
        <div className="mb-1 text-xs font-medium text-muted">Waiting on</div>
        {needs.length === 0 && <p className="text-xs text-muted">Nothing.</p>}
        {needs.map((d) => <div key={d.id} className="group flex items-center gap-2 py-0.5"><Badge tone={d.taskStatus === 'completed' ? 'success' : 'ochre'}>{d.taskStatus === 'completed' ? 'Done' : 'Open'}</Badge><Link href={`/tasks/${d.id}`} className="flex-1 truncate hover:underline">{d.title}</Link>
          {canEdit && <button aria-label="Remove dependency" className="text-muted opacity-0 group-hover:opacity-100 hover:text-danger" onClick={() => start(async () => { await removeDependency(id, d.id); router.refresh(); })}><Trash className="h-3.5 w-3.5" /></button>}</div>)}
      </div>
      {blocks.length > 0 && <div><div className="mb-1 text-xs font-medium text-muted">Blocking</div>{blocks.map((d) => <Link key={d.id} href={`/tasks/${d.id}`} className="block truncate py-0.5 hover:underline">{d.title}</Link>)}</div>}
      {canEdit && <div className="relative">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a task this depends on…" className="h-8 text-xs" />
        {res.length > 0 && <ul className="absolute z-20 mt-1 w-full rounded-xl border border-line bg-surface p-1 shadow-lg">{res.map((r) => <li key={r.id}><button className="w-full truncate rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface-2" onClick={() => start(async () => { const x = await addDependency(id, r.id); if (!x.ok) toast('error', x.error); setQ(''); router.refresh(); })}>{r.title}</button></li>)}</ul>}
      </div>}
    </div>
  );
}
