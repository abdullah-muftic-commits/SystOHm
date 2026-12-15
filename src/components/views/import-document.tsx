'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { FileUp } from 'lucide-react';
import { Dialog, useToast } from '@/components/ui-client';
import { Field, Input, Select, btn } from '@/components/ui';
import { importDocument } from '@/app/(app)/docs/actions';

export function ImportDocument({ groupId }: { groupId?: string }) {
  const [open, setOpen] = useState(false);
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) setWarnings(null); }} title="Import a document"
      description="Word (.docx), Markdown (.md), HTML or plain text become editable, collaborative documents. Layout-specific features are not carried over — you will see what was left out."
      trigger={<button className={btn('secondary', 'sm')}><FileUp className="h-4 w-4" />Import</button>}>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (groupId) fd.set('group_id', groupId);
        start(async () => {
          const r = await importDocument(fd);
          if (!r.ok) { toast('error', r.error); return; }
          const { id, warnings } = r.data as { id: string; warnings: string[] };
          if (warnings.length) { setWarnings(warnings); setTimeout(() => router.push(`/docs/${id}`), 3500); }
          else router.push(`/docs/${id}`);
        });
      }}>
        <Field label="File"><input type="file" name="file" accept=".docx,.md,.markdown,.txt,.html,.htm" required className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-primary" /></Field>
        <Field label="Title" hint="Leave empty to use the file name"><Input name="title" /></Field>
        {groupId && <Field label="Visibility"><Select name="visibility" defaultValue="group"><option value="group">Working Group</option><option value="private">Private</option><option value="action">Whole Action</option></Select></Field>}
        {warnings && <div className="rounded-xl border border-ochre/40 bg-ochre/10 p-3 text-xs text-ink-2 animate-fade-in"><b>Imported. Please note:</b><ul className="mt-1 list-disc pl-4">{warnings.map((w) => <li key={w}>{w}</li>)}</ul><p className="mt-1 text-muted">Opening the document…</p></div>}
        <div className="flex justify-end"><button className={btn('primary')} disabled={pending}>{pending ? 'Importing…' : 'Import'}</button></div>
      </form>
    </Dialog>
  );
}
