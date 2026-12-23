'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { MoreHorizontal, Copy, FilePlus2, FolderInput, Settings2, History, LayoutTemplate, PanelTop, Archive, ArchiveRestore, Trash2, Plus, Check, GripVertical, Eye, EyeOff, Undo2 } from 'lucide-react';
import { Menu, MenuItem, MenuLabel, MenuSeparator, Dialog, ActionForm, SubmitButton, useToast } from '@/components/ui-client';
import { Field, Input, Select, btn } from '@/components/ui';
import { createPage, duplicatePage, movePage, updatePageSettings, setInNavigation, restoreRevision, reorderNavigation } from '@/app/(app)/pages/actions';
import { moveToTrash, setArchived } from '@/app/(app)/resource-actions';
import { createTemplateFromResource } from '@/app/(app)/admin/actions';
import { cn } from '@/lib/utils';

type ActionResult = { ok: boolean; error?: string; message?: string };
function useRun() {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return { pending, go: (fn: () => Promise<ActionResult>, after?: () => void) => start(async () => {
    const r = await fn();
    if (!r.ok) toast('error', r.error ?? 'Something went wrong.'); else { if (r.message) toast('success', r.message); after?.(); router.refresh(); }
  }) };
}

export type TemplateOption = { key: string; label: string; description: string; icon: string };

export function NewPageDialog({ open, onOpenChange, groups, defaultGroup, parent, templates, canAction, customiseGroups, trigger, initiallyOpen }: {
  open?: boolean; onOpenChange?: (o: boolean) => void; initiallyOpen?: boolean; groups: { id: string; code: string; name: string }[]; defaultGroup?: string | null;
  parent?: { id: string; title: string } | null; templates: TemplateOption[]; canAction: boolean; customiseGroups: string[]; trigger?: React.ReactNode;
}) {
  const [tpl, setTpl] = useState('blank');
  const [scope, setScope] = useState<'group' | 'action' | 'private'>(parent ? 'group' : defaultGroup ? 'group' : groups.length ? 'group' : 'private');
  const [group, setGroup] = useState(defaultGroup ?? groups[0]?.id ?? '');
  const customise = customiseGroups.includes(group);
  const [own, setOwn] = useState(!!initiallyOpen);
  return (
    <Dialog open={open ?? own} onOpenChange={onOpenChange ?? setOwn} trigger={trigger} wide title={parent ? `New page inside “${parent.title}”` : 'New page'}
      description="Pages combine text, tables, images and live views of meetings, tasks, documents and databases. You can change everything later.">
      <ActionForm action={createPage} className="space-y-4">
        {parent && <input type="hidden" name="parent_id" value={parent.id} />}
        <input type="hidden" name="template" value={tpl} />
        <Field label="Title" required><Input name="title" required maxLength={300} autoFocus placeholder="e.g. Case studies" /></Field>
        {!parent && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Where">
              <Select name="scope" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
                {groups.length > 0 && <option value="group">In a Working Group</option>}
                {canAction && <option value="action">Action-wide (all members)</option>}
                <option value="private">Private (only me, until shared)</option>
              </Select>
            </Field>
            {scope === 'group' && <Field label="Group"><Select name="group_id" value={group} onChange={(e) => setGroup(e.target.value)}>{groups.map((g) => <option key={g.id} value={g.id}>{g.code} · {g.name}</option>)}</Select></Field>}
          </div>
        )}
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
        <div className="space-y-2 rounded-xl bg-surface-2/60 p-3 text-sm">
          {scope !== 'private' && <label className="flex items-start gap-2.5"><input type="checkbox" name="members_edit" className="mt-0.5 accent-[var(--primary)]" />
            <span><span className="text-ink">Everyone who can see it may edit it</span><span className="block text-xs text-muted">Otherwise only you, the group leaders and workspace editors can edit.</span></span></label>}
          {!parent && scope === 'group' && (customise
            ? <label className="flex items-start gap-2.5"><input type="checkbox" name="nav" defaultChecked className="mt-0.5 accent-[var(--primary)]" /><span><span className="text-ink">Show as a tab of the workspace</span><span className="block text-xs text-muted">Next to Discussions, Documents, Tasks…</span></span></label>
            : <p className="text-xs text-muted">Only leaders and workspace editors can add tabs to the workspace; your page will be listed under the group&apos;s pages.</p>)}
        </div>
        <div className="flex justify-end"><SubmitButton><Plus className="h-4 w-4" />Create and edit</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

export function PageMenu({ page, level, canCustomise, canTemplates, inNav, topLevelGroup, archived, revisions, moveTargets, newPage }: {
  page: { id: string; title: string; memberEdit: boolean; visibility: string }; level: number; canCustomise: boolean; canTemplates: boolean; inNav: boolean; topLevelGroup: boolean;
  archived: boolean; revisions: { id: string; title: string | null; savedAt: string; by: string | null }[]; moveTargets: { id: string; title: string; depth: number }[];
  newPage: Omit<Parameters<typeof NewPageDialog>[0], 'open' | 'onOpenChange' | 'trigger'> | null;
}) {
  const [dlg, setDlg] = useState<null | 'new' | 'move' | 'settings' | 'history' | 'template'>(null);
  const { go } = useRun();
  const router = useRouter();
  const close = (o: boolean) => { if (!o) setDlg(null); };
  return (
    <>
      <Menu trigger={<button type="button" className={btn('ghost', 'icon')} aria-label="Page options"><MoreHorizontal className="h-4 w-4" /></button>}>
        <MenuLabel>Page</MenuLabel>
        {level >= 3 && newPage && <MenuItem icon={<FilePlus2 />} onSelect={() => setDlg('new')}>Add a sub-page</MenuItem>}
        <MenuItem icon={<Copy />} onSelect={() => go(() => duplicatePage(page.id))}>Duplicate</MenuItem>
        {level >= 4 && <MenuItem icon={<FolderInput />} onSelect={() => setDlg('move')}>Move…</MenuItem>}
        {level >= 3 && <MenuItem icon={<History />} onSelect={() => setDlg('history')}>Version history</MenuItem>}
        {level >= 4 && <MenuItem icon={<Settings2 />} onSelect={() => setDlg('settings')}>Who can edit…</MenuItem>}
        {canTemplates && <MenuItem icon={<LayoutTemplate />} onSelect={() => setDlg('template')}>Save as template…</MenuItem>}
        {canCustomise && topLevelGroup && (
          <MenuItem icon={<PanelTop />} onSelect={() => go(() => setInNavigation(page.id, !inNav))}>{inNav ? 'Remove from workspace tabs' : 'Show as a workspace tab'}</MenuItem>
        )}
        {level >= 4 && <>
          <MenuSeparator />
          <MenuItem icon={archived ? <ArchiveRestore /> : <Archive />} onSelect={() => go(() => setArchived(page.id, !archived))}>{archived ? 'Restore from archive' : 'Archive'}</MenuItem>
          <MenuItem danger icon={<Trash2 />} onSelect={() => { if (confirm(`Move “${page.title}” to the trash? Its sub-pages stay, but become hard to find until it is restored. You can restore it from the trash for 30 days.`)) go(() => moveToTrash(page.id), () => router.push('/pages')); }}>Move to trash</MenuItem>
        </>}
      </Menu>

      {newPage && <NewPageDialog {...newPage} open={dlg === 'new'} onOpenChange={close} />}

      <Dialog open={dlg === 'move'} onOpenChange={close} title="Move page" description="Place this page inside another page of the same workspace.">
        <ActionForm action={movePage.bind(null, page.id)} onSuccess={() => setDlg(null)} className="space-y-4">
          <Field label="New location">
            <Select name="parent_id" defaultValue="">
              <option value="">Top level of the workspace</option>
              {moveTargets.map((t) => <option key={t.id} value={t.id}>{'  '.repeat(t.depth)}{t.depth ? '↳ ' : ''}{t.title}</option>)}
            </Select>
          </Field>
          <div className="flex justify-end"><SubmitButton>Move</SubmitButton></div>
        </ActionForm>
      </Dialog>

      <Dialog open={dlg === 'settings'} onOpenChange={close} title="Who can edit this page" description="Who can see the page follows its location (group, Action-wide or private) and any sharing.">
        <ActionForm action={updatePageSettings.bind(null, page.id)} onSuccess={() => setDlg(null)} className="space-y-4">
          <label className="flex items-start gap-2.5 rounded-xl border border-line p-3 text-sm">
            <input type="checkbox" name="members_edit" defaultChecked={page.memberEdit} className="mt-0.5 accent-[var(--primary)]" />
            <span><span className="text-ink">Everyone who can see the page may edit it</span>
              <span className="block text-xs text-muted">When unticked, only you, people you share it with for editing, group leaders and workspace editors can change it.</span></span>
          </label>
          <p className="text-xs text-muted">This change is recorded in the security audit trail.</p>
          <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
        </ActionForm>
      </Dialog>

      <Dialog open={dlg === 'history'} onOpenChange={close} title="Version history" description="Each publication is kept. Loading a version puts it into the draft so you can review it before publishing.">
        {revisions.length === 0 ? <p className="text-sm text-muted">No earlier versions yet. A version is saved every time the page is published.</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line">{revisions.map((r, i) => (
            <li key={r.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1"><span className="block truncate text-ink">{r.title ?? 'Untitled'}{i === 0 && <span className="ml-2 text-xs text-success">current</span>}</span>
                <span className="text-xs text-muted">{new Date(r.savedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}{r.by ? ` · ${r.by}` : ''}</span></span>
              {i > 0 && <button type="button" className={btn('secondary', 'xs')} onClick={() => go(() => restoreRevision(page.id, r.id), () => router.push(`/pages/${page.id}/edit`))}><Undo2 className="h-3 w-3" />Load into draft</button>}
            </li>
          ))}</ul>
        )}
      </Dialog>

      <Dialog open={dlg === 'template'} onOpenChange={close} title="Save as template" description="The published version of this page becomes a template every member can start from. Check that it contains nothing confidential.">
        <ActionForm action={createTemplateFromResource} onSuccess={() => setDlg(null)} className="space-y-3">
          <input type="hidden" name="resource_id" value={page.id} />
          <Field label="Template name" required><Input name="name" defaultValue={page.title} required maxLength={120} /></Field>
          <Field label="Description"><Input name="description" maxLength={300} /></Field>
          <div className="flex justify-end"><SubmitButton>Save template</SubmitButton></div>
        </ActionForm>
      </Dialog>
    </>
  );
}

/** Workspace tab order and visibility for group pages (Customise → Pages). */
export function NavPagesEditor({ groupId, pages }: { groupId: string; pages: { id: string; title: string; icon: string | null; showInNav: boolean }[] }) {
  const [order, setOrder] = useState(pages);
  const [drag, setDrag] = useState<number | null>(null);
  const { go, pending } = useRun();
  const dirty = order.map((p) => p.id).join() !== pages.map((p) => p.id).join();
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= order.length) return; const n = [...order]; [n[i], n[j]] = [n[j], n[i]]; setOrder(n); };
  if (!pages.length) return <p className="text-sm text-muted">No top-level pages yet. Create one with “New page”.</p>;
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5">{order.map((p, i) => (
        <li key={p.id} draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
          onDragOver={(e) => { e.preventDefault(); if (drag === null || drag === i) return; const n = [...order]; const [m] = n.splice(drag, 1); n.splice(i, 0, m); setOrder(n); setDrag(i); }}
          className={cn('flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-2 transition', drag === i && 'scale-[1.01] border-primary shadow-lift')}>
          <button type="button" aria-label={`Move ${p.title}. Use arrow keys to reorder.`} className="cursor-grab text-muted active:cursor-grabbing"
            onKeyDown={(e) => { if (e.key === 'ArrowUp') { e.preventDefault(); move(i, -1); } if (e.key === 'ArrowDown') { e.preventDefault(); move(i, 1); } }}><GripVertical className="h-4 w-4" /></button>
          <span className="w-5 text-center">{p.icon ?? '📄'}</span>
          <Link href={`/pages/${p.id}`} className="min-w-0 flex-1 truncate text-sm text-ink hover:underline">{p.title}</Link>
          <button type="button" className={btn('ghost', 'xs')} aria-pressed={p.showInNav} onClick={() => go(() => setInNavigation(p.id, !p.showInNav))}>
            {p.showInNav ? <><Eye className="h-3.5 w-3.5" />Tab</> : <><EyeOff className="h-3.5 w-3.5" />Hidden</>}</button>
        </li>
      ))}</ul>
      <div className="flex justify-end"><button type="button" disabled={!dirty || pending} className={btn('primary', 'sm')} onClick={() => go(() => reorderNavigation(groupId, order.map((p) => p.id)))}>Save order</button></div>
    </div>
  );
}
