'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Download, BadgeCheck, LockOpen, Send, Bookmark as Flag, History } from 'lucide-react';
import { Dialog, ActionForm, SubmitButton, Menu, MenuItem, MenuLabel, useToast } from '@/components/ui-client';
import { PeoplePicker } from '@/components/resource-client';
import { Field, Textarea, Input, btn } from '@/components/ui';
import { requestReview, approveDocument, unlockDocument, saveNamedVersion } from '../actions';
import { renameResource } from '../../resource-actions';

export function DocTitle({ id, title, canEdit }: { id: string; title: string; canEdit: boolean }) {
  const [v, setV] = useState(title);
  const [, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  if (!canEdit) return <h1 className="font-display text-2xl font-semibold leading-tight text-ink sm:text-3xl">{title}</h1>;
  return (
    <input value={v} onChange={(e) => setV(e.target.value)} aria-label="Document title"
      onBlur={() => { if (v.trim() && v !== title) start(async () => { const r = await renameResource(id, v); if (!r.ok) { toast('error', r.error); setV(title); } else router.refresh(); }); }}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className="w-full rounded-lg bg-transparent font-display text-2xl font-semibold leading-tight text-ink outline-none transition hover:bg-surface-2/60 focus:bg-surface focus:ring-3 focus:ring-primary/15 sm:text-3xl" />
  );
}

export function DocActions({ id, status, locked, canEdit, canApprove, level, versions }: { id: string; status: string; locked: boolean; canEdit: boolean; canApprove: boolean; level: number; versions: number }) {
  const [dlg, setDlg] = useState<null | 'review' | 'approve' | 'unlock' | 'version'>(null);
  const router = useRouter();
  const close = () => setDlg(null);
  return (
    <>
      {canEdit && !locked && status !== 'under_review' && <button className={btn('secondary', 'sm')} onClick={() => setDlg('review')}><Send className="h-4 w-4" />Request review</button>}
      {canApprove && !locked && <button className={btn('primary', 'sm')} onClick={() => setDlg('approve')}><BadgeCheck className="h-4 w-4" />Approve</button>}
      {locked && (canApprove || level >= 4) && <button className={btn('secondary', 'sm')} onClick={() => setDlg('unlock')}><LockOpen className="h-4 w-4" />Reopen</button>}
      <Menu trigger={<button className={btn('ghost', 'sm')}><Download className="h-4 w-4" />Export</button>}>
        <MenuLabel>Download a copy</MenuLabel>
        <MenuItem onSelect={() => { window.location.href = `/api/docs/${id}/export?format=docx`; }}>Word (.docx)</MenuItem>
        <MenuItem onSelect={() => { window.location.href = `/api/docs/${id}/export?format=md`; }}>Markdown (.md)</MenuItem>
        <MenuItem onSelect={() => { window.location.href = `/api/docs/${id}/export?format=html`; }}>HTML (.html)</MenuItem>
        <MenuItem onSelect={() => window.open(`/api/docs/${id}/export?format=print`, '_blank')}>PDF (print to PDF)</MenuItem>
      </Menu>
      <Menu trigger={<button className={btn('ghost', 'sm')}><History className="h-4 w-4" aria-hidden />{versions}<span className="sr-only"> saved versions</span></button>}>
        <MenuItem icon={<History />} onSelect={() => router.push(`/docs/${id}/versions`)}>Version history & compare</MenuItem>
        {canEdit && !locked && <MenuItem icon={<Flag />} onSelect={() => setDlg('version')}>Name the current version…</MenuItem>}
      </Menu>

      <Dialog open={dlg === 'review'} onOpenChange={(o) => !o && close()} title="Request a review" description="Reviewers get comment access and a notification. The document status changes to “Under review”.">
        <ActionForm action={requestReview.bind(null, id)} onSuccess={close} className="space-y-3">
          <Field label="Reviewers"><PeoplePicker name="reviewers" placeholder="Search members…" /></Field>
          <Field label="Note (optional)"><Textarea name="note" placeholder="What should reviewers focus on?" /></Field>
          <div className="flex justify-end"><SubmitButton>Send request</SubmitButton></div>
        </ActionForm>
      </Dialog>
      <Dialog open={dlg === 'approve'} onOpenChange={(o) => !o && close()} title="Approve this document" description="Approval saves an approval version, marks the document as approved and locks it against further editing. Comments remain possible.">
        <ActionForm action={approveDocument.bind(null, id)} onSuccess={close} className="space-y-3">
          <Field label="Approval note (optional)"><Input name="note" placeholder="e.g. Approved at WG1 meeting of 3 March" /></Field>
          <div className="flex justify-end"><SubmitButton>Approve and lock</SubmitButton></div>
        </ActionForm>
      </Dialog>
      <Dialog open={dlg === 'unlock'} onOpenChange={(o) => !o && close()} title="Reopen for editing" description="The approved version stays in the history. The reason is recorded in the audit trail.">
        <ActionForm action={unlockDocument.bind(null, id)} onSuccess={close} className="space-y-3">
          <Field label="Reason" required><Textarea name="reason" required placeholder="Why does the approved text need changing?" /></Field>
          <div className="flex justify-end"><SubmitButton>Reopen</SubmitButton></div>
        </ActionForm>
      </Dialog>
      <NameVersion open={dlg === 'version'} onClose={close} id={id} />
    </>
  );
}

function NameVersion({ open, onClose, id }: { open: boolean; onClose: () => void; id: string }) {
  const [name, setName] = useState('');
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Name this version" description="Named versions are easy to find and compare later.">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await saveNamedVersion(id, name); toast(r.ok ? 'success' : 'error', r.ok ? 'Version saved' : r.error); if (r.ok) { setName(''); onClose(); } }); }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Draft sent to MC" autoFocus />
        <div className="flex justify-end"><button className={btn('primary')} disabled={pending}>Save version</button></div>
      </form>
    </Dialog>
  );
}
