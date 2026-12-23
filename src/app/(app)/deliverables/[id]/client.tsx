'use client';
import { useState } from 'react';
import { Pencil, Plus } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Card, Field, Input, Select, Textarea, btn } from '@/components/ui';
import { updateDeliverable, setContributor } from '../actions';
import { CREDIT_ROLES } from '@/lib/labels';

export function DeliverableEditor({ id, values, periods, outputs }: { id: string; values: { description: string | null; dueDate: string | null; method: string; manual: number | null; periodId: string | null; status: string; finalOutputId: string | null; responsible: { id: string; name: string } | null }; periods: { id: string; code: string }[]; outputs: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState(values.method);
  if (!open) return <button onClick={() => setOpen(true)} className={btn('ghost', 'sm')}><Pencil className="h-3.5 w-3.5" />Edit details, progress and status</button>;
  return (
    <Card className="p-5 animate-rise">
      <ActionForm action={updateDeliverable.bind(null, id)} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Description"><Textarea name="description" defaultValue={values.description ?? ''} /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Due date"><Input type="date" name="due_date" defaultValue={values.dueDate ?? ''} /></Field>
          <Field label="Grant period"><Select name="grant_period_id" defaultValue={values.periodId ?? ''}><option value="">—</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</Select></Field>
          <Field label="Status"><Select name="status" defaultValue={values.status}><option value="working">Working</option><option value="submitted">Submitted</option><option value="approved">Approved</option><option value="archived">Archived</option></Select></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Measure progress by"><Select name="progress_method" value={method} onChange={(e) => setMethod(e.target.value)}><option value="tasks">Linked tasks completed</option><option value="milestones">Linked milestones achieved</option><option value="manual">Manual estimate</option></Select></Field>
          {method === 'manual' && <Field label="Manual progress (%)"><Input type="number" min={0} max={100} name="manual_progress" defaultValue={values.manual ?? 0} /></Field>}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Responsible person"><PeoplePicker name="responsible_user_id" single initial={values.responsible ? [values.responsible] : []} /></Field>
          <Field label="Final output"><Select name="final_output_id" defaultValue={values.finalOutputId ?? ''}><option value="">—</option>{outputs.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}</Select></Field>
        </div>
        <div className="flex justify-end gap-2"><button type="button" className={btn('ghost', 'sm')} onClick={() => setOpen(false)}>Cancel</button><SubmitButton size="sm">Save</SubmitButton></div>
      </ActionForm>
    </Card>
  );
}

export function ContributorEditor({ id }: { id: string }) {
  return (
    <Dialog title="Record a contribution" description="Choose the CRediT roles that describe what the person did. Clear all roles to remove them." trigger={<button className={btn('ghost', 'sm')}><Plus className="h-4 w-4" />Record contribution</button>}>
      <ActionForm action={setContributor.bind(null, id)} className="space-y-3">
        <Field label="Person"><PeoplePicker name="user_id" single /></Field>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">{CREDIT_ROLES.map((c) => <label key={c} className="flex items-center gap-2 text-sm"><input type="checkbox" name="credit_roles" value={c} />{c}</label>)}</div>
        <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
