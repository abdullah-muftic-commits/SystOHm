'use client';
import { useEffect, useState } from 'react';
import { Plus, Send, Check, X, MessageSquareReply } from 'lucide-react';
import { ActionForm, Dialog, SubmitButton } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { outcomeChoices, createRequest, respondToRequest, setRequestStatus, addRequestPeople } from '@/app/(app)/hub/actions';
import { cn } from '@/lib/utils';
import { REQUEST_TYPES } from '@/lib/labels';

type G = { id: string; code: string; name: string; color: string };

export function NewRequestButton({ myGroups, allGroups, openInitially, defaultTarget }: { myGroups: G[]; allGroups: G[]; openInitially?: boolean; defaultTarget?: string }) {
  const [open, setOpen] = useState(!!openInitially);
  const [from, setFrom] = useState(myGroups[0]?.id ?? '');
  const [targets, setTargets] = useState<string[]>(defaultTarget ? [defaultTarget] : []);
  return (
    <Dialog open={open} onOpenChange={setOpen} wide title="Ask another group for help" description="A structured request is visible to the groups involved, has its own discussion channel, and is tracked until it is closed."
      trigger={<button className={btn('primary', 'sm')}><Plus className="h-4 w-4" />New request</button>}>
      <ActionForm action={createRequest} className="space-y-4">
        <Field label="What do you need?" required><Input name="title" required autoFocus placeholder="e.g. Review of our interview guide by WG3" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr]">
          <Field label="Asking on behalf of"><Select name="requesting_group_id" value={from} onChange={(e) => { setFrom(e.target.value); setTargets((t) => t.filter((x) => x !== e.target.value)); }}>
            {myGroups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>
          <Field label="Ask" hint="Pick one or more groups.">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Groups to ask">
              {allGroups.filter((g) => g.id !== from).map((g) => {
                const on = targets.includes(g.id);
                return (
                  <label key={g.id} className={cn('flex cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition', on ? 'border-transparent text-ink shadow-sm' : 'border-line text-ink-2 hover:border-line-strong')}
                    style={on ? { background: `color-mix(in oklab, ${g.color} 18%, transparent)`, boxShadow: `inset 0 0 0 1.5px ${g.color}` } : undefined}>
                    <input type="checkbox" name="target_groups" value={g.id} checked={on} onChange={() => setTargets((t) => on ? t.filter((x) => x !== g.id) : [...t, g.id])} className="sr-only" />
                    <span className="h-2 w-2 rounded-full" style={{ background: g.color }} />{g.code}
                  </label>
                );
              })}
            </div>
          </Field>
        </div>
        <Field label="Context" hint="What you are working on and why their help matters."><Textarea name="description" className="min-h-20" /></Field>
        <Field label="Expected contribution" hint="Be concrete: what, in which form, how much effort."><Textarea name="expected_contribution" className="min-h-16" placeholder="e.g. Two people to comment on the draft guide (about 2 hours each)" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Kind of help"><Select name="request_type" defaultValue="input">{Object.entries(REQUEST_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Priority"><Select name="priority" defaultValue="normal"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></Field>
          <Field label="Needed by"><Input type="date" name="due_date" /></Field>
        </div>
        <Field label="Specific people to involve (optional)" hint="Their group leaders are always notified."><PeoplePicker name="responders" /></Field>
        <div className="flex justify-end"><SubmitButton><Send className="h-4 w-4" />Send request</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

function OutcomeFields({ id }: { id: string }) {
  const [items, setItems] = useState<{ id: string; kind: string; title: string; versions: { id: string; label: string }[] }[]>([]);
  const [documentId, setDocument] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    outcomeChoices(id).then(result => {
      if (!active) return;
      if (result.ok) setItems(result.data ?? []);
      else setError(result.error);
      setLoading(false);
    }).catch(() => { if (active) { setLoading(false); setError('Could not load references.'); } });
    return () => { active = false; };
  }, [id]);
  const versions = items.find(i => i.id === documentId)?.versions ?? [];
  return <fieldset className="space-y-2 rounded-xl border border-line p-3">
    <legend className="px-1 text-sm font-medium">Evidence and deliverable (optional)</legend>
    <p className="text-xs text-muted">Links preserve existing access. Only include details in the summary that everyone on the request may read.</p>
    {loading ? <p>Loading references…</p> : error ? <p role="alert">{error}</p> :
    <>
      <Field label="Supporting document"><Select name="document" value={documentId} onChange={e => setDocument(e.target.value)}>
        <option value="">Choose a document</option>
        {items.filter(i => i.kind === 'document').map(i => <option key={i.id} value={i.id} disabled={!i.versions.length}>{i.title}{!i.versions.length && ' (no saved version)'}</option>)}
      </Select></Field>
      {documentId && <Field label="Saved version"><Select key={documentId} name="version" required defaultValue="">
        <option value="">Choose the version used</option>{versions.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
      </Select></Field>}
      {['decision', 'deliverable'].map(kind => <Field key={kind} label={kind === 'decision' ? 'Related decision' : 'Related deliverable'}>
        <Select name={kind}><option value="">None</option>{items.filter(i => i.kind === kind).map(i => <option key={i.id} value={i.id}>{i.title}</option>)}</Select>
      </Field>)}
    </>}
  </fieldset>;
}

export function TargetResponse({ id, groupId, code, status }: { id: string; groupId: string; code: string; status: string }) {
  const [mode, setMode] = useState<null | 'accepted' | 'declined' | 'responded'>(null);
  const title = mode === 'accepted' ? `Accept on behalf of ${code}` : mode === 'declined' ? `Decline on behalf of ${code}` : `Record ${code}'s response`;
  return (
    <div className="flex flex-wrap gap-1.5">
      {status === 'pending' && <button onClick={() => setMode('accepted')} className={btn('primary', 'xs')}><Check className="h-3.5 w-3.5" />Accept</button>}
      {status !== 'responded' && status !== 'declined' && <button onClick={() => setMode('responded')} className={btn('secondary', 'xs')}><MessageSquareReply className="h-3.5 w-3.5" />Responded</button>}
      {status !== 'declined' && status !== 'responded' && <button onClick={() => setMode('declined')} className={btn('danger-ghost', 'xs')}><X className="h-3.5 w-3.5" />Decline</button>}
      {mode && (
        <Dialog open onOpenChange={(o) => !o && setMode(null)} title={title}>
          <ActionForm action={respondToRequest.bind(null, id, groupId, mode)} onSuccess={() => setMode(null)} className="space-y-3">
            <Field label={mode === 'declined' ? 'Reason (shared with the requesting group)' : 'Note (optional)'} hint="Posted in the request's discussion channel.">
              <Textarea name="note" className="min-h-20" required={mode === 'declined'} placeholder={mode === 'accepted' ? 'e.g. Ana and Piotr will review by 10 March.' : mode === 'responded' ? 'Summarise what you provided and where to find it.' : ''} />
            </Field>
            {mode === 'responded' && <OutcomeFields id={id} />}
            <div className="flex justify-end"><SubmitButton variant={mode === 'declined' ? 'danger' : 'primary'}>Confirm</SubmitButton></div>
          </ActionForm>
        </Dialog>
      )}
    </div>
  );
}

const NEXT_LABEL: Record<string, string> = { in_progress: 'Mark in progress', awaiting_input: 'Waiting for input', completed: 'Close as completed', cancelled: 'Cancel request', open: 'Reopen' };
export function RequestWorkflow({ id, next }: { id: string; next: string[] }) {
  const [target, setTarget] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      {next.map((s) => <button key={s} onClick={() => setTarget(s)} className={btn(s === 'completed' ? 'primary' : s === 'cancelled' ? 'danger-ghost' : 'secondary', 'sm')}>{NEXT_LABEL[s] ?? s}</button>)}
      {target && (
        <Dialog open onOpenChange={(o) => !o && setTarget(null)} title={NEXT_LABEL[target]} description={target === 'completed' ? 'Record what came out of the collaboration, so others can find it later.' : undefined}>
          <ActionForm action={setRequestStatus.bind(null, id, target)} onSuccess={() => setTarget(null)} className="space-y-3">
            {(target === 'completed' || target === 'cancelled') && <Field label={target === 'completed' ? 'Outcome' : 'Reason (optional)'}><Textarea name="outcome" className="min-h-20" required={target === 'completed'} /></Field>}
            {target === 'completed' && <OutcomeFields id={id} />}
            <div className="flex justify-end"><SubmitButton variant={target === 'cancelled' ? 'danger' : 'primary'}>Confirm</SubmitButton></div>
          </ActionForm>
        </Dialog>
      )}
    </div>
  );
}

export function AddRequestPeople({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Involve people" trigger={<button className={btn('ghost', 'xs')}><Plus className="h-3.5 w-3.5" />Add</button>}>
      <ActionForm action={addRequestPeople.bind(null, id)} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="People"><PeoplePicker name="people" /></Field>
        <Field label="Side"><Select name="side" defaultValue="responder"><option value="responder">Helping (responder)</option><option value="requester">Asking (requester)</option></Select></Field>
        <div className="flex justify-end"><SubmitButton>Add</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
