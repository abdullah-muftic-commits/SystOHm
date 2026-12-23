'use client';
import { useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { createDeliverable, createMilestone, saveGrantPeriod } from '@/app/(app)/deliverables/actions';

type G = { id: string; code: string; name: string };

export function NewDeliverableButton({ groups, periods, canOfficial, defaultGroup, openInitially }: { groups: G[]; periods: { id: string; code: string }[]; canOfficial: boolean; defaultGroup: string | null; openInitially?: boolean }) {
  const [open, setOpen] = useState(!!openInitially);
  const [official, setOfficial] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="Add a deliverable" description="Use this for official deliverables from the Memorandum of Understanding (authorised managers only) or for internal working outputs."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />Deliverable</button>}>
      <ActionForm action={createDeliverable} className="space-y-3">
        {canOfficial && (
          <label className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary-soft/40 p-3 text-sm">
            <input type="checkbox" name="is_official" checked={official} onChange={(e) => setOfficial(e.target.checked)} className="mt-0.5" />
            <span><b>This is an official deliverable</b><span className="block text-xs text-muted">Copy the code, title and due date exactly from the Memorandum of Understanding.</span></span>
          </label>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_1fr]">
          <Field label="Code" required><Input name="code" required placeholder={official ? 'D1' : 'WG1-O1'} /></Field>
          <Field label="Title" required><Input name="title" required /></Field>
        </div>
        {official && <Field label="Official source" required hint="e.g. “MoU, Section 4.1.2, Deliverable D1.1”"><Input name="official_source" required /></Field>}
        <Field label="Description"><Textarea name="description" className="min-h-14" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Responsible group"><Select name="group_id" defaultValue={defaultGroup ?? groups[0]?.id ?? ''}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</Select></Field>
          <Field label="Due date"><Input type="date" name="due_date" /></Field>
          <Field label="Grant period"><Select name="grant_period_id" defaultValue=""><option value="">—</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</Select></Field>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Responsible person"><PeoplePicker name="responsible_user_id" single /></Field>
          <Field label="Measure progress by"><Select name="progress_method" defaultValue="tasks"><option value="tasks">Linked tasks completed</option><option value="milestones">Linked milestones achieved</option><option value="manual">Manual estimate</option></Select></Field>
        </div>
        <div className="flex justify-end"><SubmitButton>Add deliverable</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function NewMilestoneButton({ groups, periods, deliverables, defaultGroup }: { groups: G[]; periods: { id: string; code: string }[]; deliverables: { id: string; label: string }[]; defaultGroup: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Add a milestone" trigger={<button className={btn('secondary', 'sm')}><Plus className="h-4 w-4" />Milestone</button>}>
      <ActionForm action={createMilestone} onSuccess={() => setOpen(false)} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[7rem_1fr]"><Field label="Code"><Input name="code" placeholder="M1" /></Field><Field label="Title" required><Input name="title" required /></Field></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Group"><Select name="group_id" defaultValue={defaultGroup ?? groups[0]?.id ?? ''}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}</Select></Field>
          <Field label="Date" required><Input type="date" name="due_date" required /></Field>
          <Field label="Grant period"><Select name="grant_period_id" defaultValue=""><option value="">—</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}</Select></Field>
        </div>
        <Field label="Contributes to deliverable"><Select name="deliverable_id" defaultValue=""><option value="">—</option>{deliverables.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select></Field>
        <div className="flex justify-end"><SubmitButton>Add milestone</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function GrantPeriodsEditor({ periods, canEdit }: { periods: { id: string; code: string; name: string; startsOn: string; endsOn: string; notes: string | null }[]; canEdit: boolean }) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {periods.map((p) => (
          <div key={p.id} className="rounded-xl border border-line p-3 text-sm">
            <div className="flex items-center gap-2"><b className="text-ink">{p.code}</b><span className="text-muted">{p.name}</span>
              {canEdit && <PeriodDialog p={p} trigger={<button className="ml-auto text-muted hover:text-ink" aria-label={`Edit ${p.code}`}><Pencil className="h-3.5 w-3.5" /></button>} />}</div>
            <p className="mt-1 text-xs text-muted">{p.startsOn} → {p.endsOn}</p>{p.notes && <p className="mt-1 text-xs text-ink-2">{p.notes}</p>}
          </div>
        ))}
      </div>
      {canEdit && <PeriodDialog trigger={<button className={btn('ghost', 'sm')}><Plus className="h-4 w-4" />Add grant period</button>} />}
      <p className="text-xs text-muted">Dates follow the Action’s official schedule (23 Oct 2026 – 22 Oct 2030). Check them against your grant agreement.</p>
    </div>
  );
}

function PeriodDialog({ p, trigger }: { p?: { id: string; code: string; name: string; startsOn: string; endsOn: string; notes: string | null }; trigger: React.ReactNode }) {
  return (
    <Dialog title={p ? `Edit ${p.code}` : 'Add grant period'} trigger={trigger}>
      <ActionForm action={saveGrantPeriod} className="space-y-3">
        {p && <input type="hidden" name="id" value={p.id} />}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[6rem_1fr]"><Field label="Code"><Input name="code" defaultValue={p?.code} required /></Field><Field label="Name"><Input name="name" defaultValue={p?.name} required /></Field></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Starts"><Input type="date" name="starts_on" defaultValue={p?.startsOn} required /></Field><Field label="Ends"><Input type="date" name="ends_on" defaultValue={p?.endsOn} required /></Field></div>
        <Field label="Notes"><Textarea name="notes" defaultValue={p?.notes ?? ''} /></Field>
        <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
