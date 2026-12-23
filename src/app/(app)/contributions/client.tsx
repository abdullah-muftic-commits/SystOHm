'use client';
import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash, Eye, EyeOff, Search, X, Link2 } from 'lucide-react';
import { ActionForm, ActionButton, Dialog, SubmitButton } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { CREDIT_ROLES } from '@/lib/labels';
import { CONTRIBUTION_CATEGORIES, CATEGORY_KEYS } from '@/lib/contributions';
import { saveEntry, deleteEntry, setEntryShared } from './actions';
import { cn } from '@/lib/utils';

type EntryValues = { id: string; category: string; title: string; description: string | null; occurredOn: string; groupId: string | null;
  resourceId: string | null; resourceTitle: string | null; link: string | null; creditRoles: string[]; shared: boolean };

function ResourceField({ initial }: { initial: { id: string; title: string } | null }) {
  const [picked, setPicked] = useState(initial);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ id: string; title: string; kind: string }[]>([]);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=6`);
      if (r.ok) setRes((await r.json()).results.filter((x: { kind: string }) => !['person', 'message'].includes(x.kind)));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="relative">
      <input type="hidden" name="resource_id" value={picked?.id ?? ''} />
      {picked ? (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm">
          <Link2 className="h-3.5 w-3.5 text-muted" /><span className="flex-1 truncate">{picked.title}</span>
          <button type="button" onClick={() => setPicked(null)} aria-label="Remove linked item" className="text-muted hover:text-danger"><X className="h-3.5 w-3.5" /></button>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3"><Search className="h-3.5 w-3.5 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a document, meeting, deliverable…" aria-label="Find an item on the platform" className="h-9 flex-1 bg-transparent text-sm outline-none" /></div>
      )}
      {!picked && res.length > 0 && (
        <ul className="absolute z-30 mt-1 w-full rounded-xl border border-line bg-surface p-1 shadow-lift">
          {res.map((r) => (
            <li key={r.id}><button type="button" onClick={() => { setPicked({ id: r.id, title: r.title }); setQ(''); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2">
              <span className="flex-1 truncate">{r.title}</span><span className="text-xs text-muted">{r.kind.replace('_', ' ')}</span></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EntryForm({ v, groups, onDone }: { v?: EntryValues; groups: { groupId: string; code: string; name: string }[]; onDone: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [roles, setRoles] = useState<string[]>(v?.creditRoles ?? []);
  return (
    <ActionForm action={saveEntry.bind(null, v?.id ?? null)} onSuccess={onDone} className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
        <Field label="Type of contribution" required>
          <Select name="category" defaultValue={v?.category ?? 'training'}>
            {CATEGORY_KEYS.map((k) => <option key={k} value={k}>{CONTRIBUTION_CATEGORIES[k].label}</option>)}
          </Select>
        </Field>
        <Field label="Date" required><Input type="date" name="occurred_on" defaultValue={v?.occurredOn ?? today} required /></Field>
      </div>
      <Field label="What did you do?" required><Input name="title" defaultValue={v?.title} maxLength={300} required placeholder="e.g. Taught the systems-mapping session at the Training School" /></Field>
      <Field label="Details (optional)" hint="Your role, the outcome, who you worked with."><Textarea name="description" defaultValue={v?.description ?? ''} className="min-h-20" maxLength={4000} /></Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Working group (optional)">
          <Select name="group_id" defaultValue={v?.groupId ?? ''}>
            <option value="">None</option>
            {groups.map((g) => <option key={g.groupId} value={g.groupId}>{g.code} · {g.name}</option>)}
          </Select>
        </Field>
        <Field label="External link (optional)" hint="A DOI, programme or slides."><Input type="url" name="link" defaultValue={v?.link ?? ''} placeholder="https://" /></Field>
      </div>
      <Field label="Related item on the platform (optional)"><ResourceField initial={v?.resourceId ? { id: v.resourceId, title: v.resourceTitle ?? 'Linked item' } : null} /></Field>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink">CRediT roles (optional)</legend>
        <div className="flex flex-wrap gap-1.5">
          {CREDIT_ROLES.map((r) => {
            const on = roles.includes(r);
            return (
              <label key={r} className={cn('cursor-pointer rounded-sm border px-2.5 py-1 text-xs transition', on ? 'border-primary/50 bg-primary/10 text-primary' : 'border-line text-muted hover:border-line-strong hover:text-ink')}>
                <input type="checkbox" name="credit_roles" value={r} checked={on} onChange={() => setRoles((s) => on ? s.filter((x) => x !== r) : [...s, r])} className="sr-only" />{r}
              </label>
            );
          })}
        </div>
      </fieldset>
      <label className="flex items-start gap-3 rounded-xl border border-line bg-surface-2/50 p-3 text-sm">
        <input type="checkbox" name="shared" defaultChecked={v?.shared ?? false} className="mt-0.5 accent-[var(--primary)]" />
        <span><span className="font-medium text-ink">Show on my profile</span><span className="block text-xs text-muted">Colleagues will see this entry on your contribution record. Leave unticked to keep it for your own records.</span></span>
      </label>
      <div className="flex justify-end"><SubmitButton>{v ? 'Save changes' : 'Record contribution'}</SubmitButton></div>
    </ActionForm>
  );
}

export function AddEntryButton({ groups }: { groups: { groupId: string; code: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="Record a contribution" description="For work the platform cannot see on its own: training, reviews, talks, mentoring, methods."
      trigger={<button className={btn('primary')}><Plus className="h-4 w-4" />Record contribution</button>}>
      <EntryForm groups={groups} onDone={() => setOpen(false)} />
    </Dialog>
  );
}

export function EntryControls({ v, groups }: { v: EntryValues; groups: { groupId: string; code: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100 focus-within:opacity-100">
      <ActionButton action={() => setEntryShared(v.id, !v.shared)} variant="ghost" size="xs" title={v.shared ? 'Visible to colleagues — click to make private' : 'Private — click to show on your profile'}>
        {v.shared ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
      </ActionButton>
      <Dialog open={open} onOpenChange={setOpen} wide title="Edit contribution"
        trigger={<button className={btn('ghost', 'xs')} aria-label="Edit entry"><Pencil className="h-3.5 w-3.5" /></button>}>
        <EntryForm v={v} groups={groups} onDone={() => setOpen(false)} />
      </Dialog>
      <ActionButton action={() => deleteEntry(v.id)} variant="ghost" size="xs" confirm="Remove this entry from your record?" title="Remove entry"><Trash className="h-3.5 w-3.5" /></ActionButton>
    </div>
  );
}
