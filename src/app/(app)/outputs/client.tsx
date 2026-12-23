'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Trash, Send, UploadCloud } from 'lucide-react';
import { Dialog, useToast, ActionButton } from '@/components/ui-client';
import { Field, Input, Textarea, Select, Checkbox, btn, Notice } from '@/components/ui';
import { prepareDeposit, updateDeposit, recordDoi, sendToZenodo } from './actions';
import type { DepositMetadata } from '@/lib/zenodo';

type Opt = readonly (readonly [string, string])[];

/** Metadata form for a Zenodo deposit. Authors are never filled in automatically without the preparer's confirmation. */
export function DepositForm({ resourceId, depositId, initial, licences, uploadTypes, trigger, suggested }: {
  resourceId: string; depositId?: string; initial: DepositMetadata; licences: Opt; uploadTypes: Opt; trigger: React.ReactNode;
  suggested?: { name: string; affiliation: string; orcid: string; role: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [m, setM] = useState<DepositMetadata>(initial);
  const [kw, setKw] = useState(initial.keywords.join(', '));
  const [confirm, setConfirm] = useState({ authors: !!depositId, rights: !!depositId });
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast(); const router = useRouter();
  const set = <K extends keyof DepositMetadata>(k: K, v: DepositMetadata[K]) => setM((x) => ({ ...x, [k]: v }));
  const setCreator = (i: number, k: 'name' | 'affiliation' | 'orcid', v: string) => set('creators', m.creators.map((c, j) => (j === i ? { ...c, [k]: v } : c)));
  const submit = () => start(async () => {
    setErr(null);
    const data = { ...m, keywords: kw.split(',').map((s) => s.trim()).filter(Boolean),
      creators: m.creators.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), affiliation: c.affiliation?.trim() ?? '', orcid: c.orcid?.trim() ?? '' })) };
    const r = depositId ? await updateDeposit(depositId, data) : await prepareDeposit(resourceId, data, confirm);
    if (!r.ok) { setErr(r.error); return; }
    toast('success', r.message ?? 'Saved'); setOpen(false); router.refresh();
  });
  const unused = (suggested ?? []).filter((s) => !m.creators.some((c) => c.name === s.name));
  return (
    <Dialog open={open} onOpenChange={setOpen} trigger={trigger} wide title={depositId ? 'Edit deposit metadata' : 'Prepare a Zenodo deposit'}
      description="This prepares the record only. Nothing is published until someone reviews the draft on Zenodo and publishes it there.">
      <div className="space-y-4">
        <Field label="Title" required><Input value={m.title} onChange={(e) => set('title', e.target.value)} maxLength={500} /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Type"><Select value={m.uploadType} onChange={(e) => set('uploadType', e.target.value)}>{uploadTypes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Licence"><Select value={m.licence} onChange={(e) => set('licence', e.target.value)}>{licences.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Publication date"><Input type="date" value={m.publicationDate} onChange={(e) => set('publicationDate', e.target.value)} /></Field>
        </div>
        <Field label="Abstract" hint="Shown on the Zenodo record. Separate paragraphs with a blank line." required>
          <Textarea rows={5} value={m.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium text-ink">Authors <span className="text-danger">*</span></legend>
          <p className="mb-2 text-xs text-muted">In citation order, as “Family name, Given names”. Agree the list with the authors first; the platform cannot determine authorship.</p>
          <ol className="space-y-2">
            {m.creators.map((c, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1.3fr)_minmax(0,1fr)_9.5rem_2rem] items-center gap-2">
                <span className="font-mono text-xs text-muted">{i + 1}.</span>
                <Input aria-label={`Author ${i + 1} name`} placeholder="Family name, Given names" value={c.name} onChange={(e) => setCreator(i, 'name', e.target.value)} />
                <Input aria-label={`Author ${i + 1} affiliation`} placeholder="Affiliation" value={c.affiliation ?? ''} onChange={(e) => setCreator(i, 'affiliation', e.target.value)} />
                <Input aria-label={`Author ${i + 1} ORCID iD`} placeholder="ORCID iD" className="font-mono text-xs" value={c.orcid ?? ''} onChange={(e) => setCreator(i, 'orcid', e.target.value)} />
                <button type="button" className={btn('ghost', 'icon')} aria-label={`Remove author ${i + 1}`} onClick={() => set('creators', m.creators.filter((_, j) => j !== i))}><Trash className="h-4 w-4" /></button>
              </li>
            ))}
          </ol>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className={btn('secondary', 'sm')} onClick={() => set('creators', [...m.creators, { name: '', affiliation: '', orcid: '' }])}><Plus className="h-3.5 w-3.5" />Add author</button>
            {unused.length > 0 && <span className="text-xs text-muted">Recorded contributors:</span>}
            {unused.map((s) => (
              <button key={s.name} type="button" title={`Recorded contribution: ${s.role}`} className="rounded-sm border border-line px-2 py-0.5 text-xs text-ink-2 hover:border-primary hover:text-primary"
                onClick={() => set('creators', [...m.creators.filter((c) => c.name.trim()), { name: s.name, affiliation: s.affiliation, orcid: s.orcid }])}>+ {s.name}</button>
            ))}
          </div>
        </fieldset>
        <Field label="Keywords" hint="Comma-separated."><Input value={kw} onChange={(e) => setKw(e.target.value)} /></Field>
        <Field label="Additional notes" hint="Funding acknowledgement and context. Check it matches your funding agreement."><Textarea rows={3} value={m.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
        {!depositId && (
          <div className="space-y-2 border-t border-line pt-4">
            <Checkbox checked={confirm.authors} onChange={(e) => setConfirm({ ...confirm, authors: e.target.checked })} label="The author list and order have been agreed with the authors." />
            <Checkbox checked={confirm.rights} onChange={(e) => setConfirm({ ...confirm, rights: e.target.checked })}
              label="This output may be published openly under the chosen licence, and it contains no confidential information or personal data that may not be published." />
          </div>
        )}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn('ghost')} onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" className={btn('primary')} disabled={pending || (!depositId && !(confirm.authors && confirm.rights))} onClick={submit}>{depositId ? 'Save metadata' : 'Prepare deposit'}</button>
        </div>
      </div>
    </Dialog>
  );
}

export function SendButton({ id, configured }: { id: string; configured: boolean }) {
  if (!configured) return null;
  return <ActionButton action={() => sendToZenodo(id)} variant="primary" confirm="Create a draft on Zenodo and upload the files? It will not be published until someone publishes it on Zenodo."><UploadCloud className="h-3.5 w-3.5" />Create Zenodo draft</ActionButton>;
}

export function DoiForm({ id }: { id: string }) {
  const [doi, setDoi] = useState('');
  const [pending, start] = useTransition();
  const toast = useToast(); const router = useRouter();
  return (
    <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); start(async () => {
      const r = await recordDoi(id, doi);
      if (!r.ok) return toast('error', r.error);
      toast('success', (r.data as { onItem: boolean }).onItem ? 'DOI recorded and added to the item' : 'DOI recorded. Ask the item’s managers to add it to the item.');
      setDoi(''); router.refresh();
    }); }}>
      <Input aria-label="DOI assigned by Zenodo" placeholder="10.5281/zenodo.…" className="h-8 w-52 font-mono text-xs" value={doi} onChange={(e) => setDoi(e.target.value)} />
      <button className={btn('secondary', 'sm')} disabled={pending || !doi.trim()}><Send className="h-3.5 w-3.5" />Record DOI</button>
    </form>
  );
}

export function ZenodoNotice({ configured, base }: { configured: boolean; base: string }) {
  return configured
    ? <Notice tone="info" title="Connected to Zenodo">Drafts are created on <span className="font-mono">{base.replace(/^https?:\/\//, '')}</span> with the Action’s account. Publishing always happens on Zenodo, by a person.</Notice>
    : <Notice tone="warning" title="Zenodo is not connected">You can prepare deposits and download a ready-to-upload package. To create drafts directly, the administrator sets ZENODO_TOKEN (see the deployment guide).</Notice>;
}
