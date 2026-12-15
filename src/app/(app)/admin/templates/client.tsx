'use client';
import { useEffect, useState } from 'react';
import { Pencil, Archive, ArchiveRestore, Plus, Search, X, Copy } from 'lucide-react';
import { ActionForm, SubmitButton, ActionButton, Dialog } from '@/components/ui-client';
import { Field, Input, Textarea, btn } from '@/components/ui';
import { updateTemplate, setTemplateArchived, createTemplateFromResource } from '../actions';

export type TemplateRow = { id: string; kind: string; key: string; name: string; description: string | null; isSystem: boolean; archivedAt: string | null; uses: number };

export function TemplateControls({ t }: { t: TemplateRow }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <Dialog open={open} onOpenChange={setOpen} title={`Edit “${t.name}”`} description="The name and description are shown to members when they choose a template."
        trigger={<button type="button" className={btn('ghost', 'icon-sm')} aria-label={`Edit ${t.name}`} title="Edit name and description"><Pencil className="h-3.5 w-3.5" /></button>}>
        <ActionForm action={updateTemplate.bind(null, t.id)} onSuccess={() => setOpen(false)} className="space-y-3">
          <Field label="Name"><Input name="name" defaultValue={t.name} required maxLength={120} /></Field>
          <Field label="Description" hint="One sentence on when to use it."><Textarea name="description" defaultValue={t.description ?? ''} rows={3} maxLength={500} /></Field>
          <div className="flex justify-end"><SubmitButton size="sm">Save</SubmitButton></div>
        </ActionForm>
      </Dialog>
      {t.archivedAt ? (
        <ActionButton action={() => setTemplateArchived(t.id, false)} title="Restore template" variant="ghost" size="icon-sm"><ArchiveRestore className="h-3.5 w-3.5" /></ActionButton>
      ) : (
        <ActionButton action={() => setTemplateArchived(t.id, true)} title="Archive template"
          confirm={`Archive “${t.name}”? It will no longer be offered when creating new items. Items already created from it are not affected, and you can restore it at any time.`}
          variant="ghost" size="icon-sm"><Archive className="h-3.5 w-3.5" /></ActionButton>
      )}
    </div>
  );
}

const KINDS = ['document', 'map', 'page', 'database'];

export function NewTemplateButton() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ id: string; title: string; kind: string }[]>([]);
  const [picked, setPicked] = useState<{ id: string; title: string; kind: string } | null>(null);
  useEffect(() => {
    if (!q.trim()) { setRes([]); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=20`);
      if (r.ok) setRes((await r.json()).results.filter((x: { kind: string }) => KINDS.includes(x.kind)).slice(0, 8));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setPicked(null); setQ(''); } }} title="New template from an existing item"
      description="Copies the structure and content of a document, systems map, page or database you can open. Members will be able to start new items from it."
      trigger={<button type="button" className={btn('primary', 'sm')}><Plus className="h-3.5 w-3.5" />New template</button>}>
      <ActionForm action={createTemplateFromResource} onSuccess={() => setOpen(false)} className="space-y-3">
        <input type="hidden" name="resource_id" value={picked?.id ?? ''} />
        <Field label="Copy from">
          <div className="relative">
            {picked ? (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-sm">
                <Copy className="h-3.5 w-3.5 text-muted" /><span className="flex-1 truncate">{picked.title}</span><span className="text-xs text-muted">{picked.kind}</span>
                <button type="button" onClick={() => setPicked(null)} aria-label="Choose another item" className="text-muted hover:text-danger"><X className="h-3.5 w-3.5" /></button>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3"><Search className="h-3.5 w-3.5 text-muted" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search documents, maps, pages, databases…" aria-label="Search for an item to copy" className="h-9 flex-1 bg-transparent text-sm outline-none" autoFocus /></div>
            )}
            {!picked && res.length > 0 && (
              <ul className="absolute z-30 mt-1 w-full rounded-xl border border-line bg-surface p-1 shadow-lift">{res.map((r) => (
                <li key={r.id}><button type="button" onClick={() => { setPicked(r); setQ(''); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface-2">
                  <span className="flex-1 truncate">{r.title}</span><span className="text-xs text-muted">{r.kind}</span></button></li>
              ))}</ul>
            )}
            {!picked && q.trim() && res.length === 0 && <p className="mt-1 text-xs text-muted">No documents, maps, pages or databases match.</p>}
          </div>
        </Field>
        <Field label="Template name"><Input name="name" required maxLength={120} placeholder="e.g. Case study write-up" /></Field>
        <Field label="Description"><Textarea name="description" rows={2} maxLength={500} /></Field>
        <p className="text-xs text-muted">Check the copied item for confidential or personal content first: every member can see templates.</p>
        <div className="flex justify-end"><SubmitButton size="sm" disabled={!picked}>Create template</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}
