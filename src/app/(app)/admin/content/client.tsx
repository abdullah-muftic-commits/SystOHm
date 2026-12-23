'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, X, Save, ArrowUp, ArrowDown } from 'lucide-react';
import { ActionForm, SubmitButton, useToast } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { saveCategories, saveMetadataFields, saveTaskSettings, saveWorkflow } from '../actions';

const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'field';

export function CategoriesForm({ items }: { items: string[] }) {
  return (
    <ActionForm action={saveCategories} className="space-y-3">
      <Field label="One category per line" hint="Renaming a category does not change items already filed under the old name."><Textarea name="items" defaultValue={items.join('\n')} className="min-h-56 font-mono text-xs" /></Field>
      <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save categories</SubmitButton></div>
    </ActionForm>
  );
}

type MF = { key: string; label: string; type: 'text' | 'date' | 'select' | 'url'; options?: string[] };
export function MetadataFieldsEditor({ fields }: { fields: MF[] }) {
  const [list, setList] = useState<MF[]>(fields);
  const [pending, start] = useTransition();
  const toast = useToast(); const router = useRouter();
  const upd = (i: number, p: Partial<MF>) => setList((l) => l.map((f, j) => (j === i ? { ...f, ...p } : f)));
  return (
    <div className="space-y-3">
      {list.length === 0 && <p className="text-sm text-muted">No custom fields yet. Fields appear in the Details panel of files and documents.</p>}
      {list.map((f, i) => (
        <div key={i} className="grid grid-cols-1 items-end gap-2 rounded-xl border border-line p-3 sm:grid-cols-[1fr_9rem_8rem_auto] animate-pop">
          <Field label="Label"><Input value={f.label} onChange={(e) => upd(i, { label: e.target.value, key: fields[i]?.key ?? slug(e.target.value) })} placeholder="e.g. Funding source" /></Field>
          <Field label="Type"><Select value={f.type} onChange={(e) => upd(i, { type: e.target.value as MF['type'] })}><option value="text">Text</option><option value="date">Date</option><option value="select">Choice</option><option value="url">Link / DOI</option></Select></Field>
          <Field label="Key"><Input value={f.key} onChange={(e) => upd(i, { key: slug(e.target.value) })} className="font-mono text-xs" /></Field>
          <button type="button" onClick={() => setList((l) => l.filter((_, j) => j !== i))} className={btn('ghost', 'icon-sm')} aria-label="Remove field"><X className="h-4 w-4" /></button>
          {f.type === 'select' && <div className="sm:col-span-4"><Field label="Choices (comma-separated)"><Input value={(f.options ?? []).join(', ')} onChange={(e) => upd(i, { options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field></div>}
        </div>
      ))}
      <div className="flex justify-between">
        <button type="button" className={btn('secondary', 'sm')} onClick={() => setList((l) => [...l, { key: `field_${l.length + 1}`, label: '', type: 'text' }])}><Plus className="h-3.5 w-3.5" />Add field</button>
        <button type="button" className={btn('primary', 'sm')} disabled={pending} onClick={() => start(async () => { const r = await saveMetadataFields(list); if (!r.ok) toast('error', r.error); else { toast('success', 'Metadata fields saved'); router.refresh(); } })}><Save className="h-3.5 w-3.5" />Save fields</button>
      </div>
    </div>
  );
}

type St = { key: string; label: string; color: string };
export function TaskSettingsEditor({ statuses, priorities, usage }: { statuses: St[]; priorities: { key: string; label: string }[]; usage: Record<string, number> }) {
  const [st, setSt] = useState(statuses);
  const [pr, setPr] = useState(priorities);
  const [pending, start] = useTransition();
  const toast = useToast(); const router = useRouter();
  const mv = <T,>(arr: T[], i: number, d: number) => { const n = [...arr]; const j = i + d; if (j < 0 || j >= n.length) return arr; [n[i], n[j]] = [n[j], n[i]]; return n; };
  return (
    <div className="space-y-6">
      <div>
        <div className="mb-2 text-sm font-medium text-ink">Statuses <span className="font-normal text-muted">— the columns of every task board, left to right</span></div>
        <ul className="space-y-1.5">{st.map((s, i) => (
          <li key={i} className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5">
            <input type="color" value={s.color} onChange={(e) => setSt(st.map((x, j) => j === i ? { ...x, color: e.target.value } : x))} className="h-7 w-8 cursor-pointer rounded border border-line" aria-label="Colour" />
            <Input value={s.label} onChange={(e) => setSt(st.map((x, j) => j === i ? { ...x, label: e.target.value, key: statuses.some((o) => o.key === x.key) ? x.key : slug(e.target.value) } : x))} className="h-8 flex-1" />
            <code className="w-28 truncate text-[11px] text-muted">{s.key}</code>
            <span className="w-16 text-right text-[11px] text-muted">{usage[s.key] ?? 0} tasks</span>
            <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => setSt(mv(st, i, -1))} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
            <button type="button" className={btn('ghost', 'icon-sm')} onClick={() => setSt(mv(st, i, 1))} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
            <button type="button" className={btn('ghost', 'icon-sm')} disabled={s.key === 'completed' || (usage[s.key] ?? 0) > 0} title={s.key === 'completed' ? 'Required' : (usage[s.key] ?? 0) > 0 ? 'Still used by tasks' : 'Remove'} onClick={() => setSt(st.filter((_, j) => j !== i))} aria-label="Remove status"><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}</ul>
        <button type="button" className={btn('ghost', 'sm', 'mt-2')} onClick={() => setSt([...st, { key: `status_${st.length + 1}`, label: 'New status', color: '#9A8F80' }])}><Plus className="h-3.5 w-3.5" />Add status</button>
      </div>
      <div>
        <div className="mb-2 text-sm font-medium text-ink">Priorities</div>
        <div className="flex flex-wrap gap-2">{pr.map((p, i) => (
          <span key={i} className="flex items-center gap-1 rounded-full border border-line bg-surface py-0.5 pl-3 pr-1">
            <input value={p.label} onChange={(e) => setPr(pr.map((x, j) => j === i ? { ...x, label: e.target.value } : x))} className="w-20 bg-transparent text-sm outline-none" aria-label="Priority label" />
            <button type="button" onClick={() => setPr(pr.filter((_, j) => j !== i))} className="rounded-full p-1 text-muted hover:text-danger" aria-label="Remove priority" disabled={pr.length <= 1}><X className="h-3 w-3" /></button>
          </span>
        ))}<button type="button" className={btn('ghost', 'xs')} onClick={() => setPr([...pr, { key: `p${pr.length + 1}`, label: 'New' }])}><Plus className="h-3 w-3" /></button></div>
      </div>
      <div className="flex justify-end"><button className={btn('primary')} disabled={pending} onClick={() => start(async () => { const r = await saveTaskSettings(st, pr); if (!r.ok) toast('error', r.error); else { toast('success', 'Task settings saved'); router.refresh(); } })}><Save className="h-4 w-4" />Save task settings</button></div>
    </div>
  );
}

export function WorkflowForm({ v }: { v: { requireReviewBeforeApproval: boolean; approvers: string } }) {
  return (
    <ActionForm action={saveWorkflow} className="space-y-4">
      <label className="flex items-start gap-3 rounded-xl border border-line p-3"><input type="checkbox" name="requireReview" defaultChecked={v.requireReviewBeforeApproval} className="mt-0.5 accent-[var(--primary)]" />
        <span><span className="text-sm font-medium text-ink">Require a review before approval</span><span className="block text-xs text-muted">A document must be sent for review before it can be approved and locked.</span></span></label>
      <Field label="Who may approve group documents">
        <Select name="approvers" defaultValue={v.approvers}>
          <option value="group_leaders">Group leaders and people with “Approve documents”</option>
          <option value="group_leaders_and_coordinators">…and coordinators with full access to the group</option>
          <option value="document_managers">…and anyone who manages the document</option>
        </Select>
      </Field>
      <p className="text-xs text-muted">Formal Management Committee decisions are always recorded by holders of “Record MC decisions”, whatever is chosen here.</p>
      <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save workflow</SubmitButton></div>
    </ActionForm>
  );
}
