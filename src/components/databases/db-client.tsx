'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, Plus, Settings2, History, LayoutTemplate, RotateCcw } from 'lucide-react';
import { Dialog, ActionForm, SubmitButton, Menu, MenuItem, useToast } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { createDatabase, updateDatabaseInfo, restoreSchema } from '@/app/(app)/databases/actions';
import { createTemplateFromResource } from '@/app/(app)/admin/actions';
import { cn } from '@/lib/utils';

export type DbTemplateOption = { key: string; label: string; description: string; icon: string };

export function NewDatabaseDialog({ groups, defaultGroup, templates, canAction, trigger, initiallyOpen }: {
  groups: { id: string; code: string; name: string }[]; defaultGroup?: string | null; templates: DbTemplateOption[]; canAction: boolean; trigger: React.ReactNode; initiallyOpen?: boolean;
}) {
  const [tpl, setTpl] = useState('blank');
  const [scope, setScope] = useState<'group' | 'action' | 'private'>(groups.length ? 'group' : 'private');
  const [own, setOwn] = useState(!!initiallyOpen);
  return (
    <Dialog open={own} onOpenChange={setOwn} trigger={trigger} wide title="New database"
      description="A database is a structured collection — literature, stakeholders, events, datasets — with fields you define and views to look at it from different angles.">
      <ActionForm action={createDatabase} className="space-y-4">
        <input type="hidden" name="template" value={tpl} />
        <Field label="Title" required><Input name="title" required maxLength={300} autoFocus placeholder="e.g. Literature review — antimicrobial resistance" /></Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Where">
            <Select name="scope" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
              {groups.length > 0 && <option value="group">In a Working Group</option>}
              {canAction && <option value="action">Action-wide (all members)</option>}
              <option value="private">Private (only me, until shared)</option>
            </Select>
          </Field>
          {scope === 'group' && <Field label="Group"><Select name="group_id" defaultValue={defaultGroup ?? groups[0]?.id}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>}
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-2">Start from</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {templates.map((t) => (
              <button key={t.key} type="button" onClick={() => setTpl(t.key)} aria-pressed={tpl === t.key}
                className={cn('relative flex items-start gap-2.5 rounded-xl border p-3 text-left transition hover:shadow-sm', tpl === t.key ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-line bg-surface')}>
                <span className="text-xl leading-none">{t.icon}</span>
                <span className="min-w-0"><span className="block text-sm font-medium text-ink">{t.label}</span><span className="block text-xs text-muted">{t.description}</span></span>
                {tpl === t.key && <Check className="absolute right-2 top-2 h-4 w-4 text-primary" />}
              </button>
            ))}
          </div>
        </fieldset>
        {scope !== 'private' && (
          <label className="flex items-start gap-2.5 rounded-xl bg-surface-2/60 p-3 text-sm"><input type="checkbox" name="members_edit" defaultChecked className="mt-0.5 accent-[var(--primary)]" />
            <span><span className="text-ink">Everyone who can see it may add and edit records</span><span className="block text-xs text-muted">Changing fields always needs manage rights (you, group leaders and workspace editors).</span></span></label>
        )}
        <div className="flex justify-end"><SubmitButton><Plus className="h-4 w-4" />Create database</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export type SchemaEntry = { id: number; type: 'fields' | 'views'; at: string; by: string | null; summary: string; latest: boolean };

/** Database settings, history of field/view changes (restorable) and save-as-template. */
export function DatabaseMenu({ db, level, canTemplates, history }: {
  db: { id: string; title: string; description: string | null; icon: string | null; memberEdit: boolean; visibility: string }; level: number; canTemplates: boolean; history: SchemaEntry[];
}) {
  const [dlg, setDlg] = useState<null | 'settings' | 'history' | 'template'>(null);
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const close = (o: boolean) => { if (!o) setDlg(null); };
  if (level < 4 && !canTemplates) return null;
  return (
    <>
      <Menu trigger={<button type="button" className={btn('ghost', 'icon-sm')} aria-label="Database settings" title="Database settings"><Settings2 className="h-4 w-4" /></button>}>
        {level >= 4 && <MenuItem icon={<Settings2 />} onSelect={() => setDlg('settings')}>Settings…</MenuItem>}
        {level >= 4 && <MenuItem icon={<History />} onSelect={() => setDlg('history')}>History of fields and views…</MenuItem>}
        {canTemplates && <MenuItem icon={<LayoutTemplate />} onSelect={() => setDlg('template')}>Save as template…</MenuItem>}
      </Menu>
      <Dialog open={dlg === 'settings'} onOpenChange={close} title="Database settings">
        <ActionForm action={(fd) => updateDatabaseInfo(db.id, fd)} onSuccess={() => setDlg(null)} className="space-y-3">
          <div className="grid grid-cols-[5rem_1fr] gap-3">
            <Field label="Icon"><Input name="icon" defaultValue={db.icon ?? ''} maxLength={8} className="text-center text-xl" aria-describedby="db-icon-hint" /></Field>
            <Field label="Title" required><Input name="title" defaultValue={db.title} required maxLength={300} /></Field>
          </div>
          <p id="db-icon-hint" className="-mt-1 text-xs text-muted">Use an emoji as the icon, for example 📚 or 🤝.</p>
          <Field label="Description"><Textarea name="description" defaultValue={db.description ?? ''} rows={3} maxLength={2000} /></Field>
          {db.visibility !== 'private' && <label className="flex items-start gap-2.5 text-sm"><input type="checkbox" name="members_edit" defaultChecked={db.memberEdit} className="mt-0.5 accent-[var(--primary)]" />
            <span>Everyone who can see it may add and edit records<span className="block text-xs text-muted">This is a permission change and is recorded in the security audit.</span></span></label>}
          <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
        </ActionForm>
      </Dialog>
      <Dialog open={dlg === 'history'} onOpenChange={close} wide title="History of fields and views" description="Every change to this database's structure is recorded with who made it and the previous value. Restoring is itself recorded.">
        {history.length === 0 ? <p className="text-sm text-muted">No changes have been made since the database was created.</p> : (
          <ol className="divide-y divide-line">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><span className="font-medium text-ink">{h.type === 'fields' ? 'Fields changed' : 'Views changed'}</span>
                  <span className="block text-xs text-muted">{h.summary} · {h.by ?? 'Someone'} · {new Date(h.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</span></span>
                <button type="button" disabled={pending} className={btn('secondary', 'xs')} onClick={() => { if (!window.confirm(`Restore the ${h.type} as they were before this change?`)) return; start(async () => { const r = await restoreSchema(db.id, h.id, 'old'); if (r.ok) { toast('success', 'Restored'); setDlg(null); router.refresh(); } else toast('error', r.error); }); }}>
                  <RotateCcw className="h-3.5 w-3.5" />Restore previous
                </button>
                {!h.latest && <button type="button" disabled={pending} className={btn('ghost', 'xs')} onClick={() => start(async () => { const r = await restoreSchema(db.id, h.id, 'new'); if (r.ok) { toast('success', 'Re-applied'); setDlg(null); router.refresh(); } else toast('error', r.error); })}>Re-apply this version</button>}
              </li>
            ))}
          </ol>
        )}
      </Dialog>
      <Dialog open={dlg === 'template'} onOpenChange={close} title="Save as template" description="The fields and views (not the records) become a template every member can start from.">
        <ActionForm action={createTemplateFromResource} onSuccess={() => setDlg(null)} className="space-y-3">
          <input type="hidden" name="resource_id" value={db.id} />
          <Field label="Template name" required><Input name="name" defaultValue={db.title} required maxLength={120} /></Field>
          <Field label="Description"><Input name="description" maxLength={300} /></Field>
          <div className="flex justify-end"><SubmitButton>Save template</SubmitButton></div>
        </ActionForm>
      </Dialog>
    </>
  );
}
