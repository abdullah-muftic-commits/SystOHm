'use client';
import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { ActionForm, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Card, Field, Input, Textarea, btn } from '@/components/ui';
import { updateDecision } from '../actions';

export function EditDecision({ id, values }: { id: string; values: { body: string; rationale: string | null; procedureNote: string | null; decidedOn: string | null; owner: { id: string; name: string } | null } }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button onClick={() => setOpen(true)} className={btn('ghost', 'sm')}><Pencil className="h-3.5 w-3.5" />Edit wording and details</button>;
  return (
    <Card className="p-5 animate-rise">
      <ActionForm action={updateDecision.bind(null, id)} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Decision"><Textarea name="decision_body" defaultValue={values.body} required className="min-h-24" /></Field>
        <Field label="Rationale"><Textarea name="rationale" defaultValue={values.rationale ?? ''} className="min-h-16" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Implementation owner"><PeoplePicker name="implementation_owner_id" single initial={values.owner ? [values.owner] : []} /></Field>
          <Field label="Date decided"><Input type="date" name="decided_on" defaultValue={values.decidedOn ?? ''} /></Field>
        </div>
        <Field label="Procedure note" hint="For formal bodies: which procedure applies."><Textarea name="procedure_note" defaultValue={values.procedureNote ?? ''} className="min-h-12" /></Field>
        <div className="flex justify-end gap-2"><button type="button" onClick={() => setOpen(false)} className={btn('ghost', 'sm')}>Cancel</button><SubmitButton size="sm">Save</SubmitButton></div>
      </ActionForm>
    </Card>
  );
}
