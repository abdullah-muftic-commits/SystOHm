'use client';
import { useState } from 'react';
import { Plus, Gavel } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { createDecision, setDecisionStatus, castVote } from '@/app/(app)/decisions/actions';
import { cn } from '@/lib/utils';

export function NewDecisionButton({ groups, defaultGroup, canMc, openInitially }: { groups: { id: string; code: string; name: string }[]; defaultGroup: string | null; canMc: boolean; openInitially?: boolean }) {
  const [open, setOpen] = useState(!!openInitially);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="Record a decision" description="Decisions start as drafts. Consultation, voting and the formal outcome are recorded step by step, with a full history."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />New decision</button>}>
      <ActionForm action={createDecision} className="space-y-3">
        <Field label="Title" required><Input name="title" required autoFocus placeholder="e.g. Use a shared reference library for all WGs" /></Field>
        <Field label="The decision" required hint="State it so someone outside the meeting understands it."><Textarea name="decision_body" required className="min-h-24" /></Field>
        <Field label="Rationale"><Textarea name="rationale" className="min-h-16" placeholder="Why, and which alternatives were considered" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Decision-making body"><Select name="group_id" defaultValue={defaultGroup ?? groups[0]?.id ?? ''}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>
          <Field label="Type"><Select name="decision_type" defaultValue="group"><option value="informal">Informal agreement</option><option value="group">Working Group decision</option><option value="core_group">Core Group decision</option>{canMc && <option value="mc">Management Committee decision</option>}</Select></Field>
          <Field label="Visible to"><Select name="visibility" defaultValue="action"><option value="action">Whole Action</option><option value="group">Group only</option></Select></Field>
        </div>
        <Field label="Implementation owner"><PeoplePicker name="implementation_owner_id" single /></Field>
        <div className="flex justify-end"><SubmitButton><Gavel className="h-4 w-4" />Create draft</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

const LABEL: Record<string, string> = { consultation: 'Open consultation', voting: 'Open voting', approved: 'Record approval', rejected: 'Record rejection', withdrawn: 'Withdraw', draft: 'Back to draft', superseded: 'Mark superseded', amended: 'Mark amended' };

export function DecisionWorkflow({ id, next, decisions }: { id: string; next: string[]; decisions: { id: string; title: string }[] }) {
  const [target, setTarget] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      {next.map((s) => (
        <button key={s} onClick={() => setTarget(s)} className={btn(s === 'approved' ? 'primary' : s === 'rejected' || s === 'withdrawn' ? 'danger' : 'secondary', 'sm')}>{LABEL[s] ?? s}</button>
      ))}
      {target && (
        <Dialog open onOpenChange={(o) => !o && setTarget(null)} title={LABEL[target]} description={target === 'approved' || target === 'rejected' ? 'The outcome, date and your name are recorded permanently in the audit trail.' : undefined}>
          <ActionForm action={setDecisionStatus.bind(null, id, target)} onSuccess={() => setTarget(null)} className="space-y-3">
            {target === 'voting' && <Field label="Voting closes"><Input type="datetime-local" name="voting_closes_at" /></Field>}
            {(target === 'approved' || target === 'rejected') && <Field label="Outcome (optional)" hint="e.g. 9 for, 1 abstention; approved at the MC meeting of 12 March."><Textarea name="outcome" className="min-h-16" /></Field>}
            {target === 'superseded' && <Field label="Superseded by"><Select name="superseded_by"><option value="">—</option>{decisions.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</Select></Field>}
            <div className="flex justify-end"><SubmitButton variant={target === 'rejected' || target === 'withdrawn' ? 'danger' : 'primary'}>Confirm</SubmitButton></div>
          </ActionForm>
        </Dialog>
      )}
    </div>
  );
}

export function VoteForm({ id, mine }: { id: string; mine: string | null }) {
  const [v, setV] = useState(mine ?? '');
  return (
    <ActionForm action={castVote.bind(null, id)} className="space-y-3">
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Your vote">
        {[['for', 'For', 'bg-success'], ['against', 'Against', 'bg-danger'], ['abstain', 'Abstain', 'bg-muted']].map(([k, l, c]) => (
          <label key={k} className={cn('flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition', v === k ? 'border-primary bg-primary-soft text-ink shadow-sm' : 'border-line text-ink-2 hover:border-line-strong')}>
            <input type="radio" name="vote" value={k} checked={v === k} onChange={() => setV(k)} className="sr-only" /><span className={cn('h-2.5 w-2.5 rounded-full', c)} />{l}
          </label>
        ))}
      </div>
      <Input name="comment" placeholder="Comment (optional)" />
      <div className="flex justify-end"><SubmitButton size="sm">{mine ? 'Change vote' : 'Cast vote'}</SubmitButton></div>
    </ActionForm>
  );
}
